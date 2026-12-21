"""Market page (sectors, movers, breadth) and the portfolio's year calendar.

All prices below are SYNTHETIC and exist only inside these tests (CLAUDE.md: mocks are test fixtures only).
"""

from __future__ import annotations

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient

from app.db import connect, init_db
from app.services import market_view as mv

TODAY = date(2026, 12, 4)  # a Friday


@pytest.fixture
def conn():
    c = connect(":memory:")
    init_db(c)
    return c


def stock(c, symbol, sector, change_pct, cap=None, points=None, price=100.0):
    c.execute("INSERT INTO symbols(symbol, name, sector) VALUES (?,?,?)", (symbol, f"{symbol} Limited", sector))
    c.execute("INSERT INTO quotes(symbol, price, change_pct, index_points, fetched_at, source) VALUES (?,?,?,?,?, 'portal')",
              (symbol, price, change_pct, points, "2026-12-04T10:00:00Z"))
    if cap is not None:
        c.execute("INSERT INTO fundamentals(symbol, market_cap, fetched_at) VALUES (?,?,?)", (symbol, cap, "2026-12-04T10:00:00Z"))


def weekdays(n: int, end: date = TODAY) -> list[str]:
    out, d = [], end
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d.isoformat())
        d -= timedelta(days=1)
    return list(reversed(out))


def closes(c, symbol, days, prices):
    c.executemany("INSERT INTO price_history(symbol, date, close, source) VALUES (?,?,?, 'psx_file')",
                  [(symbol, d, p) for d, p in zip(days, prices)])


def hold(c, symbol, shares, buy_date="2026-01-01"):
    c.execute("INSERT INTO holdings(symbol, shares, buy_price, buy_date, created_at) VALUES (?,?,?,?,?)",
              (symbol, shares, 100.0, buy_date, "2026-01-01T00:00:00Z"))


def test_sector_move_is_weighted_by_company_size(conn):
    # big bank +1%, small bank -3%: weighted by size the sector is up, a plain average would say down
    stock(conn, "BIG", "Banks", 1.0, cap=900)
    stock(conn, "SMALL", "Banks", -3.0, cap=100)
    stock(conn, "THIRD", "Banks", 0.0, cap=None)  # no size: counted as unchanged, left out of the average
    stock(conn, "C1", "Cement", -2.0, cap=50)
    stock(conn, "C2", "Cement", -1.0, cap=50)
    stock(conn, "C3", "Cement", -1.5)
    out = mv.sectors_today(conn)
    banks = next(s for s in out["sectors"] if s["sector"] == "Banks")
    assert banks["change_pct"] == pytest.approx(0.6) and banks["weighted"] is True
    assert (banks["up"], banks["down"], banks["flat"], banks["count"]) == (1, 1, 1, 3)
    assert out["sectors"][0]["sector"] == "Banks"  # biggest sector first
    assert out["totals"] == {"up": 1, "down": 4, "flat": 1, "count": 6}
    assert "The sector that rose most was Banks, up 0.60%" in " ".join(out["sentences"])
    assert "The sector that fell most was Cement, down 1.50%" in " ".join(out["sentences"])


def test_a_one_company_sector_is_never_called_the_best_sector(conn):
    stock(conn, "LIMIT", "Tiny", 10.0, cap=10)
    for i in range(3):
        stock(conn, f"B{i}", "Banks", 0.5, cap=100)
        stock(conn, f"C{i}", "Cement", -0.5, cap=100)
    text = " ".join(mv.sectors_today(conn)["sentences"])
    assert "Tiny" not in text and "Banks" in text


def test_movers_by_percent_and_by_index_points(conn):
    stock(conn, "A", "X", 5.0, points=10.0)
    stock(conn, "B", "X", 1.0, points=300.0)  # small move, big company: pushed the index most
    stock(conn, "C", "X", -4.0, points=-50.0)
    stock(conn, "D", "X", 9.0)  # not in the KSE-100: never listed
    m = mv.movers(conn)
    assert m["count"] == 3
    assert [r["symbol"] for r in m["risers"]] == ["A", "B"]
    assert [r["symbol"] for r in m["pushed_up"]] == ["B", "A"]
    assert [r["symbol"] for r in m["fallers"]] == ["C"] and [r["symbol"] for r in m["pulled_down"]] == ["C"]


