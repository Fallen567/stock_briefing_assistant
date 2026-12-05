"""Phase 4a: our own daily closes, analytics, the insight engine, the banned-word rule, the endpoints."""

import re
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app import storage
from app.data.base import IndexSnapshot, index_return_pct
from app.data.psx_parsers import parse_company_page, parse_kse100_page, parse_screener_page
from app.db import connect, init_db
from app.jobs import Jobs
from app.market_hours import MarketCalendar
from app.services import analytics, insights
from app.services import portfolio as pf_svc
from app.settings import get_settings, load_insights_config, load_market_config

FX = Path(__file__).parent / "fixtures"
PKT = ZoneInfo("Asia/Karachi")
CFG = load_insights_config()
TODAY = date(2026, 12, 2)
SESSION = date(2026, 11, 27)  # a Friday


# ------------------------------------------------------------------ fixtures
@pytest.fixture(scope="module")
def screener_rows():
    return parse_screener_page((FX / "screener.html").read_bytes())


@pytest.fixture(scope="module")
def snapshot():
    return IndexSnapshot(parse_kse100_page((FX / "indices_KSE100.html").read_bytes()))


@pytest.fixture
def conn(screener_rows, snapshot):
    """A database filled from the saved PSX pages (real data, saved as test fixtures)."""
    c = connect(":memory:")
    init_db(c)
    storage.upsert_screener(c, screener_rows)
    storage.upsert_index_snapshot(c, snapshot)
    for sym in ("OGDC", "HBL"):
        storage.upsert_company_page(c, parse_company_page((FX / f"company_{sym}.html").read_bytes(), sym))
    return c


@pytest.fixture
def empty():
    c = connect(":memory:")
    init_db(c)
    return c


def put_quote(c, symbol, price, fetched="2026-11-27T11:00:00Z", **kw):
    """Insert a bare quote (and symbol) for storage-level tests."""
    c.execute("INSERT OR IGNORE INTO symbols(symbol, name, sector) VALUES (?,?,?)", (symbol, symbol, kw.pop("sector", "Test")))
    cols = {"price": price, "fetched_at": fetched, "source": "index", **kw}
    c.execute(f"INSERT OR REPLACE INTO quotes(symbol, {', '.join(cols)}) VALUES (?, {', '.join('?' * len(cols))})",
              (symbol, *cols.values()))


def stock(**kw):
    """A stock row as analytics.load_stocks returns it, with neutral defaults."""
    base = dict(symbol="X", name="X Ltd", sector="Test", in_kse100=0, shariah_compliant=0, price=100.0, change=0.0,
                change_pct=0.0, ldcp=100.0, volume=None, volume_fetched_at=None, circuit_low=None, circuit_high=None,
                index_points=None, index_weight_pct=None, ex_dividend=0, fetched_at="2026-11-27T11:00:00Z", source="index",
                as_of=None, pe=None, eps=None, market_cap=None, wk52_low=None, wk52_high=None, dividend_yield=None,
                avg_volume_30d=None, year_change_pct=None, free_float_pct=None)
    return base | kw


# ================================================================== 0. our own daily closes
def day_prices(c, n=60, price=10.0, day="2026-11-27", fetched=None):
    for i in range(n):
        put_quote(c, f"S{i:03d}", price + i, fetched=fetched or f"{day}T11:00:00Z",
                  volume=1000, volume_fetched_at=fetched or f"{day}T11:00:00Z")


def test_closes_are_saved_for_every_stock_and_rerunning_is_harmless(empty):
    day_prices(empty)
    first = storage.save_daily_closes(empty, SESSION, date(2026, 11, 26))
    assert (first["saved"], first["volumes"], first["skipped"]) == (60, 60, None)
    storage.save_daily_closes(empty, SESSION, date(2026, 11, 26))  # idempotent
    rows = empty.execute("SELECT * FROM price_history WHERE symbol='S005'").fetchall()
    assert len(rows) == 1 and rows[0]["close"] == 15.0 and rows[0]["volume"] == 1000 and rows[0]["source"] == "portal"


def test_stale_volume_is_not_saved_as_todays_volume(empty):
    day_prices(empty, n=60)
    empty.execute("UPDATE quotes SET volume_fetched_at='2026-11-20T11:00:00Z' WHERE symbol='S001'")  # a week old
    res = storage.save_daily_closes(empty, SESSION, date(2026, 11, 26))
    assert res["volumes"] == 59
    assert empty.execute("SELECT volume FROM price_history WHERE symbol='S001'").fetchone()[0] is None


def test_prices_not_read_today_are_not_saved_as_todays_close(empty):
    day_prices(empty, n=3, day="2026-11-24")  # fetched on Tuesday: an old quote of a stock we stopped refreshing
    res = storage.save_daily_closes(empty, SESSION, date(2026, 11, 26))
    assert res["saved"] == 0 and "no prices" in res["skipped"]


