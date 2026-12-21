"""Scheduled jobs: the ONLY code that talks to PSX (CLAUDE.md rule).

API requests never call these; they read what these jobs saved in SQLite.

Every job:
- opens its own database connection (jobs run in scheduler threads),
- never raises into the scheduler: a failure is logged and written to `job_runs`
  (that table is what /health reports as data freshness),
- is safe to re-run (all writes are upserts).
"""

from __future__ import annotations

import logging
import sqlite3
import threading
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Callable

from . import storage
from .cache import TtlCache
from .data.base import HistoryProvider
from .data.news_rss import FeedError, NewsClient, TickerMatcher, parse_feed
from .data.psx_parsers import ParseError
from .data.psx_portal import PortalError, PsxPortalClient
from .db import connect, init_db, utc_now
from .market_hours import MarketCalendar
from .services import analytics, briefing as briefing_svc, insights
from .settings import load_insights_config

log = logging.getLogger(__name__)

BENCHMARK = "KSE100"  # the index itself; stored in price_history like any stock


class Jobs:
    def __init__(
        self,
        db_path: str | Path,
        portal: PsxPortalClient,
        history: HistoryProvider | None,  # None = no price-history source chosen (PLAN section 9)
        calendar: MarketCalendar,
        backfill_days: int = 400,
        profile_batch: int = 25,
        news: NewsClient | None = None,  # None = no news feeds (tests, or all feeds switched off)
        news_cfg: dict | None = None,
        closing_files: bool = False,  # True = fill price history from PSX's daily market summary files
        files_per_run: int = 120,
    ):
        self.db_path = db_path
        self.portal = portal
        self.history = history
        self.calendar = calendar
        self.backfill_days = backfill_days
        self.profile_batch = profile_batch
        self.news = news
        self.news_cfg = news_cfg or {}
        self.closing_files = closing_files
        self.files_per_run = files_per_run
        self._fill_lock = threading.Lock()  # the startup load and the 30-minute job never fill at the same time

    # ------------------------------------------------------------------ plumbing
    def _run(self, name: str, work: Callable[[sqlite3.Connection], tuple[bool, str]]) -> bool:
        """`work` returns (ok, message). ok=False means something failed (e.g. one symbol), even if
        the rest was saved; /health then shows the job as failed instead of silently green."""
        started = utc_now()
        conn = connect(self.db_path)
        try:
            init_db(conn)
            ok, message = work(conn)
            storage.record_job_run(conn, name, started, ok, message)
            return ok
        except Exception as exc:  # a job must never take the scheduler down
            log.exception("job %s failed", name)
            try:
                storage.record_job_run(conn, name, started, False, f"{type(exc).__name__}: {exc}")
            except Exception:
                log.exception("could not record failure of job %s", name)
            return False
        finally:
            conn.close()

    def _fetch_history(self, conn: sqlite3.Connection, symbols: list[str], days: int) -> tuple[int, list[str]]:
        """Fetch and save history for each symbol. Returns (rows saved, symbols that failed)."""
        start = self.calendar.now().date() - timedelta(days=days)
        rows, failed = 0, []
        for s in symbols:
            try:
                df = self.history.history(s, start)
            except Exception as exc:
                log.warning("history for %s failed: %s", s, exc)
                failed.append(s)
                continue
            if df.empty:
                failed.append(s)
            else:
                rows += storage.save_history(conn, s, df)
        return rows, failed

    @staticmethod
    def _result(message: str, failed: list[str]) -> tuple[bool, str]:
        if failed:
            return False, f"{message}; FAILED for {', '.join(sorted(set(failed)))}"
        return True, message

    def _quotes(self, conn: sqlite3.Connection) -> tuple[bool, str]:
        """KSE-100 table = index points + breadth + precise quotes for ~100 stocks in one request.
        Stocks outside the index are covered by the screener job."""
        snap = self.portal.kse100()  # PortalError propagates -> job recorded as failed
        count = storage.upsert_index_snapshot(conn, snap)
        return True, (f"{count} index quotes (index {snap.points_change:+.2f} pts, "
                      f"{snap.advancers} up / {snap.decliners} down)")

    def _screener(self, conn: sqlite3.Connection) -> tuple[bool, str]:
        rows = self.portal.screener()
        if not rows:
            return False, "FAILED: the screener page had no rows"
        count = storage.upsert_screener(conn, rows)
        return True, f"{count} listings (symbols, sectors, prices, P/E, dividend yield)"

    def _company_pages(self, conn: sqlite3.Connection, symbols: list[str]) -> list[str]:
        """Read company pages for the given symbols. Returns the ones that failed."""
        failed = []
        for s in symbols:
            try:
                storage.upsert_company_page(conn, self.portal.company(s))
            except Exception as exc:
                log.warning("company page for %s failed: %s", s, exc)
                failed.append(s)
        return failed

    def _profiles(self, conn: sqlite3.Connection, limit: int) -> tuple[bool, str]:
        """Company pages for HELD stocks only (weekly TTL). Everything else comes from the screener."""
        todo = storage.symbols_needing_profile(conn, storage.tracked_symbols(conn))
        batch = todo[:limit]
        failed = self._company_pages(conn, batch)
        msg = f"{len(batch) - len(failed)} holding profiles updated, {max(len(todo) - len(batch), 0)} still queued"
        return self._result(msg, failed)

    # ------------------------------------------------------------------ public jobs
    def refresh_quotes(self, force: bool = False) -> bool | None:
        """Every 5 min during market hours. `force` skips the open/closed check (used at startup so
        the app has the last close to show even at night). Returns None if skipped."""
        if not force and not self.calendar.is_open():
            return None
        return self._run("refresh_quotes", self._quotes)

    def refresh_screener(self, force: bool = False) -> bool | None:
        """Every 15 min during market hours (and at startup): all listings in one page."""
        if not force and not self.calendar.is_open():
            return None
        return self._run("refresh_screener", self._screener)

    def sync_symbols(self, symbols: list[str]) -> bool:
        """One-off job after the user changes holdings: company page (quote, circuit limits,
        announcements) and, if a history source is chosen, price history for new stocks."""

        def work(conn: sqlite3.Connection) -> tuple[bool, str]:
            failed = self._company_pages(conn, symbols)
            msg = f"synced {', '.join(symbols)}"
            if self.history is None:
                msg += ("; price history comes from PSX's daily files" if self.closing_files
                        else "; price history skipped (no source chosen yet)")
            else:
                need = storage.symbols_needing_history(conn, symbols)
                if need:
                    rows, bad = self._fetch_history(conn, need, self.backfill_days)
                    failed += bad
                    msg += f"; {rows} history rows"
            return self._result(msg, failed)

        return self._run("sync_symbols", work)

    def refresh_profiles(self) -> bool:
        """Circuit limits, EPS and announcements for held stocks (weekly TTL)."""
        return self._run("refresh_profiles", lambda conn: self._profiles(conn, self.profile_batch))

    def backfill_history(self) -> bool:
        """First start: load ~400 days for the index and every holding that has fewer than 60 days."""

        def work(conn: sqlite3.Connection) -> tuple[bool, str]:
            if self.history is None:
                if self.closing_files:
                    return True, "not needed: price history comes from PSX's daily market summary files"
                return True, "skipped: price history source not chosen yet (PLAN section 9)"
            need = storage.symbols_needing_history(conn, [BENCHMARK] + storage.tracked_symbols(conn))
            if not need:
                return True, "history already complete"
            rows, failed = self._fetch_history(conn, need, self.backfill_days)
            return self._result(f"{rows} rows for {len(need) - len(failed)}/{len(need)} symbols", failed)

        return self._run("backfill_history", work)

    def _save_closes_and_analyse(self, conn: sqlite3.Connection, today: date | None = None) -> str:
        """Our own price history: after a real session, keep every stock's close and the KSE-100 level,
        then store each held stock's "why it moved" split. Called only when today's pages were read OK."""
        today = today or self.calendar.now().date()
        if not self.calendar.has_closed(today):
            return "closes not saved: today's session has not finished (or is not a trading day)"
        res = storage.save_daily_closes(conn, today, self.calendar.previous_trading_day(today))
        if res["skipped"]:
            return f"closes not saved: {res['skipped']}"
        idx = f"KSE-100 level {res['index']}" if res["index"] else "no KSE-100 level (move too small to work out)"
        msg = f"closes saved for {res['saved']} stocks ({idx})"
        cfg = load_insights_config()
        report = insights.build_report(conn, cfg, today=today, session=today)
        atts = {}
        stocks = analytics.load_stocks(conn)
        market = report["market"]["state"]
        for sym in report["holdings"]:
            peers = analytics.peer_stats(stocks, sym, int(cfg["sector"]["min_peers"]))
            a = analytics.attribution(stocks[sym]["change_pct"], market.get("change_pct"), peers["avg_change_pct"],
                                      beta=float(cfg["attribution"]["beta_assumed"])) if sym in stocks else None
            if a:
                atts[sym] = a
        n = analytics.save_analytics_snapshot(conn, today, atts)
        return f"{msg}; analytics: {len(report['needs_attention']['items'])} needing attention, {n} move splits saved"

    def _store_briefing(self, conn: sqlite3.Connection) -> str:
        """Build today's standard briefing from what is saved and keep it (table `briefing`)."""
        try:
            brief = briefing_svc.build_and_store(conn, load_insights_config(), self.calendar)
        except Exception as exc:  # a briefing problem must not hide that prices were saved
            log.exception("briefing failed")
            return f"briefing FAILED: {exc}"
        return f"briefing stored ({len(brief['sentences'])} sentences, about {brief['estimated_seconds']} s)"

    def after_close(self) -> bool:
        """~30 min after the session ends: refresh everything once more, save our own closes, work out
        the day's insights, then store the standard briefing."""

        def work(conn: sqlite3.Connection) -> tuple[bool, str]:
            parts, failed = [], []
            for label, step in (("screener", self._screener), ("quotes", self._quotes)):
                try:
                    ok, msg = step(conn)
                except Exception as exc:  # one failed page must not stop the rest of the evening job
                    log.warning("after_close %s failed: %s", label, exc)
                    ok, msg = False, f"{label} failed: {exc}"
                parts.append(msg)
                if not ok:
                    failed.append(label)
            held = storage.tracked_symbols(conn)
            if self.history is None:
                parts.append("history from PSX's daily files (read after they are published, about 19:00)"
                             if self.closing_files else "history skipped (no source chosen yet)")
            else:
                rows, bad = self._fetch_history(conn, [BENCHMARK] + held, days=10)  # upsert fills gaps
                failed += bad
                parts.append(f"{rows} history rows")
            failed += self._company_pages(conn, held)
            if failed:  # never record a close from data that was not refreshed
                parts.append("closes not saved: today's prices were not refreshed")
            else:
                parts.append(self._save_closes_and_analyse(conn))
            parts.append(self._store_briefing(conn))
            if parts[-1].startswith("briefing FAILED"):
                failed.append("briefing")
            return self._result("; ".join(parts), failed)

        return self._run("after_close", work)

    # ------------------------------------------------------------------ history from PSX's daily files
    PUBLISHED_HOUR = 20     # PSX publishes a day's file in the evening (the 4 Dec file is stamped 18:59)
    NO_FILE_AFTER_DAYS = 3  # a missing file this old means PSX has none (a holiday), so stop asking

    def history_days_to_read(self, conn: sqlite3.Connection, now: datetime | None = None) -> list[date]:
        """Trading days in the last `backfill_days` whose file is published but not read yet, newest first
        (so the recent gap fills first and an interrupted backfill is still useful)."""
        now = (now or self.calendar.now()).astimezone(self.calendar.tz)
        done = storage.history_files_done(conn)
        day = now.date() if now.hour >= self.PUBLISHED_HOUR else now.date() - timedelta(days=1)
        first = now.date() - timedelta(days=self.backfill_days)
        out = []
        while day >= first:
            if self.calendar.is_trading_day(day) and day.isoformat() not in done:
                out.append(day)
            day -= timedelta(days=1)
        return out

    def fill_history(self, now: datetime | None = None) -> bool | None:
        """Every 30 min and at startup: read missing days of PSX's daily market summary file (one ~23 KB
        public download per trading day, all shares at once), at most `files_per_run` per run. Idle (no
        requests) once every day is read. Returns None if switched off or already running."""
        if not self.closing_files or not self._fill_lock.acquire(blocking=False):
            return None
        try:
            return self._run("fill_history", lambda conn: self._fill(conn, now))
        finally:
            self._fill_lock.release()

    def _fill(self, conn: sqlite3.Connection, now: datetime | None) -> tuple[bool, str]:
        now = (now or self.calendar.now()).astimezone(self.calendar.tz)
        todo = self.history_days_to_read(conn, now)
        if not todo:
            return True, f"complete: every trading day of the last {self.backfill_days} days is saved"
        known = {r[0] for r in conn.execute("SELECT symbol FROM symbols")} or None
        saved = rows = no_file = later = 0
        bad: list[str] = []
        refused = None
        batch = todo[: self.files_per_run]
        for day in batch:
            try:
                closes = self.portal.closing_file(day)
            except ParseError as exc:
                log.warning("market summary file for %s could not be read: %s", day, exc)
                storage.record_history_file(conn, day, "bad")
                bad.append(day.isoformat())
                continue
            except PortalError as exc:  # refused or unreachable: stop for this run, never work around it
                refused = str(exc)
                break
            if closes is None:
                if (now.date() - day).days > self.NO_FILE_AFTER_DAYS:
                    storage.record_history_file(conn, day, "none")
                    no_file += 1
                else:
                    later += 1  # not published yet: asked again next run
                continue
            n = storage.save_closing_file(conn, day, closes, known)
            storage.record_history_file(conn, day, "ok", n)
            saved, rows = saved + 1, rows + n
        left = len(todo) - saved - no_file - len(bad)
        parts = [f"{saved} days saved ({rows} closing prices)"]
        if no_file:
            parts.append(f"{no_file} days with no PSX file (holidays)")
        if later:
            parts.append(f"{later} not published yet")
        parts.append(f"{max(left, 0)} days still to read" if left > 0 else "history complete")
        if bad:
            parts.append(f"FAILED to read {', '.join(bad)}")
        if refused:
            parts.append(f"stopped: {refused}")
        return not bad and not refused, "; ".join(parts)

    def refresh_news(self) -> bool:
        """Every 30 min: headlines from the RSS feeds in market.yaml, linked to companies. A feed that refuses
        us (or is down) is left out and named in the job message; a saved copy younger than `cache_minutes` is
        reused, so a restart never means a second request. Never raises."""
        return self._run("refresh_news", self._news)

    def _news(self, conn: sqlite3.Connection) -> tuple[bool, str]:
        cfg, feeds = self.news_cfg, self.news_cfg.get("feeds") or []
        if self.news is None or not feeds:
            return True, "skipped: no news feeds configured"
        listings = {r["symbol"]: r["name"] for r in conn.execute("SELECT symbol, name FROM symbols")}
        matcher = TickerMatcher(listings)
        cache = TtlCache(conn)
        ttl = int(cfg.get("cache_minutes", 25)) * 60
        now = datetime.now(timezone.utc)
        parts, failed, saved = [], [], 0
        for feed in feeds:
            name = feed["name"]
            try:
                if cache.get(f"news-refused:{feed['url']}"):  # refused recently: leave it alone, don't knock again
                    raise FeedError("the site refused us earlier, so it is not asked again for a few hours")
                why: list[FeedError] = []
                body = cache.get_or_fetch(f"news:{feed['url']}", ttl, lambda: self._download(feed["url"], cache, why))
                if body is None:
                    raise why[0] if why else FeedError("no saved copy and the download failed")
                items = parse_feed(body.body.encode("utf-8"), name, now, int(cfg.get("max_age_days", 14)),
                                   int(cfg.get("max_items_per_feed", 40)))
                new, linked = storage.save_news(conn, items, matcher)
                saved += new
                parts.append(f"{name}: {len(items)} headlines ({new} new, {linked} linked to companies)"
                             + (" [saved copy]" if body.stale else ""))
            except FeedError as exc:
                failed.append(name)
                parts.append(f"{name}: left out, {exc}")
        removed = storage.prune_news(conn, int(cfg.get("keep_days", 45)))
        if removed:
            parts.append(f"{removed} old headlines removed")
        return len(failed) < len(feeds), "; ".join(parts)

    def _download(self, url: str, cache: TtlCache, why: list) -> str:
        """The network step, separate so the cache can fall back to an old copy when it raises."""
        try:
            return self.news.fetch(url).decode("utf-8", errors="replace")
        except FeedError as exc:
            why.append(exc)
            if "HTTP 4" in str(exc):  # 403, 404, 429...: a refusal is final for now (no workaround, no retry loop)
                cache.set(f"news-refused:{url}", "refused", 6 * 3600)
            raise
        except Exception as exc:  # defensive: anything unexpected becomes an explained failure
            err = FeedError(f"unexpected error ({type(exc).__name__})")
            why.append(err)
            raise err from exc

    def catch_up_closes(self) -> bool | None:
        """The app was off when the market closed (evening, weekend): until the next open the portal still
        shows that session's closing prices, so save them now. Returns None if there is nothing to do."""
        day = self.calendar.latest_session_date()
        if day is None or not self.calendar.has_closed(day):
            return None
        conn = connect(self.db_path)
        try:
            init_db(conn)
            done = conn.execute("SELECT 1 FROM price_history WHERE date=? AND source='portal' LIMIT 1",
                                (day.isoformat(),)).fetchone()
        finally:
            conn.close()
        if done:
            return None
        def work(c: sqlite3.Connection) -> tuple[bool, str]:
            msg = self._save_closes_and_analyse(c, day)
            return True, f"{msg}; {self._store_briefing(c)}"

        return self._run("catch_up_closes", work)

    def startup(self) -> None:
        """Runs once when the app starts: get something on screen, then fill in history and profiles."""
        screener_ok = self.refresh_screener(force=True)  # first: symbol list for search + all prices
        quotes_ok = self.refresh_quotes(force=True)
        if screener_ok and quotes_ok:
            self.catch_up_closes()
        self.backfill_history()
        self.refresh_profiles()
        self.refresh_news()
        self.fill_history()  # last: a first-time backfill takes ~10 minutes, and everything else is on screen by then
