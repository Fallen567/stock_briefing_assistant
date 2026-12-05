"""Edge cases found in the whole-project review (2026-12-05). Fixture pages are saved PSX pages (test data only)."""

from __future__ import annotations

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