def test_holiday_missing_from_the_calendar_does_not_duplicate_a_day(empty):
    day_prices(empty, day="2026-11-26")
    storage.save_daily_closes(empty, date(2026, 11, 26), date(2026, 11, 25))
    for i in range(60):  # next day the pages show exactly the same prices: nothing traded
        empty.execute("UPDATE quotes SET fetched_at='2026-11-27T11:00:00Z' WHERE symbol=?", (f"S{i:03d}",))
    res = storage.save_daily_closes(empty, SESSION, date(2026, 11, 26))
    assert res["saved"] == 0 and "identical" in res["skipped"]
    assert empty.execute("SELECT COUNT(*) FROM price_history WHERE date='2026-11-27'").fetchone()[0] == 0


def test_a_real_history_row_is_never_overwritten(empty):
    empty.execute("INSERT INTO price_history(symbol, date, open, high, low, close, volume, source) "
                  "VALUES ('S000','2026-11-27',9,12,8,11.5,500,'history')")
    day_prices(empty)
    storage.save_daily_closes(empty, SESSION, date(2026, 11, 26))
    row = empty.execute("SELECT close, high, source FROM price_history WHERE symbol='S000'").fetchone()
    assert (row["close"], row["high"], row["source"]) == (11.5, 12, "history")


def add_two_stock_index(c, points_a=60.0, points_b=-20.0):
    """Hand-built index. See test_index_level_estimated for the arithmetic."""
    put_quote(c, "A", 110, change_pct=10.0, index_points=points_a, index_weight_pct=63.4615)
    put_quote(c, "B", 95, change_pct=-5.0, index_points=points_b, index_weight_pct=36.5385)


def test_index_level_derived_from_yesterdays_level(empty):
    """Yesterday's saved close 1000.00 + today's points (+60 -20 = +40) = 1040.00."""
    empty.execute("INSERT INTO price_history(symbol, date, close, source) VALUES ('KSE100','2026-11-26',1000,'derived')")
    add_two_stock_index(empty)
    res = storage.save_daily_closes(empty, SESSION, date(2026, 11, 26))
    row = empty.execute("SELECT close, source FROM price_history WHERE symbol='KSE100' AND date='2026-11-27'").fetchone()
    assert res["index"] == "derived" and (row["close"], row["source"]) == (1040.0, "derived")


def test_index_level_estimated_when_yesterday_is_missing(empty):
    """No saved level for yesterday (a gap), so work it out from the stocks.
    Yesterday: A is 60% of the index (cap 600), B 40% (cap 400), index level 1000.
    Today: A +10% -> cap 660, B -5% -> cap 380; total 1040, so the index is +4.00% = +40 points.
    The page shows today's weights: A 660/1040 = 63.4615%, B 380/1040 = 36.5385%.
    Undo them: A 63.4615/1.10 = 57.6923, B 36.5385/0.95 = 38.4616; weighted move =
    (57.6923*10 - 38.4616*5) / 96.1539 = +4.00%.  Level = 40 points / 0.04 = 1000 yesterday, 1040 today."""
    add_two_stock_index(empty)
    assert index_return_pct([(63.4615, 10.0), (36.5385, -5.0)]) == pytest.approx(4.0, abs=0.001)
    res = storage.save_daily_closes(empty, SESSION, date(2026, 11, 26))
    row = empty.execute("SELECT close, source FROM price_history WHERE symbol='KSE100'").fetchone()
    assert res["index"] == "estimated" and row["close"] == pytest.approx(1040.0, abs=0.5) and row["source"] == "estimated"


def test_index_level_skipped_when_the_move_is_too_small_to_trust(empty):
    put_quote(empty, "A", 100, change_pct=0.05, index_points=1.0, index_weight_pct=60.0)
    put_quote(empty, "B", 100, change_pct=0.05, index_points=1.0, index_weight_pct=40.0)
    res = storage.save_daily_closes(empty, SESSION, date(2026, 11, 26))
    assert res["index"] is None
    assert empty.execute("SELECT COUNT(*) FROM price_history WHERE symbol='KSE100'").fetchone()[0] == 0


def test_weights_rebuild_the_real_index_move(snapshot):
    """Checked against the index's own saved closes: 19 Nov 2026 close 176,772.19, 20 Nov close 177,382.57,
    so the move was 177382.57 / 176772.19 - 1 = +0.34528%. The saved KSE-100 page is from 20 Nov."""
    rebuilt = index_return_pct([(c.index_weight_pct, c.change_pct) for c in snapshot.constituents])
    assert rebuilt == pytest.approx(100 * (177382.57 / 176772.19 - 1), abs=0.002)
    assert snapshot.points_change == pytest.approx(177382.57 - 176772.19, abs=0.1)


