"""Read/write helpers between the Phase 1 data objects and SQLite.

Writers are called by the scheduler jobs. Readers are called by API routes and analytics.
Every writer is an upsert, so re-running a job is always safe.
"""

from __future__ import annotations

import sqlite3
from datetime import date, datetime, timedelta, timezone

import pandas as pd

from .data.base import Announcement, CompanyPage, IndexSnapshot, ScreenerRow, index_return_pct
from .db import utc_now

MIN_HISTORY_DAYS = 60  # z-scores need about 60 trading days (PLAN.md section 4)


# ---------------------------------------------------------------- symbols & quotes
def upsert_index_snapshot(conn: sqlite3.Connection, snap: IndexSnapshot) -> int:
    """Save the KSE-100 table: symbols (flagged in_kse100), quotes, and the market-wide snapshot."""
    now = utc_now()
    for c in snap.constituents:
        conn.execute(
            "INSERT INTO symbols(symbol, name, in_kse100, updated_at) VALUES (?,?,1,?) "
            "ON CONFLICT(symbol) DO UPDATE SET name=excluded.name, in_kse100=1, updated_at=excluded.updated_at",
            (c.symbol, c.name, now),
        )
        # Don't overwrite a richer 'company' quote (has circuit limits) with a thinner index row's
        # missing fields: keep existing circuit limits via COALESCE.
        conn.execute(
            "INSERT INTO quotes(symbol, price, change, change_pct, volume, ldcp, ex_dividend, fetched_at, source, "
            "index_points, index_weight_pct, volume_fetched_at) VALUES (?,?,?,?,?,?,?,?,'index',?,?,?) "
            "ON CONFLICT(symbol) DO UPDATE SET price=excluded.price, change=excluded.change, "
            "change_pct=excluded.change_pct, volume=excluded.volume, ldcp=excluded.ldcp, "
            "ex_dividend=excluded.ex_dividend, fetched_at=excluded.fetched_at, source='index', "
            "index_points=excluded.index_points, index_weight_pct=excluded.index_weight_pct, "
            "volume_fetched_at=excluded.volume_fetched_at",
            (c.symbol, c.price, c.change, c.change_pct, c.volume, c.ldcp, int(c.ex_dividend), now,
             c.index_points, c.index_weight_pct, now),
        )
    conn.execute(
        "INSERT OR REPLACE INTO market_snapshot VALUES (?,?,?,?,?,?)",
        (now, snap.points_change, snap.advancers, snap.decliners, snap.unchanged, snap.breadth_up_pct),
    )
    conn.commit()
    return len(snap.constituents)


def upsert_screener(conn: sqlite3.Connection, rows: list[ScreenerRow]) -> int:
    """Save every listing: symbol list, sectors, KMI-30 flag, quote, P/E, dividend yield.

    The screener gives price and % change only, so yesterday's close and the Rs change are worked
    back from them. A quote read from the KSE-100 table or a company page in the last 10 minutes
    is more precise, so it is not overwritten.
    """
    now = utc_now()
    for r in rows:
        conn.execute(
            "INSERT INTO symbols(symbol, name, sector, in_kse100, shariah_compliant, listed_in, updated_at) "
            "VALUES (?,?,?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET name=excluded.name, "
            "sector=COALESCE(excluded.sector, sector), in_kse100=excluded.in_kse100, "
            "shariah_compliant=excluded.shariah_compliant, listed_in=excluded.listed_in, updated_at=excluded.updated_at",
            (r.symbol, r.name, r.sector, int("KSE100" in r.listed_in), int("KMI30" in r.listed_in),
             ",".join(r.listed_in), now),
        )
        ldcp = change = None
        if r.change_pct is not None and r.change_pct > -100:
            ldcp = round(r.price / (1 + r.change_pct / 100), 2)
            change = round(r.price - ldcp, 2)
        conn.execute(
            "INSERT INTO quotes(symbol, price, change, change_pct, ldcp, ex_dividend, fetched_at, source) "
            "VALUES (?,?,?,?,?,?,?,'screener') ON CONFLICT(symbol) DO UPDATE SET price=excluded.price, "
            "change=excluded.change, change_pct=excluded.change_pct, ldcp=excluded.ldcp, "
            "ex_dividend=excluded.ex_dividend, fetched_at=excluded.fetched_at, source='screener' "
            "WHERE quotes.source = 'screener' OR julianday(excluded.fetched_at) - julianday(quotes.fetched_at) > ?",
            (r.symbol, r.price, change, r.change_pct, ldcp, int(r.ex_dividend), now, 10 / (24 * 60)),
        )
        conn.execute(
            "INSERT INTO fundamentals(symbol, pe, market_cap, dividend_yield, year_change_pct, avg_volume_30d, "
            "fetched_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET pe=excluded.pe, "
            "market_cap=excluded.market_cap, dividend_yield=excluded.dividend_yield, "
            "year_change_pct=excluded.year_change_pct, avg_volume_30d=excluded.avg_volume_30d, "
            "fetched_at=excluded.fetched_at",
            (r.symbol, r.pe_ttm, r.market_cap, r.dividend_yield, r.year_change_pct, r.avg_volume_30d, now),
        )
    conn.commit()
    return len(rows)


