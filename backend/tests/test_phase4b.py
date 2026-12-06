"""Phase 4b: rules that compare today with the past. Histories here are SYNTHETIC test data built so the right
answer is known in advance (e.g. daily changes of exactly +1% / -1%, so the typical move is about 1%)."""

from __future__ import annotations

import statistics
from datetime import date

import pytest

from app import storage
from app.services import history_metrics as hm
from app.services import insights
from app.services import portfolio as pf_svc
from tests.test_phase6 import CAL, CFG, conn, pages  # noqa: F401  (fixtures: real saved PSX pages)
from tests.test_phase7 import banned_in

SESSION = date(2026, 11, 27)  # Friday; the fixture pages' prices belong to this session
TODAY = SESSION


def trading_days_before(day: date, n: int) -> list[date]:
    out, d = [], day
    while len(out) < n:
        d = CAL.previous_trading_day(d)
        out.append(d)
    return sorted(out)


def save_closes(c, symbol: str, closes: list[float], end: date = SESSION, volume: int | None = None):
    days = trading_days_before(end, len(closes))
    c.executemany("INSERT OR REPLACE INTO price_history(symbol, date, close, volume, source) VALUES (?,?,?,?,'psx_file')",
                  [(symbol, d.isoformat(), v, volume) for d, v in zip(days, closes)])
    c.commit()
    return days


def zigzag(n: int, start: float = 100.0, step_pct: float = 1.0) -> list[float]:
    """Closes that go up 1%, down 1%, up 1%...: a typical daily move of about 1%."""
    out = [start]
    for i in range(n - 1):
        out.append(out[-1] * (1 + (step_pct if i % 2 == 0 else -step_pct) / 100))
    return out


def set_quote(c, symbol: str, change_pct: float, price: float | None = None, volume: int | None = None):
    """Today's quote with a consistent % change, Rs change and previous close (the portfolio uses the Rs change)."""
    price = price or c.execute("SELECT price FROM quotes WHERE symbol=?", (symbol,)).fetchone()[0]
    ldcp = price / (1 + change_pct / 100)
    c.execute("UPDATE quotes SET change_pct=?, price=?, change=?, ldcp=?, volume=COALESCE(?, volume) WHERE symbol=?",
              (change_pct, price, price - ldcp, ldcp, volume, symbol))
    c.commit()


# ------------------------------------------------------------------ the numbers
def test_only_back_to_back_trading_days_make_a_daily_change():
    rows = [("2026-11-24", 100.0), ("2026-11-25", 101.0), ("2026-11-27", 103.02)]  # 26 Nov missing
    ch = hm.daily_changes(rows, CAL)
    assert list(ch) == [("2026-11-24", "2026-11-25")] and ch[("2026-11-24", "2026-11-25")] == pytest.approx(1.0)
    assert hm.daily_changes([("2026-11-20", 100.0), ("2026-11-23", 101.0)], CAL)  # Friday -> Monday is back to back


def test_z_score_is_todays_change_over_the_typical_move_of_the_days_before():
    past = [1.0, -1.0] * 30
    z = hm.z_score(2.5, past, window=60, minimum=60)
    assert z["sigma"] == pytest.approx(statistics.stdev(past)) and z["z"] == pytest.approx(2.5 / statistics.stdev(past))
    assert hm.z_score(2.5, past[:59], window=60, minimum=60)["z"] is None  # too few days: no number at all


def test_streak_counts_back_from_the_newest_close_and_stops_at_a_gap():
    rows = [(d.isoformat(), 100 + i) for i, d in enumerate(trading_days_before(SESSION, 8))]
    assert hm.streak(rows, CAL) == {"days": 7, "direction": "up", "since": rows[0][0]}
    gap = rows[:3] + rows[4:]  # one day missing: the run only goes back to the gap
    assert hm.streak(gap, CAL)["days"] == 3
    down = rows[:-1] + [(rows[-1][0], 1.0)]
    assert hm.streak(down, CAL) == {"days": 1, "direction": "down", "since": rows[-2][0]}


def test_beta_is_the_slope_against_the_index():
    idx = {(str(i), str(i + 1)): v for i, v in enumerate([1.0, -0.5, 0.8, -1.2, 0.3] * 20)}
    stock = {k: 1.5 * v + 0.1 for k, v in idx.items()}
    assert hm.beta(stock, idx, days=120, fallback=60)["beta"] == pytest.approx(1.5)
    assert hm.beta(dict(list(stock.items())[:50]), idx, days=120, fallback=60)["beta"] is None


# ------------------------------------------------------------------ the rules, end to end
def hold(c, *symbols):
    for s in symbols:
        pf_svc.add_lot(c, s, 100, 100.0, date(2026, 6, 1))