def test_index_columns_and_30_day_volume_are_stored(conn):
    q = conn.execute("SELECT index_points, index_weight_pct, volume_fetched_at FROM quotes WHERE symbol='ENGROH'").fetchone()
    assert q["index_points"] is not None and q["index_weight_pct"] > 0 and q["volume_fetched_at"]
    assert conn.execute("SELECT avg_volume_30d FROM fundamentals WHERE symbol='OGDC'").fetchone()[0] > 0
    assert conn.execute("SELECT COUNT(*) FROM quotes WHERE index_points IS NOT NULL").fetchone()[0] == 100


def test_old_database_gains_the_new_columns(tmp_path):
    c = connect(tmp_path / "old.db")
    c.execute("CREATE TABLE price_history (symbol TEXT, date TEXT, close REAL NOT NULL, PRIMARY KEY (symbol, date))")
    c.execute("INSERT INTO price_history VALUES ('KSE100','2026-01-01',100)")
    init_db(c)
    assert c.execute("SELECT source FROM price_history").fetchone()[0] == "history"
    assert "index_points" in {r[1] for r in c.execute("PRAGMA table_info(quotes)")}


# ------------------------------------------------------------------ calendar helpers
def test_calendar_session_helpers():
    cal = MarketCalendar(load_market_config())
    assert cal.previous_trading_day(date(2026, 11, 30)) == date(2026, 11, 27)  # Monday -> Friday
    assert cal.latest_session_date(datetime(2026, 11, 29, 12, 0, tzinfo=PKT)) == date(2026, 11, 27)  # Sunday shows Friday
    assert cal.latest_session_date(datetime(2026, 11, 30, 8, 0, tzinfo=PKT)) == date(2026, 11, 27)  # Monday before the open
    assert cal.latest_session_date(datetime(2026, 11, 30, 10, 0, tzinfo=PKT)) == date(2026, 11, 30)
    assert cal.has_closed(date(2026, 11, 27), datetime(2026, 11, 27, 17, 0, tzinfo=PKT))
    assert not cal.has_closed(date(2026, 11, 27), datetime(2026, 11, 27, 16, 0, tzinfo=PKT))
    assert not cal.has_closed(date(2026, 11, 28), datetime(2026, 11, 28, 20, 0, tzinfo=PKT))  # Saturday


# ================================================================== 1. analytics: worked examples
def test_worked_example_move_attribution():
    """Stock +2.0%, KSE-100 +1.0%, the sector's other companies +1.5% on average.
    market part   = 1.0 (beta assumed) x 1.0%        = 1.0%
    sector part   = 1.5% (sector) - 1.0% (market)    = 0.5%
    specific part = 2.0% - 1.0% - 0.5%               = 0.5%      (1.0 + 0.5 + 0.5 = 2.0)"""
    a = analytics.attribution(2.0, 1.0, 1.5, beta=1.0)
    assert (a["market_pct"], a["sector_pct"], a["specific_pct"]) == pytest.approx((1.0, 0.5, 0.5))
    assert a["market_pct"] + a["sector_pct"] + a["specific_pct"] == pytest.approx(a["stock_pct"])
    assert a["beta_assumed"] is True


def test_attribution_without_a_sector_estimate_and_with_a_beta():
    """No sector estimate: specific = 2.0 - 1.0 = 1.0 and the sector part stays empty.
    With beta 1.5 the market part would be 1.5 x 1.0 = 1.5."""
    a = analytics.attribution(2.0, 1.0, None)
    assert a["sector_pct"] is None and a["specific_pct"] == pytest.approx(1.0)
    assert analytics.attribution(2.0, 1.0, None, beta=1.5)["market_pct"] == pytest.approx(1.5)
    assert analytics.attribution(None, 1.0, 1.0) is None and analytics.attribution(1.0, None, 1.0) is None


def test_worked_example_sector_peer_statistics():
    """Target T plus four peers in 'Test'. Peer P/Es: 4, 6, 8, 10 -> median (6+8)/2 = 7.0.
    Peer moves weighted by market value: (100x+1%, 300x+3%, 100x-1%, 100x 0%) =
    (100 + 900 - 100 + 0) / 600 = +1.5%.  The target itself is left out. Dividend payers: 2, 4, 6, 8 -> median 5.0."""
    stocks = {"T": stock(symbol="T", pe=50, change_pct=9.0, market_cap=10_000)}
    for sym, pe, chg, cap, dy in (("A", 4, 1.0, 100, 2), ("B", 6, 3.0, 300, 4), ("C", 8, -1.0, 100, 6), ("D", 10, 0.0, 100, 8)):
        stocks[sym] = stock(symbol=sym, pe=pe, change_pct=chg, market_cap=cap, dividend_yield=dy)
    p = analytics.peer_stats(stocks, "T", min_peers=4)
    assert (p["pe_median"], p["yield_median"], p["peers"]) == (7.0, 5.0, 4)
    assert p["avg_change_pct"] == pytest.approx(1.5)
    assert analytics.peer_stats(stocks, "T", min_peers=5)["pe_median"] is None  # too few peers: no comparison