def upsert_company_page(conn: sqlite3.Connection, page: CompanyPage) -> None:
    """Save one company page: symbol profile, quote (with circuit limits), fundamentals, announcements."""
    now = utc_now()
    conn.execute(
        "INSERT INTO symbols(symbol, name, sector, updated_at) VALUES (?,?,?,?) "
        "ON CONFLICT(symbol) DO UPDATE SET name=excluded.name, sector=COALESCE(excluded.sector, sector), "
        "updated_at=excluded.updated_at",
        (page.symbol, page.name, page.sector, now),
    )
    conn.execute(
        "INSERT INTO quotes(symbol, price, change, change_pct, volume, ldcp, circuit_low, circuit_high, "
        "ex_dividend, as_of, fetched_at, source, volume_fetched_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'company',?) "
        "ON CONFLICT(symbol) DO UPDATE SET price=excluded.price, change=excluded.change, "
        "change_pct=excluded.change_pct, volume=excluded.volume, ldcp=excluded.ldcp, "
        "circuit_low=excluded.circuit_low, circuit_high=excluded.circuit_high, "
        "ex_dividend=excluded.ex_dividend, as_of=excluded.as_of, fetched_at=excluded.fetched_at, source='company', "
        "volume_fetched_at=excluded.volume_fetched_at",
        (
            page.symbol, page.price, page.change, page.change_pct, page.volume, page.ldcp,
            page.circuit_low, page.circuit_high, int("XD" in page.tags),
            page.as_of.isoformat(timespec="minutes") if page.as_of else None, now,
            now if page.volume is not None else None,
        ),
    )
    eps = None
    eps_row = page.annual.get("EPS") or {}
    if eps_row:
        eps = next(iter(eps_row.values()))  # first column = most recent full year
    conn.execute(
        "INSERT INTO fundamentals(symbol, pe, eps, market_cap, free_float_pct, wk52_low, wk52_high, "
        "ytd_change_pct, fetched_at) VALUES (?,?,?,?,?,?,?,?,?) "
        "ON CONFLICT(symbol) DO UPDATE SET pe=excluded.pe, eps=excluded.eps, market_cap=excluded.market_cap, "
        "free_float_pct=excluded.free_float_pct, wk52_low=excluded.wk52_low, wk52_high=excluded.wk52_high, "
        "ytd_change_pct=excluded.ytd_change_pct, fetched_at=excluded.fetched_at",
        (page.symbol, page.pe_ttm, eps, page.market_cap, page.free_float_pct, page.week52_low,
         page.week52_high, page.ytd_change_pct, now),
    )
    conn.execute("UPDATE symbols SET company_fetched_at = ? WHERE symbol = ?", (now, page.symbol))
    save_announcements(conn, page.symbol, page.announcements, commit=False)
    conn.commit()


def save_announcements(conn: sqlite3.Connection, symbol: str, items: list[Announcement], commit: bool = True) -> None:
    conn.executemany(
        "INSERT OR IGNORE INTO announcements(symbol, date, title, url, kind) VALUES (?,?,?,?,?)",
        [(symbol, a.published.isoformat(), a.title, a.url, a.kind) for a in items],
    )
    if commit:
        conn.commit()


def get_quote(conn: sqlite3.Connection, symbol: str) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM quotes WHERE symbol = ?", (symbol.upper(),)).fetchone()