def report(c, sensitivity="normal"):
    return insights.build_report(c, CFG, today=TODAY, session=SESSION, sensitivity=sensitivity)


def by_cat(items, cat):
    return [i for i in items if i["category"] == cat]


def test_a_move_far_beyond_the_stocks_usual_size_needs_attention(conn):
    hold(conn, "OGDC")
    save_closes(conn, "OGDC", zigzag(80))
    set_quote(conn, "OGDC", 2.4)  # about 2.4 times a typical 1% move
    r = report(conn)
    (item,) = r["needs_attention"]["items"]
    assert item["category"] == "unusual_move" and item["subject"] == "OGDC"
    assert item["text"].startswith("OGDC rose 2.40%") and "times its typical daily move of 1.0" in item["text"]
    assert "unusual_move" in r["needs_attention"]["coverage"]["checks_run"]
    assert not banned_in(item["text"]) and not banned_in(item["how_we_know"])
    # one holding: no second "your portfolio's rise is unusual" line repeating the same move
    assert not by_cat(r["portfolio"]["insights"], "unusual_portfolio_day")


def test_the_same_move_is_normal_for_a_jumpy_stock(conn):
    hold(conn, "OGDC")
    save_closes(conn, "OGDC", zigzag(80, step_pct=3.0))  # usually moves about 3% a day
    set_quote(conn, "OGDC", 2.4)
    r = report(conn)
    assert r["needs_attention"]["items"] == []
    (ctx,) = by_cat(r["holdings"]["OGDC"], "move_in_range")
    assert "within its usual range" in ctx["text"]


def test_sensitivity_moves_the_line(conn):
    hold(conn, "OGDC")
    save_closes(conn, "OGDC", zigzag(80))
    set_quote(conn, "OGDC", 2.2)  # z about 2.2: unusual at Normal (2) and High (1.5), not at Low (2.5)
    assert report(conn, "normal")["needs_attention"]["items"]
    assert report(conn, "high")["needs_attention"]["items"]
    assert report(conn, "low")["needs_attention"]["items"] == []


def test_too_little_history_says_so_instead_of_guessing(conn):
    hold(conn, "OGDC")
    save_closes(conn, "OGDC", zigzag(30))
    set_quote(conn, "OGDC", 5.0)
    r = report(conn)
    assert not by_cat(r["holdings"]["OGDC"], "unusual_move")
    (note,) = by_cat(r["holdings"]["OGDC"], "insufficient_history")
    assert "switched off" in note["text"]
    assert "unusual_move" in r["needs_attention"]["coverage"]["checks_waiting_for_history"]


def test_a_streak_of_rises_is_reported(conn):
    hold(conn, "OGDC")
    closes = zigzag(71)  # ends on a fall, so the run starts after it
    for _ in range(5):
        closes.append(closes[-1] * 1.002)  # five small rises in a row before today
    save_closes(conn, "OGDC", closes)
    set_quote(conn, "OGDC", 0.3, price=closes[-1] * 1.003)  # and today is the sixth
    (st,) = by_cat(report(conn)["holdings"]["OGDC"], "streak")
    assert st["text"].startswith("OGDC has closed higher 6 trading days in a row")


def test_measured_beta_replaces_the_assumed_one_in_why_it_moved(conn):
    hold(conn, "OGDC")
    idx = zigzag(130, start=170000)
    days = save_closes(conn, "KSE100", idx)
    ogdc = [300.0]
    for i in range(1, len(idx)):
        ogdc.append(ogdc[-1] * (1 + 1.5 * (idx[i] / idx[i - 1] - 1)))  # moves 1.5 times the index, every day
    save_closes(conn, "OGDC", ogdc)
    set_quote(conn, "OGDC", 0.9)
    r = report(conn)
    (b,) = by_cat(r["holdings"]["OGDC"], "beta")
    assert b["facts"]["beta"] == pytest.approx(1.5, abs=0.01) and "swing more than the KSE-100" in b["text"]
    att = by_cat(r["holdings"]["OGDC"], "move_attribution")
    if att:  # needs today's market move (from the KSE-100 page fixture)
        assert att[0]["facts"]["beta_assumed"] is False and "measured over" in att[0]["how_we_know"]
    assert len(days) == 130


