"""Phase 8: correlation + risk/return from SAVED closes, notices calendar, candlestick data, sensitivity wiring.

The closes below are SYNTHETIC and exist only inside these tests (CLAUDE.md: mocks are test fixtures only).
"""

from __future__ import annotations

import math
import random
import re
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app.db import connect, init_db
from app.market_hours import MarketCalendar
from app.services import briefing as bf
from app.services import history as hist
from app.services import intents, relations
from app.settings import load_insights_config, load_market_config

CFG = load_insights_config()
NEED = CFG["relations"]["min_paired_returns"]
TODAY = date(2026, 12, 2)
CAL = MarketCalendar(load_market_config())
FRI_EVENING = datetime(2026, 11, 27, 18, 0, tzinfo=ZoneInfo("Asia/Karachi"))


def weekdays(n: int, end: date = TODAY) -> list[date]:
    out, d = [], end
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d -= timedelta(days=1)
    return list(reversed(out))


@pytest.fixture
def conn():
    c = connect(":memory:")
    init_db(c)
    return c


def add_holding(c, symbol, name=None):
    c.execute("INSERT OR IGNORE INTO symbols(symbol, name, sector) VALUES (?,?,?)", (symbol, name or f"{symbol} Limited", "Test"))
    c.execute("INSERT INTO holdings(symbol, shares, buy_price, buy_date, created_at) VALUES (?,?,?,?,?)",
              (symbol, 10, 100.0, "2026-01-05", "2026-01-05T00:00:00Z"))


def save_closes(c, symbol, days: list[date], changes: list[float], start=100.0, source="portal"):
    price = start
    rows = [(symbol, days[0].isoformat(), price, source)]
    for d, ch in zip(days[1:], changes):
        price *= 1 + ch
        rows.append((symbol, d.isoformat(), round(price, 4), source))
    c.executemany("INSERT OR REPLACE INTO price_history(symbol, date, close, source) VALUES (?,?,?,?)", rows)
    c.commit()


def factor_world(c, n_days: int, symbols=("AAA", "BBB", "CCC", "DDD")):
    """AAA and BBB follow one shared market factor, CCC is its mirror image, DDD is independent noise."""
    rng = random.Random(42)
    days = weekdays(n_days)
    factor = [rng.gauss(0, 0.01) for _ in days[1:]]
    series = {
        "AAA": [f + rng.gauss(0, 0.001) for f in factor],
        "BBB": [f * 0.9 + rng.gauss(0, 0.002) for f in factor],
        "CCC": [-f + rng.gauss(0, 0.002) for f in factor],
        "DDD": [rng.gauss(0, 0.012) for _ in factor],
    }
    for s in symbols:
        add_holding(c, s)
        save_closes(c, s, days, series[s])
    c.commit()
    return days


# ------------------------------------------------------------------ the maths
def test_pearson_known_values():
    assert relations.pearson([1, 2, 3, 4], [2, 4, 6, 8]) == pytest.approx(1.0)
    assert relations.pearson([1, 2, 3, 4], [8, 6, 4, 2]) == pytest.approx(-1.0)
    assert relations.pearson([1, 2, 3, 4], [5, 5, 5, 5]) is None  # a flat series has no correlation
    assert relations.pearson([1, 2], [1, 2]) is None  # too few points


def test_threshold_lives_in_config_and_matches_plan():
    assert NEED == 60 == CFG["anomaly"]["min_history_days"]
    assert CFG["relations"]["window_returns"] >= NEED


# ------------------------------------------------------------------ the collecting state carries NO numbers
def test_below_the_minimum_nothing_is_calculated(conn):
    factor_world(conn, NEED - 5)  # NEED-6 daily changes: one short of the minimum
    out = relations.build_relations(conn, CFG, CAL, TODAY)
    h, s = out["heatmap"], out["scatter"]
    assert h["state"] == "collecting" and h["best_n"] == NEED - 6
    assert h["summary"] is None and h["strongest"] is None
    for row in h["matrix"]:
        for cell in row:
            if not cell["self"]:
                assert cell["r"] is None and cell["ready"] is False and cell["n"] == NEED - 6
    assert s["state"] == "collecting" and s["points"] == [] and s["summary"] is None and s["benchmark"] is None
    assert all(set(p) <= {"symbol", "name", "n", "ready"} for p in s["pending"])  # no volatility, no return