def symbols_needing_profile(conn: sqlite3.Connection, symbols: list[str], max_age_days: int = 7) -> list[str]:
    """Symbols whose company page (circuit limits, EPS, announcements) was never read, or was read
    more than a week ago."""
    out = []
    for s in symbols:
        row = conn.execute(
            "SELECT company_fetched_at IS NULL OR julianday('now') - julianday(company_fetched_at) > ? "
            "FROM symbols WHERE symbol = ?", (max_age_days, s),
        ).fetchone()
        if row is None or row[0]:
            out.append(s)
    return out


# ---------------------------------------------------------------- price history
def save_history(conn: sqlite3.Connection, symbol: str, df: pd.DataFrame) -> int:
    """Upsert a CLEAN history frame (see cleaning.py). Returns number of rows written."""
    rows = [
        (symbol.upper(), r.date.strftime("%Y-%m-%d"), float(r.open), float(r.high), float(r.low), float(r.close), int(r.volume))
        for r in df.itertuples(index=False)
    ]
    conn.executemany(
        "INSERT INTO price_history(symbol, date, open, high, low, close, volume) VALUES (?,?,?,?,?,?,?) "
        "ON CONFLICT(symbol, date) DO UPDATE SET open=excluded.open, high=excluded.high, low=excluded.low, "
        "close=excluded.close, volume=excluded.volume",
        rows,
    )
    conn.commit()
    return len(rows)


def load_history(conn: sqlite3.Connection, symbol: str, limit: int | None = None) -> pd.DataFrame:
    """Oldest-first frame with datetime `date`. `limit` keeps only the most recent N rows."""
    df = pd.read_sql_query(
        "SELECT date, open, high, low, close, volume FROM price_history WHERE symbol = ? ORDER BY date",
        conn, params=(symbol.upper(),),
    )
    df["date"] = pd.to_datetime(df["date"])
    return df.tail(limit).reset_index(drop=True) if limit else df


def history_days(conn: sqlite3.Connection, symbol: str) -> int:
    return conn.execute("SELECT COUNT(*) FROM price_history WHERE symbol = ?", (symbol.upper(),)).fetchone()[0]


def symbols_needing_history(conn: sqlite3.Connection, symbols: list[str], minimum: int = MIN_HISTORY_DAYS) -> list[str]:
    return [s for s in symbols if history_days(conn, s) < minimum]


def tracked_symbols(conn: sqlite3.Connection) -> list[str]:
    """Stocks we must keep fresh: everything the user holds. (KSE100 index is handled separately.)"""
    return [r[0] for r in conn.execute(
        "SELECT DISTINCT symbol FROM holdings WHERE deleted_at IS NULL ORDER BY symbol")]


# ---------------------------------------------------------------- our own daily closes
KARACHI_OFFSET = "+5 hours"  # SQLite modifier: UTC timestamp -> Karachi calendar date
SAME_PRICE_SHARE = 0.99  # >= 99% of stocks unchanged since the last saved day = the market was closed
MIN_ESTIMATE_MOVE_PCT = 0.2  # below this the weight method divides by a tiny number: too noisy to trust


def pkt_date(utc_ts: str | None) -> str:
    """"2026-11-27T11:30:00Z" -> "2026-11-27" (the Karachi calendar date; "" if unknown)."""
    if not utc_ts:
        return ""
    return (datetime.strptime(utc_ts, "%Y-%m-%dT%H:%M:%SZ") + timedelta(hours=5)).date().isoformat()