def test_worked_example_effective_number_of_holdings(empty):
    """Values 50 000 / 25 000 / 25 000 -> weights 0.50, 0.25, 0.25.
    sum of squares = 0.25 + 0.0625 + 0.0625 = 0.375 -> effective holdings = 1 / 0.375 = 2.667 (not 3)."""
    for sym, price in (("AAA", 500.0), ("BBB", 250.0), ("CCC", 250.0)):
        put_quote(empty, sym, price, change=0.0, change_pct=0.0, sector=sym)
        pf_svc.add_lot(empty, sym, 100, 100, date(2025, 1, 1))
    state = analytics.portfolio_state(empty, None)
    assert state["effective_holdings"] == pytest.approx(1 / 0.375)
    assert [round(p["weight_pct"]) for p in state["positions"]] == [50, 25, 25]
    assert state["largest_stock"]["symbol"] == "AAA"


def test_portfolio_gap_to_the_market(empty):
    """Holding bought at 100, now 102 after +2 today: day change 100 x 2 = Rs 200 on yesterday's 10 000 = +2.00%.
    The index rose 0.50%, so the portfolio did better by 1.50 percentage points."""
    put_quote(empty, "AAA", 102.0, change=2.0, change_pct=2.0)
    pf_svc.add_lot(empty, "AAA", 100, 100, date(2025, 1, 1))
    state = analytics.portfolio_state(empty, 0.5)
    assert state["totals"]["day_change"] == 200 and state["totals"]["day_change_pct"] == pytest.approx(2.0, abs=0.01)
    assert state["vs_market_gap_pts"] == pytest.approx(1.5, abs=0.01)


def test_market_state_from_the_saved_page(conn):
    stocks = analytics.load_stocks(conn)
    m = analytics.market_state(stocks, CFG)
    assert m["count"] == 100 and m["advancers"] + m["decliners"] + m["unchanged"] == 100
    assert m["points_change"] == pytest.approx(610.4, abs=0.1) and m["direction"] == "up"
    assert m["change_pct"] == pytest.approx(0.3453, abs=0.003)
    assert m["breadth"] == "mixed" and not m["narrow"]  # 52 of 100 rose
    assert len(m["drivers"]) == 3 and all(d["points"] > 0 for d in m["drivers"])
    assert [d["points"] for d in m["drivers"]] == sorted((d["points"] for d in m["drivers"]), reverse=True)


# ================================================================== 2. rules
def run_rules(c, symbol, session=SESSION, today=TODAY, weight=0.1, market=None):
    stocks = analytics.load_stocks(c)
    market = market or analytics.market_state(stocks, CFG)
    hist = analytics.history_status(c, [symbol], today, CFG)
    return insights.stock_insights(c, CFG, stocks, symbol, market=market, session=session, today=today, weight=weight, hist=hist)


def by_category(ins):
    return {i.category: i for i in ins}


def test_price_limit_rule_fires_only_for_todays_limits(empty):
    """LDCP 100 -> band 92.50 to 107.50. Price 107.50 is at the upper limit. A band left over from another day
    (midpoint 150, not 100) must not fire."""
    put_quote(empty, "UP", 107.5, ldcp=100.0, circuit_low=92.5, circuit_high=107.5, change=7.5, change_pct=7.5)
    put_quote(empty, "OLD", 107.5, ldcp=100.0, circuit_low=140.0, circuit_high=160.0, change=7.5, change_pct=7.5)
    hit = by_category(run_rules(empty, "UP"))["price_limit_hit"]
    assert (hit.severity, hit.template_key, hit.facts["limit"]) == ("attention", "limit_upper", 107.5)
    assert "upper price limit of Rs 107.50" in hit.text
    assert "price_limit_hit" not in by_category(run_rules(empty, "OLD"))


def test_volume_spike_rule_uses_psx_30_day_average(empty):
    """Volume 4 000 000 vs PSX 30-day average 1 000 000 = 4.0 times; threshold is 2.0 times.
    Volume read before the session (a week old) is ignored."""
    put_quote(empty, "V", 100, volume=4_000_000, volume_fetched_at="2026-11-27T11:00:00Z")
    put_quote(empty, "OLD", 100, volume=4_000_000, volume_fetched_at="2026-11-20T11:00:00Z")
    for sym in ("V", "OLD"):
        empty.execute("INSERT INTO fundamentals(symbol, avg_volume_30d, fetched_at) VALUES (?, 1000000, 'x')", (sym,))
    spike = by_category(run_rules(empty, "V"))["volume_spike"]
    assert spike.facts["ratio"] == pytest.approx(4.0) and "4.0 times" in spike.text and spike.severity == "info"
    assert "volume_spike" not in by_category(run_rules(empty, "OLD"))


