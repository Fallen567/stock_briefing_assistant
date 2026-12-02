from dataclasses import replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app import storage
from app.data.base import IndexSnapshot
from app.data.psx_parsers import parse_company_page, parse_kse100_page, parse_screener_page
from app.data.psx_portal import PortalError
from app.db import connect, init_db
from app.health import build_health
from app.jobs import Jobs
from app.market_hours import MarketCalendar
from app.scheduler import build_scheduler
from app.settings import get_settings, load_insights_config, load_market_config

FX = Path(__file__).parent / "fixtures"
PKT = ZoneInfo("Asia/Karachi")


# ------------------------------------------------------------------ market calendar
@pytest.fixture(scope="module")
def cal():
    return MarketCalendar(load_market_config())


def pkt(y, m, d, hh, mm):
    return datetime(y, m, d, hh, mm, tzinfo=PKT)


def test_market_open_and_closed_times(cal):
    assert cal.is_open(pkt(2026, 11, 19, 10, 0))      # Thursday morning
    assert not cal.is_open(pkt(2026, 11, 19, 15, 31))  # Thursday just after close
    assert cal.is_open(pkt(2026, 11, 20, 16, 0))      # Friday sessions run later
    assert not cal.is_open(pkt(2026, 11, 21, 11, 0))  # Saturday
    assert not cal.is_open(pkt(2026, 11, 22, 11, 0))  # Sunday
    assert not cal.is_open(pkt(2026, 11, 19, 9, 0))   # before open


def test_open_check_converts_timezones(cal):
    utc_time = datetime(2026, 11, 19, 6, 0, tzinfo=timezone.utc)  # = 11:00 in Karachi
    assert cal.is_open(utc_time)


def test_holidays_close_the_market():
    cfg = load_market_config() | {"holidays": ["2026-11-19"]}
    assert not MarketCalendar(cfg).is_open(pkt(2026, 11, 19, 10, 0))


def test_after_close_slots_group_weekdays(cal):
    slots = dict((days, (h, m)) for days, h, m in cal.after_close_slots())
    assert slots["mon,tue,wed,thu"] == (16, 0)  # 15:30 close + 30 min
    assert slots["fri"] == (17, 0)


# ------------------------------------------------------------------ test doubles for PSX
class FakePortal:
    def __init__(self, fail_kse=False, bad=()):
        self.fail_kse, self.bad, self.calls = fail_kse, set(bad), []
        self._rows = parse_screener_page((FX / "screener.html").read_bytes())
        self._page = parse_company_page((FX / "company_OGDC.html").read_bytes(), "OGDC")
        self._snap = IndexSnapshot(parse_kse100_page((FX / "indices_KSE100.html").read_bytes()))

    def kse100(self):
        self.calls.append("kse100")
        if self.fail_kse:
            raise PortalError("PSX portal returned HTTP 403 for /indices/KSE100")
        return self._snap

    def screener(self):
        self.calls.append("screener")
        return self._rows

    def company(self, symbol):
        self.calls.append(f"company:{symbol}")
        if symbol in self.bad:
            raise PortalError("HTTP 500")
        return replace(self._page, symbol=symbol)


class FakeHistory:
    def __init__(self, fail=()):
        self.fail, self.calls = set(fail), []

    def history(self, symbol, start, end=None):
        self.calls.append((symbol, start))
        if symbol in self.fail:
            raise RuntimeError("psxdata broke")
        days = pd.bdate_range(end=pd.Timestamp("2026-11-20"), periods=70)
        return pd.DataFrame({"date": days, "open": 100.0, "high": 101.0, "low": 99.0, "close": 100.5, "volume": 1000})


@pytest.fixture
def db_path(tmp_path):
    p = tmp_path / "t.db"
    c = connect(p)
    init_db(c)
    c.close()
    return p