def save_daily_closes(conn: sqlite3.Connection, session_date: date, previous_session: date | None) -> dict:
    """Write today's closing price of every listed stock, plus the KSE-100 level, to `price_history`.

    Why: with no price-history provider, this is how the app builds its own history day by day (the
    after-close job calls it). Uses only data already read from the portal pages; idempotent (running
    twice for one day rewrites the same rows). Never overwrites a row that came from a real history
    provider. Returns {"saved", "volumes", "index": "derived"|"estimated"|None, "skipped": reason|None}.

    The KSE-100 page shows no index level, so it is worked out two ways (finance words: "points" are
    the units the index is quoted in, e.g. 177,382.57):
    - derived: yesterday's saved level + today's points (needs yesterday's level on file), or else
    - estimated: today's points / today's % move (the % move is rebuilt from stock weights, see
      `index_return_pct`) gives yesterday's level; skipped when the move is too small to divide by.
    Both are labelled in the `source` column so later analysis can tell them from real closes.
    """
    day = session_date.isoformat()
    quotes = conn.execute(
        "SELECT symbol, price, volume, volume_fetched_at, index_points, index_weight_pct, change_pct FROM quotes "
        "WHERE price IS NOT NULL AND date(fetched_at, ?) >= ?", (KARACHI_OFFSET, day),
    ).fetchall()
    out: dict = {"saved": 0, "volumes": 0, "index": None, "skipped": None}
    if not quotes:
        out["skipped"] = "no prices were read today"
        return out

    # A holiday that isn't in market.yaml: the pages just repeat the last session. Detect it by every
    # price being identical to the last day we saved, and don't write a duplicate day.
    last = conn.execute(
        "SELECT MAX(date) FROM price_history WHERE symbol != 'KSE100' AND date < ?", (day,)).fetchone()[0]
    if last:
        prev = {r[0]: r[1] for r in conn.execute("SELECT symbol, close FROM price_history WHERE date = ?", (last,))}
        same = sum(1 for q in quotes if prev.get(q["symbol"]) == q["price"])
        if len(quotes) >= 50 and same >= SAME_PRICE_SHARE * len(quotes):
            out["skipped"] = f"prices are identical to {last} (market closed?)"
            return out

    rows = []
    for q in quotes:
        fresh_volume = q["volume"] is not None and pkt_date(q["volume_fetched_at"]) >= day
        out["volumes"] += 1 if fresh_volume else 0
        rows.append((q["symbol"], day, q["price"], q["volume"] if fresh_volume else None))
    conn.executemany(
        "INSERT INTO price_history(symbol, date, close, volume, source) VALUES (?,?,?,?,'portal') "
        "ON CONFLICT(symbol, date) DO UPDATE SET close=excluded.close, volume=excluded.volume "
        "WHERE price_history.source = 'portal'", rows)
    out["saved"] = len(rows)

    # KSE-100 level
    members = [q for q in quotes if q["index_points"] is not None]
    if members:
        points = sum(q["index_points"] for q in members)
        move = index_return_pct([(q["index_weight_pct"], q["change_pct"]) for q in members
                                 if q["index_weight_pct"] is not None and q["change_pct"] is not None])
        prev_level = conn.execute(
            "SELECT date, close FROM price_history WHERE symbol='KSE100' AND date < ? ORDER BY date DESC LIMIT 1",
            (day,)).fetchone()
        level = source = None
        if prev_level and previous_session and prev_level["date"] == previous_session.isoformat():
            level, source = prev_level["close"] + points, "derived"
        elif move is not None and abs(move) >= MIN_ESTIMATE_MOVE_PCT:
            level, source = points / (move / 100) + points, "estimated"
        if level is not None:
            conn.execute(
                "INSERT INTO price_history(symbol, date, close, source) VALUES ('KSE100',?,?,?) "
                "ON CONFLICT(symbol, date) DO UPDATE SET close=excluded.close, source=excluded.source "
                "WHERE price_history.source != 'history'", (day, round(level, 2), source))
            out["index"] = source
    conn.commit()
    return out


# ---------------------------------------------------------------- PSX daily market summary files
def save_closing_file(conn: sqlite3.Connection, day: date, rows: list, known: set[str] | None = None) -> int:
    """Save one day of PSX's market summary file (see psx_parsers.parse_closing_file) to `price_history`.

    These are PSX's official closing prices, so they replace the app's own close-only snapshot ('portal')
    and a provider row for that day. The KSE-100 level is not in the file and is never touched.
    `known`: the listed symbols (from the screener); other lines are left out. Returns rows written."""
    d = day.isoformat()
    data = [(r.symbol, d, r.open, r.high, r.low, r.close, r.volume) for r in rows
            if r.symbol != "KSE100" and (not known or r.symbol in known)]
    conn.executemany(
        "INSERT INTO price_history(symbol, date, open, high, low, close, volume, source) VALUES (?,?,?,?,?,?,?,'psx_file') "
        "ON CONFLICT(symbol, date) DO UPDATE SET open=excluded.open, high=excluded.high, low=excluded.low, "
        "close=excluded.close, volume=excluded.volume, source='psx_file'", data)
    conn.commit()
    return len(data)