def test_52_week_rule(empty):
    put_quote(empty, "H", 99.0, ldcp=99.0)
    empty.execute("INSERT INTO fundamentals(symbol, wk52_high, wk52_low, fetched_at) VALUES ('H', 100, 50, 'x')")
    near = by_category(run_rules(empty, "H"))["near_52w_extreme"]  # 1.0% below 100, limit is 2.0%
    assert near.template_key == "week52_high_near" and near.facts["gap"] == pytest.approx(1.0)
    empty.execute("UPDATE quotes SET price=100.5 WHERE symbol='H'")
    assert by_category(run_rules(empty, "H"))["near_52w_extreme"].template_key == "week52_high_new"
    empty.execute("UPDATE quotes SET price=70 WHERE symbol='H'")
    assert "near_52w_extreme" not in by_category(run_rules(empty, "H"))


def test_valuation_rule_wording_and_loss_makers(empty):
    """Peers' P/E 4, 6, 8, 10: median 7.0. P/E 14 = 2.0 times (>= 1.5) high; 4.2 = 0.6 times (<= 0.67) low."""
    for i, pe in enumerate((4, 6, 8, 10)):
        put_quote(empty, f"P{i}", 100)
        empty.execute("INSERT INTO fundamentals(symbol, pe, fetched_at) VALUES (?,?, 'x')", (f"P{i}", pe))
    for sym, pe, expect in (("HI", 14.0, "valuation_high"), ("LO", 4.2, "valuation_low"), ("MID", 7.0, "valuation_inline")):
        put_quote(empty, sym, 100)
        empty.execute("INSERT INTO fundamentals(symbol, pe, fetched_at) VALUES (?,?, 'x')", (sym, pe))
        assert by_category(run_rules(empty, sym))["valuation_context"].template_key == expect
    hi = by_category(run_rules(empty, "HI"))["valuation_context"]
    assert "priced high relative to similar companies" in hi.text and hi.severity == "context"
    put_quote(empty, "LOSS", 100)
    empty.execute("INSERT INTO fundamentals(symbol, eps, fetched_at) VALUES ('LOSS', -3.5, 'x')")
    assert by_category(run_rules(empty, "LOSS"))["valuation_context"].template_key == "valuation_loss"
    assert "Rs 3.50 per share" in by_category(run_rules(empty, "LOSS"))["valuation_context"].text


def test_recent_notice_uses_publication_date_not_a_guessed_event_date(empty):
    put_quote(empty, "N", 100)
    empty.execute("INSERT INTO announcements(symbol, date, title, kind) VALUES ('N','2026-11-30','Board Meeting Other Than Financial Result','board_meeting')")
    empty.execute("INSERT INTO announcements(symbol, date, title, kind) VALUES ('N','2026-11-30','Credit of Interim Cash Dividend','other')")
    empty.execute("INSERT INTO announcements(symbol, date, title, kind) VALUES ('N','2026-10-01','Financial Results for the Quarter','results')")  # too old
    got = [i for i in run_rules(empty, "N") if i.category == "recent_notice"]
    assert {i.template_key for i in got} == {"notice_board_meeting", "notice_dividend"}
    assert all("30 Nov" in i.text and i.severity == "info" for i in got)


def test_attribution_insight_states_the_assumption(conn):
    got = by_category(run_rules(conn, "HBL"))["move_attribution"]
    assert got.template_key == "attribution_sector"
    assert "one-for-one" in got.how_we_know and "beta = 1" in got.how_we_know and "not yet enough" in got.how_we_know
    f = got.facts
    assert f["market_pct"] + f["sector_pct"] + f["specific_pct"] == pytest.approx(f["stock_pct"])


def test_history_checks_say_so_honestly(conn):
    """The index has old saved rows (272 up to 20 Nov): too stale to count. A stock with nothing saved says so."""
    h = analytics.history_status(conn, ["KSE100", "HBL"], TODAY, CFG)
    assert h["KSE100"]["reason"] == "none" and h["HBL"]["reason"] == "none"
    conn.executemany("INSERT INTO price_history(symbol, date, close) VALUES ('KSE100',?,100)",
                     [((date(2026, 1, 1) + timedelta(days=i)).isoformat(),) for i in range(70)])
    stale = analytics.history_status(conn, ["KSE100"], TODAY, CFG)["KSE100"]
    assert stale["days"] == 70 and stale["reason"] == "stale" and not stale["usable"]
    note = by_category(run_rules(conn, "HBL"))["insufficient_history"]
    assert note.severity == "context" and note.score == 0 and "switched off" in note.text and "No prices have been saved" in note.text


