from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
import pytest

from app import storage
from app.cache import TtlCache
from app.data.base import IndexSnapshot
from app.data.cleaning import clean_ohlcv
from app.data.psx_parsers import parse_company_page, parse_kse100_page
from app.db import connect, init_db

FX = Path(__file__).parent / "fixtures"


@pytest.fixture
def conn():
    c = connect(":memory:")
    init_db(c)
    return c


@pytest.fixture(scope="module")
def snap():
    return IndexSnapshot(parse_kse100_page((FX / "indices_KSE100.html").read_bytes()))


@pytest.fixture(scope="module")
def ogdc():
    return parse_company_page((FX / "company_OGDC.html").read_bytes(), "OGDC")


def test_init_db_is_idempotent_and_creates_all_tables(conn):
    init_db(conn)  # second call must not fail
    names = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    expected = {"holdings", "symbols", "quotes", "price_history", "fundamentals", "announcements", "news",
                "analytics_snapshot", "market_snapshot", "briefing", "http_cache", "events", "job_runs"}
    assert expected <= names


def test_holdings_constraints(conn):
    import sqlite3
    with pytest.raises(sqlite3.IntegrityError):  # shares must be > 0
        conn.execute("INSERT INTO holdings(symbol, shares, buy_price, buy_date, created_at) VALUES ('OGDC',0,100,'2026-01-01','x')")
    with pytest.raises(sqlite3.IntegrityError):  # price must be > 0
        conn.execute("INSERT INTO holdings(symbol, shares, buy_price, buy_date, created_at) VALUES ('OGDC',5,-1,'2026-01-01','x')")


def test_index_snapshot_saved_and_idempotent(conn, snap):
    assert storage.upsert_index_snapshot(conn, snap) == 100
    storage.upsert_index_snapshot(conn, snap)  # re-running a job must not duplicate rows
    assert conn.execute("SELECT COUNT(*) FROM symbols WHERE in_kse100 = 1").fetchone()[0] == 100
    assert conn.execute("SELECT COUNT(*) FROM quotes").fetchone()[0] == 100
    q = storage.get_quote(conn, "ogdc")
    assert q["source"] == "index" and q["ex_dividend"] == 1  # XD flag survived the round trip
    m = conn.execute("SELECT * FROM market_snapshot ORDER BY fetched_at DESC").fetchone()
    assert m["points_change"] == snap.points_change and m["advancers"] == snap.advancers


def test_company_page_saved_with_sector_circuit_limits_and_fundamentals(conn, ogdc):
    storage.upsert_company_page(conn, ogdc)
    storage.upsert_company_page(conn, ogdc)  # idempotent, announcements are not duplicated
    s = conn.execute("SELECT * FROM symbols WHERE symbol='OGDC'").fetchone()
    assert s["sector"] == "Oil & Gas Exploration Companies"
    q = storage.get_quote(conn, "OGDC")
    assert (q["price"], q["circuit_low"], q["circuit_high"], q["source"]) == (312.55, 281.51, 344.07, "company")
    assert q["as_of"] == "2026-11-20T16:49"
    f = conn.execute("SELECT * FROM fundamentals WHERE symbol='OGDC'").fetchone()
    assert f["pe"] == 5.12 and f["eps"] == 56.35 and f["wk52_high"] == 352.0
    assert conn.execute("SELECT COUNT(*) FROM announcements WHERE symbol='OGDC'").fetchone()[0] == len(ogdc.announcements)


def test_index_refresh_keeps_circuit_limits_from_company_page(conn, snap, ogdc):
    storage.upsert_company_page(conn, ogdc)
    storage.upsert_index_snapshot(conn, snap)  # thinner row must not wipe the limits
    q = storage.get_quote(conn, "OGDC")
    assert q["circuit_low"] == 281.51 and q["circuit_high"] == 344.07


def test_sector_survives_index_refresh(conn, snap, ogdc):
    storage.upsert_company_page(conn, ogdc)
    storage.upsert_index_snapshot(conn, snap)
    assert conn.execute("SELECT sector FROM symbols WHERE symbol='OGDC'").fetchone()[0] == "Oil & Gas Exploration Companies"