def record_history_file(conn: sqlite3.Connection, day: date, status: str, rows: int = 0) -> None:
    conn.execute(
        "INSERT INTO history_files(date, status, rows, fetched_at) VALUES (?,?,?,?) "
        "ON CONFLICT(date) DO UPDATE SET status=excluded.status, rows=excluded.rows, fetched_at=excluded.fetched_at",
        (day.isoformat(), status, rows, utc_now()))
    conn.commit()


def history_files_done(conn: sqlite3.Connection) -> set[str]:
    """Days whose file was read, or that PSX has no file for: never asked for again."""
    return {r[0] for r in conn.execute("SELECT date FROM history_files")}


# ---------------------------------------------------------------- job bookkeeping (/health)
def record_job_run(conn: sqlite3.Connection, job: str, started_at: str, ok: bool, message: str = "") -> None:
    conn.execute(
        "INSERT INTO job_runs(job, started_at, finished_at, ok, message) VALUES (?,?,?,?,?)",
        (job, started_at, utc_now(), int(ok), message[:500]),
    )
    conn.commit()


def last_job_runs(conn: sqlite3.Connection) -> dict[str, dict]:
    """Most recent run per job, plus the most recent SUCCESSFUL finish time."""
    out: dict[str, dict] = {}
    for r in conn.execute(
        "SELECT job, started_at, finished_at, ok, message FROM job_runs WHERE id IN "
        "(SELECT MAX(id) FROM job_runs GROUP BY job)"
    ):
        ok_row = conn.execute(
            "SELECT MAX(finished_at) FROM job_runs WHERE job = ? AND ok = 1", (r["job"],)
        ).fetchone()
        out[r["job"]] = {
            "last_started": r["started_at"], "last_finished": r["finished_at"], "last_ok": bool(r["ok"]),
            "message": r["message"], "last_success": ok_row[0],
        }
    return out


# ---------------------------------------------------------------- news headlines (phase 7)
def save_news(conn: sqlite3.Connection, items, matcher) -> tuple[int, int]:
    """Store headlines (source, date, title, link only) with the companies they were linked to.
    Returns (new headlines, headlines linked to at least one company). Re-running is harmless."""
    new = linked = 0
    for it in items:
        symbols = matcher.match(it.title)
        cur = conn.execute(
            "INSERT OR IGNORE INTO news(symbol, published_at, title, source, url) VALUES (?,?,?,?,?)",
            (symbols[0] if symbols else None, it.published_at, it.title, it.source, it.url),
        )
        new += cur.rowcount
        row = conn.execute("SELECT id FROM news WHERE url=?", (it.url,)).fetchone()
        conn.execute("DELETE FROM news_tickers WHERE news_id=?", (row["id"],))  # the matching rules may have changed
        conn.executemany("INSERT OR IGNORE INTO news_tickers(news_id, symbol) VALUES (?,?)",
                         [(row["id"], s) for s in symbols])
        linked += bool(symbols)
    conn.commit()
    return new, linked


def prune_news(conn: sqlite3.Connection, keep_days: int) -> int:
    cutoff = (datetime.now(timezone.utc) - timedelta(days=keep_days)).strftime("%Y-%m-%dT%H:%M:%SZ")
    conn.execute("DELETE FROM news_tickers WHERE news_id IN (SELECT id FROM news WHERE published_at < ?)", (cutoff,))
    n = conn.execute("DELETE FROM news WHERE published_at < ?", (cutoff,)).rowcount
    conn.commit()
    return n


def news_for_symbols(conn: sqlite3.Connection, symbols: list[str], limit: int = 5) -> list[dict]:
    """Newest headlines linked to any of these companies: {symbol, source, date, title, url}."""
    if not symbols:
        return []
    marks = ",".join("?" * len(symbols))
    rows = conn.execute(
        f"SELECT t.symbol, n.source, n.published_at, n.title, n.url FROM news n JOIN news_tickers t ON t.news_id = n.id "
        f"WHERE t.symbol IN ({marks}) ORDER BY n.published_at DESC, n.id DESC", symbols).fetchall()
    out, seen = [], set()
    for r in rows:
        if r["url"] in seen:
            continue
        seen.add(r["url"])
        out.append({"symbol": r["symbol"], "source": r["source"], "date": pkt_date(r["published_at"]),
                    "published_at": r["published_at"], "title": r["title"], "url": r["url"]})
        if len(out) >= limit:
            break
    return out