def test_exactly_the_minimum_is_drawn(conn):
    factor_world(conn, NEED + 1)  # NEED daily changes
    out = relations.build_relations(conn, CFG, CAL, TODAY)
    assert out["heatmap"]["state"] == "ok" and out["scatter"]["state"] == "ok"
    assert out["heatmap"]["best_n"] == NEED


def test_a_full_world_gives_sensible_correlations(conn):
    factor_world(conn, 120)
    out = relations.build_relations(conn, CFG, CAL, TODAY)
    h = out["heatmap"]
    cells = {(c["a"], c["b"]): c for row in h["matrix"] for c in row}
    assert cells[("AAA", "AAA")]["r"] == 1.0
    assert cells[("AAA", "BBB")]["r"] > 0.9
    assert cells[("AAA", "CCC")]["r"] < -0.9
    assert abs(cells[("AAA", "DDD")]["r"]) < 0.35
    assert cells[("AAA", "BBB")]["r"] == cells[("BBB", "AAA")]["r"]  # symmetric
    assert cells[("AAA", "BBB")]["n"] == out["window"]  # only the most recent 90 daily changes are used
    assert h["strongest"]["words"] == "very strongly together" and h["pairs_ready"] == h["pairs_total"] == 6
    assert "correlation" in h["summary"] and "not the future" in h["summary"]


def test_scatter_volatility_and_period_change_are_computed_from_closes(conn):
    days = weekdays(80)
    add_holding(conn, "AAA")
    ups = [0.01, -0.01] * 40  # alternating +-1%
    save_closes(conn, "AAA", days, ups[: len(days) - 1])
    out = relations.build_relations(conn, CFG, CAL, TODAY)
    p = out["scatter"]["points"][0]
    assert p["symbol"] == "AAA" and p["n"] == len(days) - 1 and p["n"] <= out["window"] or p["n"] == out["window"]
    assert p["volatility_pct"] == pytest.approx(1.0, abs=0.05)
    closes = {r["date"]: r["close"] for r in conn.execute("SELECT date, close FROM price_history WHERE symbol='AAA'")}
    expected = 100 * (closes[p["to"]] / closes[p["from"]] - 1)
    assert p["return_pct"] == pytest.approx(expected, abs=0.01)
    assert "not annualised" in out["scatter"]["summary"]


def test_missed_days_do_not_become_multi_day_changes(conn):
    days = weekdays(100)
    gap = [d for i, d in enumerate(days) if not 40 <= i <= 50]  # eleven missing trading days
    add_holding(conn, "AAA")
    save_closes(conn, "AAA", gap, [0.001 * ((-1) ** i) for i in range(len(gap) - 1)])
    p = relations.build_relations(conn, CFG, CAL, TODAY)["scatter"]
    n_changes = len(gap) - 1 - 1  # the change that spans the hole is dropped
    assert (p["points"][0]["n"] if p["points"] else p["pending"][0]["n"]) == min(n_changes, CFG["relations"]["window_returns"])


def test_one_missed_day_is_not_counted_as_a_daily_change(conn):
    days = [d for i, d in enumerate(weekdays(70)) if i != 35]  # a single missing day: the 2-day move must be dropped
    add_holding(conn, "AAA")
    save_closes(conn, "AAA", days, [0.01 * ((-1) ** i) for i in range(len(days) - 1)])
    out = relations.build_relations(conn, CFG, CAL, TODAY)["scatter"]
    assert out["points"][0]["n"] == len(days) - 2


def test_pairs_need_the_same_two_dates_in_both(conn):
    """If A has a close on day 5 that B lacks, A's change into day 5 is not paired with B's change."""
    days = weekdays(90)
    rng = random.Random(1)
    ch = [rng.gauss(0, 0.01) for _ in days[1:]]
    add_holding(conn, "AAA"), add_holding(conn, "BBB")
    save_closes(conn, "AAA", days, ch)
    save_closes(conn, "BBB", [d for i, d in enumerate(days) if i % 2 == 0 or i > 80], [0.01] * 100)
    out = relations.build_relations(conn, CFG, CAL, TODAY)["heatmap"]
    cell = out["matrix"][0][1]
    assert cell["n"] < NEED and cell["r"] is None