def add_holding(db_path, symbol):
    c = connect(db_path)
    c.execute("INSERT INTO holdings(symbol, shares, buy_price, buy_date, created_at) VALUES (?,10,100,'2026-01-01','x')", (symbol,))
    c.commit()
    c.close()


def make_jobs(db_path, cal, portal=None, history=None, **kw):
    return Jobs(db_path, portal or FakePortal(), history or FakeHistory(), cal, **kw)


def run_info(db_path):
    c = connect(db_path)
    try:
        return storage.last_job_runs(c)
    finally:
        c.close()


# ------------------------------------------------------------------ jobs
def test_refresh_quotes_uses_one_request_even_with_holdings(db_path, cal):
    add_holding(db_path, "ZZZZ")  # outside the KSE-100: covered by the screener job, not here
    portal = FakePortal()
    assert make_jobs(db_path, cal, portal).refresh_quotes(force=True) is True
    assert portal.calls == ["kse100"]
    c = connect(db_path)
    assert c.execute("SELECT COUNT(*) FROM quotes").fetchone()[0] == 100
    assert c.execute("SELECT COUNT(*) FROM market_snapshot").fetchone()[0] == 1
    c.close()
    assert run_info(db_path)["refresh_quotes"]["last_ok"] is True


def test_refresh_quotes_skips_when_market_closed(db_path):
    closed = MarketCalendar({"timezone": "Asia/Karachi", "sessions": {}})
    portal = FakePortal()
    assert make_jobs(db_path, closed, portal).refresh_quotes() is None
    assert portal.calls == [] and run_info(db_path) == {}


def test_failed_fetch_is_recorded_not_raised(db_path, cal):
    ok = make_jobs(db_path, cal, FakePortal(fail_kse=True)).refresh_quotes(force=True)
    assert ok is False
    info = run_info(db_path)["refresh_quotes"]
    assert info["last_ok"] is False and "403" in info["message"]


def test_partial_failure_marks_job_failed_but_keeps_good_data(db_path, cal):
    add_holding(db_path, "HBL")
    add_holding(db_path, "LUCK")
    jobs = make_jobs(db_path, cal, FakePortal(bad={"LUCK"}))
    jobs.refresh_screener(force=True)
    assert jobs.refresh_profiles() is False
    assert "FAILED for LUCK" in run_info(db_path)["refresh_profiles"]["message"]
    c = connect(db_path)
    assert storage.symbols_needing_profile(c, ["HBL", "LUCK"]) == ["LUCK"]  # the good one was saved
    c.close()


def test_backfill_loads_history_then_becomes_a_noop(db_path, cal):
    add_holding(db_path, "HBL")
    hist = FakeHistory()
    jobs = make_jobs(db_path, cal, history=hist)
    assert jobs.backfill_history() is True
    assert {s for s, _ in hist.calls} == {"KSE100", "HBL"}
    c = connect(db_path)
    assert storage.history_days(c, "KSE100") == 70 and storage.history_days(c, "HBL") == 70
    c.close()
    n = len(hist.calls)
    jobs.backfill_history()
    assert len(hist.calls) == n  # nothing more to fetch
    assert "already complete" in run_info(db_path)["backfill_history"]["message"]


def test_backfill_reports_symbols_that_failed(db_path, cal):
    add_holding(db_path, "HBL")
    make_jobs(db_path, cal, history=FakeHistory(fail={"HBL"})).backfill_history()
    info = run_info(db_path)["backfill_history"]
    assert info["last_ok"] is False and "HBL" in info["message"]


