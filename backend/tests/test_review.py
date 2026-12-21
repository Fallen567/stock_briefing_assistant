"""Edge cases found in the whole-project review (2026-12-05). Fixture pages are saved PSX pages (test data only)."""

from __future__ import annotations

import re

from datetime import date, datetime
from zoneinfo import ZoneInfo

from app.services import analytics, briefing as bf, intents
from app.services import portfolio as pf_svc

from tests.test_phase6 import CAL, CFG, conn, pages  # noqa: F401  (pytest fixtures)

PKT = ZoneInfo("Asia/Karachi")


def test_old_prices_keep_the_day_they_belong_to(conn):
    """The app was off from Saturday 29 Nov to Friday 4 Dec. Prices saved on 29 Nov describe Fri 27 Nov, so nothing
    may call them "today" or "4 Dec"."""
    conn.execute("UPDATE quotes SET fetched_at='2026-11-28T22:23:24Z'")  # 03:23 PKT on Sat 29 Nov
    now = datetime(2026, 12, 4, 18, 0, tzinfo=PKT)  # Friday evening, after the close
    assert analytics.prices_session(conn, CAL, CAL.latest_session_date(now)) == date(2026, 11, 27)
    pf_svc.add_lot(conn, "OGDC", 100, 100.0, date(2026, 6, 1))
    brief = bf.build_briefing(conn, CFG, CAL, "detailed", now)
    text = " ".join(s["text"] for s in brief["sentences"])
    assert "4 Dec" not in text
    assert "on 27 Nov" in text
    assert "These prices are from the trading day of 27 Nov" in text
    reply = intents.answer(conn, CFG, CAL, "how is my portfolio doing", now=now)
    assert "4 Dec" not in " ".join(s["text"] for s in reply["sentences"])


def test_fresh_prices_still_say_today(conn):
    conn.execute("UPDATE quotes SET fetched_at='2026-12-04T11:40:00Z'")  # 16:40 PKT, after Friday's close
    now = datetime(2026, 12, 4, 18, 0, tzinfo=PKT)
    assert analytics.prices_session(conn, CAL, CAL.latest_session_date(now)) == date(2026, 12, 4)


def test_prices_read_before_the_open_belong_to_the_previous_session(conn):
    conn.execute("UPDATE quotes SET fetched_at='2026-12-04T03:00:00Z'")  # 08:00 PKT Friday, before the open
    now = datetime(2026, 12, 4, 9, 45, tzinfo=PKT)  # the session has started but nothing new was read yet
    assert analytics.prices_session(conn, CAL, CAL.latest_session_date(now)) == date(2026, 12, 3)


# ---- Ask: phrasings found during the review that used to get the wrong answer
from tests.test_phase7 import ask as ask7, banned_in, rich, text_of  # noqa: E402
from tests.test_phase7 import conn as conn7  # noqa: E402,F401


def test_best_and_worst_ask_about_the_days_movers_not_a_company_named_best(conn7):
    rich(conn7)
    for q in ("what is my best stock", "biggest loser", "top gainers", "worst performer"):
        r = ask7(conn7, q)
        assert r["intent"] == "portfolio" and r["symbol"] is None, q
    assert ask7(conn7, "bestway")["symbol"] == "BWCL"  # the company itself is still found by name


def test_finance_terms_are_explained_in_plain_words(conn7):
    for q, term in (("what is beta", "beta"), ("what does p/e mean", "pe"), ("what is a z-score", "zscore"),
                    ("explain free float", "free_float"), ("what is dividend yield", "dividend_yield")):
        r = ask7(conn7, q)
        assert (r["intent"], r["data"]["term"]) == ("define", term), q
        assert not banned_in(text_of(r)), q
    assert ask7(conn7, "what is lucky cement")["intent"] == "stock"  # a company is not a term
    for text in intents.all_ask_text():
        assert not banned_in(text), text


def test_two_tickers_give_the_facts_for_each_without_ranking_them(conn7):
    r = ask7(conn7, "compare OGDC and HBL")
    assert r["intent"] == "stocks" and r["data"]["symbols"] == ["OGDC", "HBL"]
    t = text_of(r)
    assert "(OGDC) last traded" in t and "(HBL) last traded" in t
    assert len({s["id"] for s in r["sentences"]}) == len(r["sentences"])
    assert not banned_in(t)


def test_questions_that_name_no_company_are_not_reported_as_a_failed_company_search(conn7):
    for q in ("which stock is riskiest", "how much did i make this month"):
        r = ask7(conn7, q)
        assert r["intent"] == "unknown", q
        assert "couldn't find a PSX company" not in text_of(r)
        assert "which stock you mean" not in text_of(r)
    assert ask7(conn7, "asdfgh")["intent"] == "not_found"


def test_dividends_and_news_go_to_the_notices_answer(conn7):
    rich(conn7)
    for q in ("dividends coming up", "any news"):
        assert ask7(conn7, q)["intent"] == "notices", q


from tests.test_phase7 import client  # noqa: E402,F401


def test_holdings_api_says_which_trading_day_its_prices_belong_to(client):
    body = client.get("/api/holdings").json()
    assert body["totals"]["lots"] == 1
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", body["session_date"])