def test_flat_prices_say_why_instead_of_a_number(conn):
    days = weekdays(80)
    for s in ("AAA", "BBB"):
        add_holding(conn, s)
    rng = random.Random(3)
    save_closes(conn, "AAA", days, [rng.gauss(0, 0.01) for _ in days[1:]])
    save_closes(conn, "BBB", days, [0.0] * (len(days) - 1))
    cell = relations.build_relations(conn, CFG, CAL, TODAY)["heatmap"]["matrix"][0][1]
    assert cell["r"] is None and cell["ready"] is False and "did not change" in cell["note"]


def test_one_holding_cannot_make_a_heatmap(conn):
    add_holding(conn, "AAA")
    save_closes(conn, "AAA", weekdays(90), [0.001] * 89)
    assert relations.build_relations(conn, CFG, CAL, TODAY)["heatmap"]["state"] == "need_two"


def test_no_holdings(conn):
    out = relations.build_relations(conn, CFG, CAL, TODAY)
    assert out["heatmap"]["state"] == "need_two" and out["scatter"]["state"] == "empty"


def test_benchmark_is_added_with_its_estimate_flag(conn):
    days = factor_world(conn, 90)
    rng = random.Random(7)
    save_closes(conn, "KSE100", days, [rng.gauss(0, 0.008) for _ in days[1:]], start=150000.0, source="derived")
    b = relations.build_relations(conn, CFG, CAL, TODAY)["scatter"]["benchmark"]
    assert b["symbol"] == "KSE100" and b["estimated"] is True and b["volatility_pct"] > 0


def test_deleted_holdings_are_ignored(conn):
    factor_world(conn, 90)
    conn.execute("UPDATE holdings SET deleted_at='2026-12-01T00:00:00Z' WHERE symbol='DDD'")
    assert relations.build_relations(conn, CFG, CAL, TODAY)["heatmap"]["labels"] == ["AAA", "BBB", "CCC"]


# ------------------------------------------------------------------ wording
def test_strength_words():
    assert relations.strength_word(0.85, CFG) == "very strongly together"
    assert relations.strength_word(0.65, CFG) == "strongly together"
    assert relations.strength_word(-0.4, CFG) == "moderately in opposite directions"
    assert relations.strength_word(0.1, CFG) == "only weakly together"


BANNED = [w.lower() for w in CFG["banned_words"]]


def banned_in(text: str) -> list[str]:
    return [w for w in BANNED if re.search(rf"(?<![A-Za-z]){re.escape(w)}(?![A-Za-z])", text.lower())]


def all_text(obj) -> list[str]:
    if isinstance(obj, str):
        return [obj]
    if isinstance(obj, dict):
        return [t for v in obj.values() for t in all_text(v)]
    if isinstance(obj, list):
        return [t for v in obj for t in all_text(v)]
    return []


def test_no_banned_words_in_any_phase8_text(conn):
    factor_world(conn, 120)
    conn.execute("INSERT INTO announcements(symbol, date, title, kind) VALUES ('AAA','2026-12-01','Board Meeting','board_meeting')")
    out = relations.build_relations(conn, CFG, CAL, TODAY)
    texts = all_text(out) + all_text(relations.notices_for_month(conn, CFG, "2026-12"))
    for word in ("very strongly together", "moderately in opposite directions", "only weakly together"):
        texts.append(word)
    collecting = connect(":memory:")
    init_db(collecting)
    factor_world(collecting, 20)
    texts += all_text(relations.build_relations(collecting, CFG, CAL, TODAY))
    for t in texts:
        assert banned_in(t) == [], t
    # no good/bad quadrant language either
    for t in texts:
        assert not re.search(r"\b(good|bad|best|worst|winner|loser|safe|risky)\b", t.lower()), t