# ================================================================== 3. ranking
def make_item(cfg, symbol, rule, severity, magnitude, weight):
    return insights._make(cfg, rule, "holding", symbol, severity, magnitude, weight, "limit_upper",
                          {"symbol": symbol, "limit": 10.0, "when": "today"}, "x")


def test_ranking_one_line_per_stock_top_three_biggest_holdings_first():
    per_stock = {
        "AAA": [make_item(CFG, "AAA", "price_limit_hit", "attention", 3, 0.10),   # 3 x 3.0 x 0.6 = 5.4
                make_item(CFG, "AAA", "volume_spike", "attention", 2, 0.10)],      # 3 x 2.0 x 0.6 = 3.6 (merged under it)
        "BBB": [make_item(CFG, "BBB", "price_limit_hit", "attention", 3, 0.50)],   # 3 x 3.0 x 1.0 = 9.0
        "CCC": [make_item(CFG, "CCC", "price_limit_hit", "attention", 3, 0.05)],   # 3 x 3.0 x 0.55 = 4.95
        "DDD": [make_item(CFG, "DDD", "price_limit_hit", "attention", 3, 0.01)],   # 3 x 3.0 x 0.51 = 4.59 (4th, dropped)
        "EEE": [make_item(CFG, "EEE", "near_52w_extreme", "info", 1, 0.9)],        # info never reaches the list
    }
    items = insights.rank_attention(CFG, per_stock)
    assert [i["subject"] for i in items] == ["BBB", "AAA", "CCC"]
    assert items[0]["score"] == pytest.approx(9.0) and items[1]["score"] == pytest.approx(5.4)
    assert [a["category"] for a in items[1]["also"]] == ["volume_spike"]


def test_nothing_unusual_message(conn):
    pf_svc.create_sample(conn, TODAY)
    report = insights.build_report(conn, CFG, today=TODAY, session=SESSION)
    if not report["needs_attention"]["items"]:
        assert report["needs_attention"]["message"] == f"Nothing unusual {insights._when(SESSION, TODAY)}."
    assert "unusual_move" in report["needs_attention"]["coverage"]["checks_waiting_for_history"]


def test_sensitivity_is_validated_and_reported(conn):
    assert insights.build_report(conn, CFG, today=TODAY, session=SESSION, sensitivity="high")["sensitivity"]["z_threshold"] == 1.5
    assert insights.build_report(conn, CFG, today=TODAY, session=SESSION, sensitivity="low")["sensitivity"]["z_threshold"] == 2.5
    with pytest.raises(ValueError):
        insights.build_report(conn, CFG, today=TODAY, session=SESSION, sensitivity="extreme")


# ================================================================== 4. language rules
BANNED = [w.lower() for w in CFG["banned_words"]]


def banned_in(text: str) -> list[str]:
    """Whole-word, case-insensitive: 'holdings' does not trip 'hold'."""
    return [w for w in BANNED if re.search(rf"(?<![A-Za-z]){re.escape(w)}(?![A-Za-z])", text, re.IGNORECASE)]


def test_the_banned_word_check_matches_whole_words_only():
    assert banned_in("Your holdings are up") == []
    assert banned_in("Do not Hold or SELL; it is time to act now") == ["sell", "hold", "time to", "act now"]
    assert banned_in("household") == [] and banned_in("this is cheap!") == ["cheap"]


def test_signs_units_and_numbers_are_added_by_the_formatter_not_the_templates():
    assert insights.render("market_up", {"when": "today", "change_pct": 1.8, "points": 2750.0}) == (
        "The KSE-100 rose today, up 1.80% (+2,750.0 points).")
    assert insights.render("portfolio_day_down", {"when": "today", "day_abs": 3200.0, "day_change_pct": -0.4}) == (
        "Your portfolio is down Rs 3,200 (−0.40%) today.")
    assert insights.FORMATS["rs"](-3.5) == "−Rs 3.50" and insights.FORMATS["pct"](0.001) == "0.00%"
    # templates hold no digits except the fixed index/period names ("KSE-100", "52-week", "30-day", "1 divided")
    for key, template in insights.TEMPLATES.items():
        assert not re.search(r"(?<![-\w])\d+(?![-\w])", re.sub(r"\{[^}]*\}", "", template)), key


def test_no_template_or_explanation_contains_a_banned_word():
    for text in insights.all_template_text():
        assert banned_in(text) == [], text