def test_an_unusual_day_for_the_whole_portfolio_reaches_needs_attention(conn):
    hold(conn, "OGDC", "HBL")
    save_closes(conn, "OGDC", zigzag(80))
    save_closes(conn, "HBL", zigzag(80, start=250))
    set_quote(conn, "OGDC", 1.9)  # each below 2 on its own...
    set_quote(conn, "HBL", 1.9)
    pf = pf_svc.portfolio_view(conn)
    assert pf["totals"]["day_change_pct"] == pytest.approx(1.9, abs=0.01)
    # ...but the two zigzags move together, so the portfolio's typical move is also ~1% and 1.9% is not unusual:
    assert not report(conn)["needs_attention"]["items"]
    set_quote(conn, "OGDC", 3.0)
    set_quote(conn, "HBL", 3.0)
    items = report(conn)["needs_attention"]["items"]
    cats = {i["category"] for i in items}
    assert "unusual_portfolio_day" in cats
    pfi = next(i for i in items if i["category"] == "unusual_portfolio_day")
    assert pfi["text"].startswith("Your portfolio's rise") and not banned_in(pfi["text"])


def test_holdings_that_move_together_are_named(conn):
    hold(conn, "OGDC", "HBL")
    save_closes(conn, "OGDC", zigzag(80))
    save_closes(conn, "HBL", zigzag(80, start=250))
    r = report(conn)
    tog = by_cat(r["portfolio"]["insights"], "moves_together")
    assert tog and "tended to rise and fall together" in tog[0]["text"]
    assert any(i["template_key"] == "moves_together_pair" and "HBL and OGDC" in i["text"] for i in tog)


def test_volume_against_our_own_20_day_average(conn):
    hold(conn, "OGDC")
    save_closes(conn, "OGDC", zigzag(80), volume=1_000_000)
    conn.execute("UPDATE quotes SET volume=3000000, volume_fetched_at=fetched_at WHERE symbol='OGDC'")
    conn.commit()
    set_quote(conn, "OGDC", 0.2)
    (v,) = by_cat(report(conn)["holdings"]["OGDC"], "volume_spike")
    assert v["template_key"] == "volume_spike_own" and "3.0 times its average of 1,000,000 shares a day over the last 20" in v["text"]


def test_market_strength_trend_and_distance_from_the_peak(conn):
    hold(conn, "OGDC")
    rising = [150000 * (1.0005 ** i) * (1.004 if i % 2 else 0.996) for i in range(320)]
    rising[120] = 200000  # a peak about nine months ago, well above today's level
    save_closes(conn, "KSE100", rising)
    r = report(conn)
    cats = {i["category"]: i for i in r["market"]["insights"]}
    if "market_day" in cats and cats["market_day"]["facts"].get("strength"):
        assert cats["market_day"]["template_key"].startswith(("market_up_", "market_down_", "market_flat"))
    assert cats["market_trend"]["template_key"] == "market_trend_rising"
    assert "below its 52-week high of 200,000 points" in cats["market_peak"]["text"]
    for i in r["market"]["insights"]:
        assert not banned_in(i["text"])


def test_stock_page_shows_the_history_findings_too(conn):
    save_closes(conn, "OGDC", zigzag(80))
    set_quote(conn, "OGDC", 2.4)
    view = insights.stock_view(conn, CFG, "OGDC", today=TODAY, session=SESSION)
    assert by_cat(view["insights"], "unusual_move")
    assert view["history"]["usable"] is True


def test_every_new_sentence_is_fact_only():
    for text in insights.all_template_text():
        assert not banned_in(text), text


# ------------------------------------------------------------------ briefing and Ask
def test_the_short_briefing_keeps_the_unusual_move_and_drops_the_checks_off_note(conn):
    from datetime import datetime
    from zoneinfo import ZoneInfo
    from app.services import briefing
    hold(conn, "OGDC")
    save_closes(conn, "OGDC", zigzag(130))
    save_closes(conn, "KSE100", zigzag(330, start=170000, step_pct=0.5))
    set_quote(conn, "OGDC", 2.4)
    now = datetime(2026, 11, 27, 17, 0, tzinfo=ZoneInfo("Asia/Karachi"))
    for length in ("short", "standard"):
        b = briefing.build_briefing(conn, CFG, CAL, length, now=now)
        text = " ".join(s["text"] for s in b["sentences"])
        assert "OGDC rose 2.40%" in text, length
        if not b["checks_off"]:
            assert "switched off" not in text, length


def test_ask_says_whether_a_move_is_unusual(conn):
    from datetime import datetime
    from zoneinfo import ZoneInfo
    from app.services import intents
    save_closes(conn, "OGDC", zigzag(80, step_pct=3.0))
    set_quote(conn, "OGDC", 2.4)
    r = intents.answer(conn, CFG, CAL, "how is ogdc doing", now=datetime(2026, 11, 27, 17, 0, tzinfo=ZoneInfo("Asia/Karachi")))
    assert any("within its usual range" in s["text"] for s in r["sentences"])