# ------------------------------------------------------------------ notices calendar
def test_calendar_lists_publication_dates_for_held_companies_only(conn):
    for s in ("AAA", "BBB"):
        add_holding(conn, s)
    conn.execute("INSERT INTO symbols(symbol, name, sector) VALUES ('ZZZ','Not Held','Test')")
    rows = [("AAA", "2026-12-01", "Financial Results", "results"), ("AAA", "2026-11-30", "Board Meeting", "board_meeting"),
            ("BBB", "2026-12-15", "Dividend Announcement", "other"), ("ZZZ", "2026-12-02", "Anything", "other"),
            ("BBB", "2026-12-31", "Last day", "other"), ("BBB", "2027-01-01", "Next month", "other")]
    conn.executemany("INSERT INTO announcements(symbol, date, title, kind) VALUES (?,?,?,?)", rows)
    out = relations.notices_for_month(conn, CFG, "2026-12")
    assert [(i["symbol"], i["date"], i["label"]) for i in out["items"]] == [
        ("AAA", "2026-12-01", "results"), ("BBB", "2026-12-15", "dividend"), ("BBB", "2026-12-31", "other")]
    assert "published" in out["note"] and out["first"] == "2026-12-01" and out["last"] == "2026-12-31"
    assert out["held_count"] == 2 and out["saved_total"] == 5


def test_month_bounds_handle_december_and_february():
    assert relations.month_bounds("2026-12") == (date(2026, 12, 1), date(2026, 12, 31))
    assert relations.month_bounds("2028-02")[1] == date(2028, 2, 29)


# ------------------------------------------------------------------ candlesticks: real OHLC only
def test_candles_only_from_real_saved_ohlc(conn):
    days = weekdays(20)
    save_closes(conn, "AAA", days, [0.001] * 19)
    out = hist.stock_vs_index(conn, "AAA", "1M", TODAY)
    assert out["candles"] == [] and out["candles_available"] is False and "not saved" in out["candles_reason"]
    for d in days[-8:]:
        close = conn.execute("SELECT close FROM price_history WHERE symbol='AAA' AND date=?", (d.isoformat(),)).fetchone()[0]
        conn.execute("UPDATE price_history SET open=?, high=?, low=? WHERE symbol='AAA' AND date=?", (close * 0.99, close * 1.02, close * 0.98, d.isoformat()))
    out = hist.stock_vs_index(conn, "AAA", "1M", TODAY)
    assert len(out["candles"]) == 8 and out["candles_available"] is True
    assert set(out["candles"][0]) == {"date", "open", "high", "low", "close"}


def test_inconsistent_ohlc_rows_are_skipped_not_repaired(conn):
    days = weekdays(20)
    save_closes(conn, "AAA", days, [0.001] * 19)
    for i, d in enumerate(days[-7:]):
        close = conn.execute("SELECT close FROM price_history WHERE symbol='AAA' AND date=?", (d.isoformat(),)).fetchone()[0]
        high = close * (0.9 if i == 0 else 1.02)  # high below the close: a data error
        conn.execute("UPDATE price_history SET open=?, high=?, low=? WHERE symbol='AAA' AND date=?", (close * 0.99, high, close * 0.98, d.isoformat()))
    out = hist.stock_vs_index(conn, "AAA", "1M", TODAY)
    assert len(out["candles"]) == 6 and out["candles_skipped"] == 1
    assert all(c["high"] >= max(c["open"], c["close"]) for c in out["candles"])


def test_too_few_candles_say_how_many(conn):
    days = weekdays(20)
    save_closes(conn, "AAA", days, [0.001] * 19)
    close = conn.execute("SELECT close FROM price_history WHERE symbol='AAA' AND date=?", (days[-1].isoformat(),)).fetchone()[0]
    conn.execute("UPDATE price_history SET open=?, high=?, low=? WHERE symbol='AAA' AND date=?", (close, close * 1.01, close * 0.99, days[-1].isoformat()))
    out = hist.stock_vs_index(conn, "AAA", "1M", TODAY)
    assert out["candles"] == [] and out["candles_available"] is False and "Only 1 day" in out["candles_reason"]