def all_texts(node):
    """Every sentence in a report: any string stored under a 'text' or 'how_we_know' key, at any depth."""
    if isinstance(node, dict):
        for k, v in node.items():
            if k in ("text", "how_we_know", "explain", "note", "message") and isinstance(v, str):
                yield v
            else:
                yield from all_texts(v)
    elif isinstance(node, list):
        for v in node:
            yield from all_texts(v)


def test_generated_output_from_real_saved_pages_has_no_banned_word(conn):
    """Includes PSX notices like 'Purchase (Buy-back) of shares': their titles are data, never narrated."""
    conn.execute("INSERT INTO announcements(symbol, date, title, kind) VALUES ('OGDC','2026-11-30','Purchase (Buy-back) of the shares','other')")
    pf_svc.create_sample(conn, TODAY)
    report = insights.build_report(conn, CFG, today=TODAY, session=SESSION)
    texts = list(all_texts(report))
    assert len(texts) > 30
    for symbol in ("OGDC", "HBL", "LUCK", "ENGROH", "SYS"):
        texts += list(all_texts(insights.stock_view(conn, CFG, symbol, today=TODAY, session=SESSION)))
    for text in texts:
        assert banned_in(text) == [], text


# ================================================================== 5. endpoints
@pytest.fixture
def client(tmp_path, monkeypatch, screener_rows, snapshot):
    db = tmp_path / "api.db"
    c = connect(db)
    init_db(c)
    storage.upsert_screener(c, screener_rows)
    storage.upsert_index_snapshot(c, snapshot)
    for sym in ("OGDC", "HBL"):
        storage.upsert_company_page(c, parse_company_page((FX / f"company_{sym}.html").read_bytes(), sym))
    c.close()
    monkeypatch.setenv("RUN_SCHEDULER", "false")
    monkeypatch.setenv("DATABASE_PATH", str(db))
    get_settings.cache_clear()
    from app.main import create_app

    with TestClient(create_app()) as tc:
        yield tc
    get_settings.cache_clear()


def test_market_endpoint(client):
    body = client.get("/api/market").json()
    assert body["state"]["count"] == 100 and body["state"]["points_change"] == pytest.approx(610.4, abs=0.1)
    texts = [i["text"] for i in body["insights"]]
    assert texts[0].startswith("The KSE-100 rose") and any("biggest contributors" in t for t in texts)
    assert body["insights"][-1]["category"] == "insufficient_history"


def test_overview_and_insights_endpoints(client):
    empty = client.get("/api/overview").json()
    assert empty["has_holdings"] is False and empty["kpis"]["value"] is None
    assert re.fullmatch(r"Nothing unusual (today|on \d{1,2} [A-Z][a-z]{2})\.", empty["needs_attention"]["message"])
    assert client.post("/api/sample-portfolio").status_code == 201
    ov = client.get("/api/overview?sensitivity=high").json()
    assert ov["has_holdings"] and ov["kpis"]["value"] > 0 and ov["kpis"]["has_sample"] is True
    assert ov["kpis"]["index_change_pct"] == pytest.approx(0.3453, abs=0.003)
    assert ov["sensitivity"] == {**ov["sensitivity"], "level": "high", "z_threshold": 1.5}
    assert len(ov["needs_attention"]["items"]) <= 3 and ov["upcoming"]["kind"] == "recent_notices"
    full = client.get("/api/insights").json()
    assert set(full["holdings"]) == {"OGDC", "HBL", "LUCK", "ENGROH", "SYS", "MEBL", "HUBC", "FFC"}
    assert full["market"]["insights"] and full["portfolio"]["insights"]
    assert client.get("/api/insights?sensitivity=extreme").status_code == 422


def test_stock_endpoint(client):
    body = client.get("/api/stock/ogdc").json()
    assert body["symbol"] == "OGDC" and body["sector"] == "Oil & Gas Exploration Companies" and body["shariah_compliant"]
    keys = {f["key"]: f for f in body["fundamentals"]}
    assert keys["pe"]["value"] == pytest.approx(5.12, abs=0.01) and "earnings" in keys["pe"]["explain"]
    assert keys["wk52_high"]["value"] == 352.0 and keys["eps"]["value"] == 56.35
    assert body["attribution"]["beta_assumed"] and "one-for-one" in body["attribution"]["how_we_know"]
    assert body["history"]["reason"] in ("none", "few", "stale") and body["position"] is None
    assert len(body["announcements"]) > 0
    assert client.get("/api/stock/NOPE").status_code == 404
    assert client.get("/api/stock/bad%20symbol").status_code == 404