def history_frame(days):
    start = datetime(2026, 1, 1)
    rows = [(start + timedelta(days=i), 10 + i, 11 + i, 9 + i, 10.5 + i, 1000) for i in range(days)]
    return clean_ohlcv(pd.DataFrame(rows, columns=["date", "open", "high", "low", "close", "volume"]))[0]


def test_history_roundtrip_upsert_and_order(conn):
    df = history_frame(5)
    assert storage.save_history(conn, "ogdc", df) == 5
    storage.save_history(conn, "OGDC", df)  # upsert, no duplicates
    out = storage.load_history(conn, "OGDC")
    assert len(out) == 5 and out["date"].is_monotonic_increasing
    assert list(out["close"]) == list(df["close"])
    assert len(storage.load_history(conn, "OGDC", limit=2)) == 2
    assert storage.load_history(conn, "OGDC", limit=2)["date"].iloc[-1] == df["date"].iloc[-1]


def test_symbols_needing_history(conn):
    storage.save_history(conn, "AAA", history_frame(60))
    storage.save_history(conn, "BBB", history_frame(10))
    assert storage.symbols_needing_history(conn, ["AAA", "BBB", "CCC"]) == ["BBB", "CCC"]


def test_symbols_needing_profile(conn, ogdc):
    storage.upsert_company_page(conn, ogdc)
    assert storage.symbols_needing_profile(conn, ["OGDC", "NEWCO"]) == ["NEWCO"]
    conn.execute("UPDATE symbols SET company_fetched_at='2020-01-01T00:00:00Z' WHERE symbol='OGDC'")
    assert storage.symbols_needing_profile(conn, ["OGDC"]) == ["OGDC"]  # older than a week


def test_job_runs_report_last_success(conn):
    storage.record_job_run(conn, "refresh_quotes", "2026-11-21T10:00:00Z", True, "ok")
    storage.record_job_run(conn, "refresh_quotes", "2026-11-21T10:05:00Z", False, "PSX returned HTTP 403")
    info = storage.last_job_runs(conn)["refresh_quotes"]
    assert info["last_ok"] is False and "403" in info["message"]
    assert info["last_success"] is not None  # the earlier good run is still reported


def test_tracked_symbols_come_from_holdings(conn):
    for s in ("HBL", "OGDC", "HBL"):
        conn.execute("INSERT INTO holdings(symbol, shares, buy_price, buy_date, created_at) VALUES (?,10,100,'2026-01-01','x')", (s,))
    assert storage.tracked_symbols(conn) == ["HBL", "OGDC"]


# ------------------------------------------------------------------ TTL cache
class Clock:
    def __init__(self):
        self.t = datetime(2026, 11, 21, 12, 0, tzinfo=timezone.utc)

    def __call__(self):
        return self.t


def test_cache_fresh_then_expired(conn):
    clock = Clock()
    cache = TtlCache(conn, now=clock)
    cache.set("k", "body", ttl_s=300)
    assert cache.get("k").body == "body"
    clock.t += timedelta(seconds=299)
    assert cache.get("k") is not None
    clock.t += timedelta(seconds=2)
    assert cache.get("k") is None  # expired
    assert cache.peek_stale("k").stale is True


def test_get_or_fetch_uses_cache_without_fetching(conn):
    cache = TtlCache(conn, now=Clock())
    calls = []
    fetch = lambda: calls.append(1) or "page"
    assert cache.get_or_fetch("k", 300, fetch).body == "page"
    assert cache.get_or_fetch("k", 300, fetch).body == "page"
    assert len(calls) == 1


def test_get_or_fetch_falls_back_to_stale_when_fetch_fails(conn):
    clock = Clock()
    cache = TtlCache(conn, now=clock)
    cache.set("k", "old page", ttl_s=60)
    clock.t += timedelta(hours=1)

    def boom():
        raise RuntimeError("PSX down")

    res = cache.get_or_fetch("k", 60, boom)
    assert res.body == "old page" and res.stale is True
    assert cache.get_or_fetch("never-seen", 60, boom) is None
