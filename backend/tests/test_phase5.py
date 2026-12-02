"""Phase 5 backend: saved-close history for sparklines."""

from datetime import date

import pytest
from fastapi.testclient import TestClient

from app.db import connect, init_db
from app.services import history
from app.services import portfolio as pf_svc
from app.settings import get_settings

TODAY = date(2026, 12, 2)


@pytest.fixture
def conn():
    c = connect(":memory:")
    init_db(c)
    for s in ("A", "B", "KSE100"):
        c.execute("INSERT INTO symbols(symbol, name) VALUES (?,?)", (s, s))
    return c


def close(c, symbol, day, value, source="portal"):
    c.execute("INSERT INTO price_history(symbol, date, close, source) VALUES (?,?,?,?)", (symbol, day, value, source))


def test_symbol_history_is_oldest_first_windowed_and_labelled(conn):
    for day, v in (("2026-11-30", 12), ("2026-11-27", 11), ("2026-10-01", 5), ("2026-12-03", 99)):  # last two: too old / future
        close(conn, "A", day, v)
    out = history.symbol_history(conn, ["A", "B"], days=30, today=TODAY)
    assert [(r["date"], r["close"], r["source"]) for r in out["A"]] == [("2026-11-27", 11, "portal"), ("2026-11-30", 12, "portal")]
    assert out["B"] == []  # a symbol with nothing saved is an empty list, not an error


def test_worked_example_portfolio_history(conn):
    """A: 10 shares, B: 5 shares, both bought before day 1.
    day 1: A 100, B 200 -> 10x100 + 5x200 = 2000
    day 2: A 110, B has no close  -> skipped (a partial sum would look like a fall)
    day 3: A 120, B 210 -> 10x120 + 5x210 = 2250
    A third lot (C 4 shares) bought on day 3 only counts from day 3."""
    pf_svc.add_lot(conn, "A", 10, 90, date(2026, 1, 1))
    pf_svc.add_lot(conn, "B", 5, 150, date(2026, 1, 1))
    for day, a, b in (("2026-11-25", 100, 200), ("2026-11-26", 110, None), ("2026-11-27", 120, 210)):
        close(conn, "A", day, a)
        if b is not None:
            close(conn, "B", day, b)
    out = history.portfolio_history(conn, days=30, today=TODAY)
    assert out["points"] == [{"date": "2026-11-25", "value": 2000.0}, {"date": "2026-11-27", "value": 2250.0}]
    assert (out["days_saved"], out["skipped_days"], out["stocks"]) == (3, 1, 2)
    conn.execute("INSERT INTO symbols(symbol, name) VALUES ('C','C')")
    pf_svc.add_lot(conn, "C", 4, 50, date(2026, 11, 27))
    close(conn, "C", "2026-11-27", 10)
    assert history.portfolio_history(conn, 30, TODAY)["points"][-1]["value"] == 2290.0  # 2250 + 4x10
    assert history.portfolio_history(conn, 30, TODAY)["points"][0]["value"] == 2000.0  # C not yet bought on day 1


def test_empty_portfolio_has_no_points(conn):
    assert history.portfolio_history(conn, 30, TODAY) == {"points": [], "stocks": 0, "days_saved": 0, "skipped_days": 0}


@pytest.fixture
def client(tmp_path, monkeypatch):
    db = tmp_path / "h.db"
    c = connect(db)
    init_db(c)
    c.execute("INSERT INTO symbols(symbol, name) VALUES ('OGDC','Oil')")
    for day in ("2026-01-02", "2026-01-05"):
        close(c, "OGDC", day, 300)
    c.commit()
    c.close()
    monkeypatch.setenv("RUN_SCHEDULER", "false")
    monkeypatch.setenv("DATABASE_PATH", str(db))
    get_settings.cache_clear()
    from app.main import create_app

    with TestClient(create_app()) as tc:
        yield tc
    get_settings.cache_clear()


def test_history_endpoints(client):
    body = client.get("/api/history?symbols=ogdc,HBL&days=400").json()
    assert body["days"] == 400 and set(body["series"]) == {"OGDC", "HBL"} and body["series"]["HBL"] == []
    # window is measured from today: January rows fall outside a 3-day window whenever "today" is later
    assert client.get("/api/history?symbols=OGDC&days=1").json()["series"]["OGDC"] == []
    assert client.get("/api/history/portfolio?days=30").json()["points"] == []
    for bad in ("/api/history", "/api/history?symbols=", "/api/history?symbols=bad%20sym", "/api/history?symbols=A&days=0",
                "/api/history?symbols=A&days=9999", "/api/history?symbols=" + ",".join(f"S{i}" for i in range(31))):
        assert client.get(bad).status_code == 422, bad


def test_since_last_visit_is_computed_in_python(client):
    """Value then Rs 1 000, now 1 050 with the same amount paid: +50.00, +5.00%.
    If the amount paid changed (shares added), the difference is not comparable and no number is given."""
    c = connect(client_db(client))
    c.execute("INSERT INTO quotes(symbol, price, change, change_pct, fetched_at, source) VALUES ('OGDC', 105, 1, 1, 'x', 'index')")
    pf_svc.add_lot(c, "OGDC", 10, 100, date(2025, 1, 1))  # cost 1000, value 1050
    c.close()
    same = client.get("/api/overview/since?previous_value=1000&previous_cost=1000").json()
    assert same == {"comparable": True, "previous_value": 1000.0, "value": 1050.0, "change": 50.0, "change_pct": 5.0}
    changed = client.get("/api/overview/since?previous_value=1000&previous_cost=500").json()
    assert changed["comparable"] is False and changed["change"] is None
    assert client.get("/api/overview/since?previous_value=-1&previous_cost=1").status_code == 422
    assert client.get("/api/overview/since?previous_value=nan&previous_cost=1").status_code == 422


def client_db(client):
    return get_settings().resolved_db_path()


def test_attention_items_carry_the_move_split_for_the_expanded_card():
    from app.services import insights
    from app.settings import load_insights_config

    cfg = load_insights_config()
    limit = insights._make(cfg, "price_limit_hit", "holding", "AAA", "attention", 3, 0.5, "limit_upper",
                           {"symbol": "AAA", "limit": 10.0, "when": "today"}, "x")
    move = insights._make(cfg, "move_attribution", "holding", "AAA", "info", 0.5, 0.5, "attribution_market",
                          {"symbol": "AAA", "stock_pct": 2.0, "market_pct": 1.0, "sector_pct": None, "specific_pct": 1.0,
                           "when": "today", "sector": "x"}, "assumed beta")
    item = insights.rank_attention(cfg, {"AAA": [limit, move]})[0]
    assert item["also"][0]["category"] == "move_attribution" and item["also"][0]["facts"]["market_pct"] == 1.0
    assert item["also"][0]["how_we_know"] == "assumed beta"