# ------------------------------------------------------------------ sensitivity reaches briefing and Ask
def test_briefing_fingerprint_changes_with_sensitivity(conn):
    f = {s: bf.fingerprint(conn, CAL, FRI_EVENING, "standard", s) for s in ("low", "normal", "high")}
    assert len(set(f.values())) == 3
    assert f["normal"] == bf.fingerprint(conn, CAL, FRI_EVENING, "standard")  # default stays Normal


def test_stored_briefing_is_not_served_for_another_sensitivity(conn):
    first, src = bf.get_briefing(conn, CFG, CAL, "standard", FRI_EVENING)
    assert src == "built" and first["sensitivity"] == "normal"
    assert bf.get_briefing(conn, CFG, CAL, "standard", FRI_EVENING)[1] == "stored"
    high, src = bf.get_briefing(conn, CFG, CAL, "standard", FRI_EVENING, sensitivity="high")
    assert src == "built" and high["sensitivity"] == "high"
    assert high["fingerprint"] != first["fingerprint"]
    assert bf.get_briefing(conn, CFG, CAL, "standard", FRI_EVENING)[1] == "stored"  # Normal copy untouched


def test_sensitivity_reaches_the_engine_and_ask(conn, monkeypatch):
    seen = []
    from app.services import insights as engine
    real = engine.build_report

    def spy(*a, **kw):
        seen.append(kw.get("sensitivity"))
        return real(*a, **kw)

    monkeypatch.setattr(engine, "build_report", spy)
    bf.build_briefing(conn, CFG, CAL, "short", FRI_EVENING, sensitivity="low")
    assert seen[-1] == "low"
    from app.services.relations import BENCHMARK  # noqa: F401  (module import check)
    # Ask: a portfolio question needs prices, so use a market one against an empty database -> engine may not run;
    # the stock path always calls stock_view with the sensitivity.
    seen_view = []
    real_view = engine.stock_view
    monkeypatch.setattr(engine, "stock_view", lambda *a, **kw: seen_view.append(kw.get("sensitivity")) or real_view(*a, **kw))
    conn.execute("INSERT INTO symbols(symbol, name, sector) VALUES ('AAA','Alpha Test Limited','Test')")
    intents.answer(conn, CFG, CAL, "tell me about AAA", symbol="AAA", now=FRI_EVENING, sensitivity="high")
    assert seen_view and seen_view[-1] == "high"


# ------------------------------------------------------------------ HTTP
@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "p8.db"))
    monkeypatch.setenv("RUN_SCHEDULER", "false")
    from app.settings import get_settings
    get_settings.cache_clear()
    from app.main import create_app
    with TestClient(create_app()) as c:
        yield c
    get_settings.cache_clear()


def test_endpoints_validate_and_answer(client):
    r = client.get("/api/analysis/relations")
    assert r.status_code == 200 and r.json()["heatmap"]["state"] == "need_two" and r.json()["min_required"] == 60
    assert client.get("/api/calendar?month=2026-12").json()["month"] == "2026-12"
    assert client.get("/api/calendar").status_code == 200
    assert client.get("/api/calendar?month=2026-13").status_code == 422
    assert client.get("/api/calendar?month=abc").status_code == 422
    assert client.get("/api/briefing/today?sensitivity=high").json()["sensitivity"] == "high"
    assert client.get("/api/briefing/today?sensitivity=extreme").status_code == 422
    assert client.post("/api/ask", json={"q": "help", "sensitivity": "low"}).status_code == 200
    assert client.post("/api/ask", json={"q": "help", "sensitivity": "bogus"}).status_code == 422


def test_cors_accepts_several_origins(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "cors.db"))
    monkeypatch.setenv("RUN_SCHEDULER", "false")
    monkeypatch.setenv("FRONTEND_ORIGIN", "http://localhost:5183, http://localhost:5185")
    from app.settings import get_settings
    get_settings.cache_clear()
    try:
        from app.main import create_app
        with TestClient(create_app()) as c:
            for origin in ("http://localhost:5183", "http://localhost:5185"):
                r = c.get("/health", headers={"Origin": origin})
                assert r.headers.get("access-control-allow-origin") == origin
            assert "access-control-allow-origin" not in c.get("/health", headers={"Origin": "http://evil.example"}).headers
    finally:
        get_settings.cache_clear()