def test_breadth_counts_only_shares_with_a_close_on_both_days(conn):
    days = weekdays(3)
    closes(conn, "UP", days, [10, 11, 12])
    closes(conn, "DOWN", days, [10, 9, 9])
    closes(conn, "GAP", [days[0], days[2]], [10, 20])  # no close on the middle day: not counted on the last day
    closes(conn, "KSE100", days, [1, 2, 3])  # the index is not a share
    pts = {p["date"]: p for p in mv.breadth_history(conn, 30, TODAY)["points"]}
    assert (pts[days[1]]["up"], pts[days[1]]["down"]) == (1, 1)
    assert (pts[days[2]]["up"], pts[days[2]]["down"], pts[days[2]]["flat"]) == (1, 0, 1)
    assert pts[days[2]]["up_share"] == 100.0


def test_calendar_moves_compare_with_the_day_before_and_ignore_new_purchases(conn):
    days = weekdays(6)
    closes(conn, "AAA", days, [100, 110, 99, 99, 108.9, 119.79])
    closes(conn, "BBB", days, [50, 50, 50, 50, 50, 50])
    hold(conn, "AAA", 10)
    hold(conn, "BBB", 100, buy_date=days[3])  # bought later: its money is no "gain"
    cal = mv.portfolio_calendar(conn, TODAY)
    by = {d["date"]: d for d in cal["days"]}
    assert by[days[1]]["change_pct"] == 10.0 and by[days[1]]["change"] == 100.0
    assert by[days[2]]["change_pct"] == -10.0
    assert by[days[4]]["change_pct"] == round(100 * 99 / (990 + 5000), 2)  # AAA +Rs 99; BBB held from day 3 on
    s = cal["summary"]
    assert s["best"]["date"] == days[1] and s["worst"]["date"] == days[2]
    assert s["longest_rise"] == 2 and s["longest_rise_end"] == days[5]
    assert any("2 trading days in a row" in x for x in cal["sentences"])
    month = cal["months"][-1]
    assert month["days"] == len([d for d in cal["days"] if d["date"].startswith(month["month"])])


def test_calendar_skips_a_day_with_a_missing_close(conn):
    days = weekdays(4)
    closes(conn, "AAA", days, [100, 101, 102, 103])
    closes(conn, "BBB", [days[0], days[1], days[3]], [10, 10, 10])
    hold(conn, "AAA", 1)
    hold(conn, "BBB", 1)
    got = [d["date"] for d in mv.portfolio_calendar(conn, TODAY)["days"]]
    assert got == [days[1]]  # day 2 and 3 each miss BBB on one side


def test_no_holdings_no_calendar(conn):
    assert mv.portfolio_calendar(conn, TODAY)["days"] == []


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "mv.db"))
    monkeypatch.setenv("RUN_SCHEDULER", "false")
    from app.settings import get_settings
    get_settings.cache_clear()
    from app.main import create_app
    with TestClient(create_app()) as c:
        yield c
    get_settings.cache_clear()


def test_endpoints_answer_and_validate(client):
    assert client.get("/api/market/sectors").json()["sectors"] == []
    assert client.get("/api/market/movers").json()["count"] == 0
    assert client.get("/api/market/breadth?days=30").json()["points"] == []
    assert client.get("/api/market/breadth?days=2").status_code == 422
    assert client.get("/api/history/portfolio/calendar").json()["days"] == []


def test_terrain_draws_only_companies_with_a_size(conn):
    stock(conn, "BIG", "Banks", 1.0, cap=900)
    stock(conn, "NOSIZE", "Banks", 2.0)
    stock(conn, "C1", "Cement", -1.0, cap=50)
    t = mv.terrain(conn)
    assert (t["drawn"], t["left_out"]) == (2, 1)
    assert [s["sector"] for s in t["sectors"]] == ["Banks", "Cement"]
    assert t["sectors"][0]["companies"][0] == {"symbol": "BIG", "name": "BIG Limited", "market_cap": 900, "change_pct": 1.0, "in_kse100": False}