# ================================================================== 6. after_close wiring
class FixedCalendar(MarketCalendar):
    """The real calendar, with the clock stopped at 18:00 on the latest trading day (after the close)."""

    def __init__(self):
        super().__init__(load_market_config())
        self.day = None  # until set, the real clock is used to find the latest trading day
        self.day = self.latest_session_date()

    def now(self):
        if self.day is None:
            return super().now()
        return datetime.combine(self.day, time(18, 0), tzinfo=PKT)


class FakePortal:
    def __init__(self, snapshot, rows, fail=False):
        self.snapshot, self.rows, self.fail = snapshot, rows, fail

    def kse100(self):
        if self.fail:
            from app.data.psx_portal import PortalError
            raise PortalError("HTTP 403")
        return self.snapshot

    def screener(self):
        return self.rows

    def company(self, symbol):
        return parse_company_page((FX / "company_OGDC.html").read_bytes(), symbol)


def run_after_close(tmp_path, snapshot, rows, calendar=None, fail=False):
    db = tmp_path / "ac.db"
    c = connect(db)
    init_db(c)
    pf_svc.add_lot(c, "OGDC", 10, 100, date(2025, 1, 1))
    c.close()
    jobs = Jobs(db, FakePortal(snapshot, rows, fail), None, calendar or FixedCalendar())
    ok = jobs.after_close()
    c = connect(db)
    return ok, c, storage.last_job_runs(c)["after_close"]["message"]


def test_after_close_saves_closes_index_level_and_analytics(tmp_path, snapshot, screener_rows):
    ok, c, message = run_after_close(tmp_path, snapshot, screener_rows)
    assert ok is True and "closes saved for" in message and "analytics:" in message and "Phase 4" not in message
    day = FixedCalendar().day.isoformat()
    assert c.execute("SELECT COUNT(*) FROM price_history WHERE date=? AND symbol!='KSE100'", (day,)).fetchone()[0] > 700
    index = c.execute("SELECT source FROM price_history WHERE symbol='KSE100' AND date=?", (day,)).fetchone()
    assert index and index[0] == "estimated"  # no level for the previous day on file
    snap = c.execute("SELECT * FROM analytics_snapshot WHERE symbol='OGDC'").fetchone()
    assert snap and snap["beta"] == 1.0 and snap["market_part"] is not None and snap["sigma"] is None
    assert snap["ret"] == pytest.approx(snap["market_part"] + (snap["sector_part"] or 0) + snap["specific_part"])


def test_after_close_never_saves_a_close_from_data_that_failed_to_refresh(tmp_path, snapshot, screener_rows):
    ok, c, message = run_after_close(tmp_path, snapshot, screener_rows, fail=True)
    assert ok is False and "closes not saved" in message
    assert c.execute("SELECT COUNT(*) FROM price_history").fetchone()[0] == 0


def test_after_close_does_nothing_on_a_non_trading_day(tmp_path, snapshot, screener_rows):
    class Saturday(FixedCalendar):
        def now(self):
            if self.day is None:
                return MarketCalendar.now(self)
            d = self.day + timedelta(days=(5 - self.day.weekday()) % 7 or 7)  # the following Saturday
            return datetime.combine(d, time(18, 0), tzinfo=PKT)

    ok, c, message = run_after_close(tmp_path, snapshot, screener_rows, calendar=Saturday())
    assert "closes not saved" in message
    assert c.execute("SELECT COUNT(*) FROM price_history").fetchone()[0] == 0


class ClockCalendar(FixedCalendar):
    """The latest finished session, seen `hours` after 18:00 that day."""

    def __init__(self, hours):
        super().__init__()
        self.hours = hours

    def now(self):
        base = super().now()
        return base if self.day is None else base + timedelta(hours=getattr(self, "hours", 0))


def test_startup_saves_the_last_close_if_the_app_was_off(tmp_path, snapshot, screener_rows):
    db = tmp_path / "cu.db"
    cal = ClockCalendar(9)  # 03:00 the next morning: the portal still shows that session's closing prices
    jobs = Jobs(db, FakePortal(snapshot, screener_rows), None, cal)
    jobs.startup()
    c = connect(db)
    days = c.execute("SELECT date, COUNT(*) FROM price_history WHERE symbol!='KSE100' GROUP BY date").fetchall()
    assert [d[0] for d in days] == [cal.day.isoformat()] and days[0][1] > 700
    assert jobs.catch_up_closes() is None  # already saved


def test_startup_does_not_save_mid_session_or_after_a_failed_read(tmp_path, snapshot, screener_rows):
    for name, cal, fail in (("mid", ClockCalendar(-7), False), ("bad", ClockCalendar(9), True)):  # 11:00 / failed page
        db = tmp_path / f"{name}.db"
        Jobs(db, FakePortal(snapshot, screener_rows, fail), None, cal).startup()
        assert connect(db).execute("SELECT COUNT(*) FROM price_history").fetchone()[0] == 0