def test_profiles_cover_only_held_stocks_in_batches(db_path, cal):
    portal = FakePortal()
    jobs = make_jobs(db_path, cal, portal, profile_batch=2)
    jobs.refresh_screener(force=True)  # 700+ symbols known
    portal.calls.clear()
    jobs.refresh_profiles()
    assert portal.calls == []  # no holdings -> no company pages at all (no more 100-page trickle)
    for s in ("HBL", "LUCK", "OGDC"):
        add_holding(db_path, s)
    jobs.refresh_profiles()
    assert portal.calls == ["company:HBL", "company:LUCK"]
    assert "1 still queued" in run_info(db_path)["refresh_profiles"]["message"]
    jobs.refresh_profiles()
    assert portal.calls[-1] == "company:OGDC"
    jobs.refresh_profiles()
    assert len(portal.calls) == 3  # all fresh for a week


def test_after_close_saves_history_and_profiles(db_path, cal):
    add_holding(db_path, "ZZZZ")
    portal, hist = FakePortal(), FakeHistory()
    assert make_jobs(db_path, cal, portal, hist).after_close() is True
    assert "company:ZZZZ" in portal.calls
    assert {s for s, _ in hist.calls} == {"KSE100", "ZZZZ"}
    assert "briefing stored" in run_info(db_path)["after_close"]["message"]
    c = connect(db_path)
    row = c.execute("SELECT facts_json, text FROM briefing").fetchone()
    c.close()
    assert row is not None and "Information only, not investment advice." in row["text"]


def test_scheduler_registers_the_planned_jobs(db_path, cal):
    sched = build_scheduler(make_jobs(db_path, cal), cal, load_market_config())
    ids = {j.id for j in sched.get_jobs()}
    assert {"refresh_quotes", "refresh_screener", "refresh_profiles", "refresh_news", "startup",
            "after_close_0", "after_close_1"} <= ids
    assert all(j.max_instances == 1 for j in sched.get_jobs())  # slow PSX can't stack runs


# ------------------------------------------------------------------ health
def test_health_empty_then_ok_then_stale(db_path, cal):
    c = connect(db_path)
    now = datetime(2026, 11, 19, 6, 30, tzinfo=timezone.utc)  # Thursday 11:30 Karachi: market open
    assert build_health(c, cal, now)["status"] == "empty"
    snap = IndexSnapshot(parse_kse100_page((FX / "indices_KSE100.html").read_bytes()))
    storage.upsert_index_snapshot(c, snap)
    c.execute("UPDATE quotes SET fetched_at = ?", (now.strftime("%Y-%m-%dT%H:%M:%SZ"),))
    c.commit()
    h = build_health(c, cal, now)
    assert h["status"] == "ok" and h["market_open"] is True and h["quotes"]["count"] == 100
    later = now + timedelta(minutes=20)  # nothing refreshed for 20 min while the market is open
    assert build_health(c, cal, later)["status"] == "stale"
    closed = datetime(2026, 11, 22, 8, 0, tzinfo=timezone.utc)  # Sunday: old data is expected
    assert build_health(c, cal, closed)["status"] == "ok"
    c.close()


def test_health_lists_holdings_missing_history(db_path, cal):
    add_holding(db_path, "HBL")
    c = connect(db_path)
    assert build_health(c, cal)["history"]["holdings_missing_history"] == ["HBL"]
    c.close()


def test_health_endpoint_runs_with_lifespan_and_no_scheduler(tmp_path, monkeypatch):
    monkeypatch.setenv("RUN_SCHEDULER", "false")
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "api.db"))
    get_settings.cache_clear()
    from app.main import create_app

    try:
        with TestClient(create_app()) as client:
            r = client.get("/health")
            assert r.status_code == 200
            body = r.json()
            assert body["status"] == "empty" and body["holdings"] == 0
            assert set(body) >= {"status", "market_open", "quotes", "history", "jobs", "server_time_pkt"}
    finally:
        get_settings.cache_clear()


# ------------------------------------------------------------------ config files
def test_insights_config_has_banned_words_and_thresholds():
    cfg = load_insights_config()
    assert {"buy", "sell", "hold", "should"} <= set(cfg["banned_words"])
    assert cfg["anomaly"]["z_threshold"] == {"low": 2.5, "normal": 2.0, "high": 1.5}
