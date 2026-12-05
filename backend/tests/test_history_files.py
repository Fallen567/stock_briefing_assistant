"""Price history from PSX's daily market summary file (HISTORY_SOURCE=psx_file).

The fixture is the real file PSX published for Fri 4 Dec 2026 (saved once, test data only).
"""

from __future__ import annotations

import io
import zipfile
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from app import storage
from app.data.base import DailyClose
from app.data.psx_parsers import ParseError, parse_closing_file
from app.data.psx_portal import PortalError, PsxPortalClient
from app.db import connect, init_db
from app.jobs import Jobs
from app.market_hours import MarketCalendar
from app.settings import load_market_config

FX = Path(__file__).parent / "fixtures"
FILE = (FX / "mkt_summary_2026-12-04.Z").read_bytes()
DAY = date(2026, 12, 4)
PKT = ZoneInfo("Asia/Karachi")
CAL = MarketCalendar(load_market_config())


def zipped(text: str, name: str = "closing11.lis") -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr(name, text)
    return buf.getvalue()


# ------------------------------------------------------------------ parsing
def test_the_real_file_gives_every_traded_share_with_its_official_prices():
    rows = parse_closing_file(FILE, DAY)
    by = {r.symbol: r for r in rows}
    assert len(rows) > 400
    ogdc = by["OGDC"]
    assert (ogdc.open, ogdc.high, ogdc.low, ogdc.close, ogdc.volume, ogdc.ldcp) == (307.0, 308.2, 305.95, 306.85, 1431214, 306.34)
    assert by["LUCK"].close == 418
    assert all("-" not in r.symbol for r in rows)  # futures contracts (OGDC-JAN, KSE30-DEC) are not shares
    assert all(r.day == DAY and r.close > 0 for r in rows)


def test_a_share_with_no_trades_keeps_its_close_but_no_invented_open_high_low():
    text = "04DEC2026|ABC|0801|Abc Ltd|0|0|0|12.5|0|12.5|||\n04DEC2026|XYZ|0801|Xyz|10|11|9|10.5|500|10|||\n"
    by = {r.symbol: r for r in parse_closing_file(zipped(text), DAY)}
    assert (by["ABC"].open, by["ABC"].high, by["ABC"].low, by["ABC"].close) == (None, None, None, 12.5)
    assert (by["XYZ"].open, by["XYZ"].high, by["XYZ"].low) == (10, 11, 9)


def test_inconsistent_high_low_is_not_stored_as_if_real():
    text = "04DEC2026|BAD|0801|Bad|10|9|11|10|5|10|||\n"  # high below low
    (row,) = parse_closing_file(zipped(text), DAY)
    assert (row.open, row.high, row.low, row.close) == (None, None, None, 10)


@pytest.mark.parametrize("content, why", [
    (b"<html>Not Found</html>", "not a ZIP"),
    (zipped("x", name="readme.txt"), "one .lis"),
    (b"PK" + b"\0" * 2_000_000, "bigger than expected"),
])
def test_anything_that_is_not_the_expected_file_is_refused(content, why):
    with pytest.raises(ParseError, match=why):
        parse_closing_file(content, DAY)


def test_a_file_for_another_day_is_never_saved_under_the_asked_date():
    with pytest.raises(ParseError, match="not 03DEC2026"):
        parse_closing_file(FILE, date(2026, 12, 3))


def test_a_zip_bomb_is_refused_before_it_is_unzipped():
    big = zipped("04DEC2026|A|1|A|1|1|1|1|1|1\n" * 300_000)  # ~9 MB of text, tiny when zipped
    with pytest.raises(ParseError, match="5 MB"):
        parse_closing_file(big, DAY)


# ------------------------------------------------------------------ the portal client
class FakeHttp:
    def __init__(self, status: int, content: bytes = b""):
        self.status, self.content, self.urls = status, content, []

    def get(self, url):
        self.urls.append(url)
        return type("R", (), {"status_code": self.status, "content": self.content})()


def test_client_asks_for_the_public_download_and_treats_404_as_no_file():
    http = FakeHttp(200, FILE)
    client = PsxPortalClient(client=http, sleep=lambda s: None)
    assert len(client.closing_file(DAY)) > 400
    assert http.urls == ["https://dps.psx.com.pk/download/mkt_summary/2026-12-04.Z"]
    assert PsxPortalClient(client=FakeHttp(404), sleep=lambda s: None).closing_file(DAY) is None
    with pytest.raises(PortalError) as err:  # a refusal is final: raised, never retried or worked around
        PsxPortalClient(client=FakeHttp(403), sleep=lambda s: None).closing_file(DAY)
    assert err.value.status == 403


# ------------------------------------------------------------------ storage
@pytest.fixture
def conn():
    c = connect(":memory:")
    init_db(c)
    return c


def test_file_rows_replace_the_apps_own_close_only_snapshot_but_never_the_index(conn):
    conn.execute("INSERT INTO price_history(symbol, date, close, source) VALUES ('OGDC','2026-12-04',300,'portal')")
    conn.execute("INSERT INTO price_history(symbol, date, close, source) VALUES ('KSE100','2026-12-04',173789,'derived')")
    rows = parse_closing_file(FILE, DAY) + [DailyClose("KSE100", DAY, "", None, None, None, 1.0, 0, None)]
    storage.save_closing_file(conn, DAY, rows)
    ogdc = conn.execute("SELECT open, close, volume, source FROM price_history WHERE symbol='OGDC'").fetchone()
    assert tuple(ogdc) == (307.0, 306.85, 1431214, "psx_file")
    kse = conn.execute("SELECT close, source FROM price_history WHERE symbol='KSE100'").fetchone()
    assert tuple(kse) == (173789, "derived")


def test_the_apps_own_after_close_snapshot_does_not_overwrite_file_rows(conn):
    storage.save_closing_file(conn, DAY, parse_closing_file(FILE, DAY))
    conn.execute("INSERT INTO price_history(symbol, date, close, source) VALUES ('OGDC','2026-12-04',1,'portal') "
                 "ON CONFLICT(symbol, date) DO UPDATE SET close=excluded.close WHERE price_history.source = 'portal'")
    assert conn.execute("SELECT close FROM price_history WHERE symbol='OGDC'").fetchone()[0] == 306.85


def test_only_listed_symbols_are_kept_when_the_listing_is_known(conn):
    n = storage.save_closing_file(conn, DAY, parse_closing_file(FILE, DAY), known={"OGDC", "LUCK"})
    assert n == 2
    assert {r[0] for r in conn.execute("SELECT symbol FROM price_history")} == {"OGDC", "LUCK"}


# ------------------------------------------------------------------ the fill_history job
class FakePortal:
    """Answers like PSX: a file for most trading days, none (404) for `holidays`, a refusal from `refuse_from`."""

    def __init__(self, holidays=(), refuse_from=None, bad=()):
        self.calls: list[date] = []
        self.holidays, self.refuse_from, self.bad = set(holidays), refuse_from, set(bad)

    def closing_file(self, day):
        self.calls.append(day)
        if self.refuse_from is not None and len(self.calls) >= self.refuse_from:
            raise PortalError("PSX portal returned HTTP 403", 403)
        if day in self.bad:
            raise ParseError("not a ZIP archive")
        if day in self.holidays:
            return None
        return [DailyClose("OGDC", day, "0820", 300, 301, 299, 300 + (day.day % 10) / 10, 1000, 300)]


def make_jobs(tmp_path, portal, days=21, per_run=120):
    return Jobs(tmp_path / "h.db", portal, None, CAL, backfill_days=days, closing_files=True, files_per_run=per_run)


def at(y, m, d, h=21):
    return datetime(y, m, d, h, 0, tzinfo=PKT)


def saved_days(tmp_path) -> list[str]:
    c = connect(tmp_path / "h.db")
    return [r[0] for r in c.execute("SELECT date FROM price_history WHERE symbol='OGDC' ORDER BY date")]


def last_message(tmp_path, job="fill_history"):
    c = connect(tmp_path / "h.db")
    return c.execute("SELECT ok, message FROM job_runs WHERE job=? ORDER BY id DESC LIMIT 1", (job,)).fetchone()


def test_fills_every_trading_day_newest_first_and_then_goes_quiet(tmp_path):
    portal = FakePortal()
    jobs = make_jobs(tmp_path, portal, days=14)
    assert jobs.fill_history(now=at(2026, 12, 5)) is True  # Saturday evening
    assert portal.calls[0] == date(2026, 12, 4) and portal.calls == sorted(portal.calls, reverse=True)
    assert all(d.weekday() < 5 for d in portal.calls)  # no weekend requests
    assert len(saved_days(tmp_path)) == len(portal.calls) == 10
    portal.calls.clear()
    assert jobs.fill_history(now=at(2026, 12, 5, 22)) is True
    assert portal.calls == []  # nothing left: no requests at all
    assert "complete" in last_message(tmp_path)["message"]


def test_todays_file_is_not_asked_for_before_psx_publishes_it(tmp_path):
    portal = FakePortal()
    make_jobs(tmp_path, portal, days=3).fill_history(now=at(2026, 12, 4, 17))  # Friday 17:00, file comes ~19:00
    assert date(2026, 12, 4) not in portal.calls and portal.calls[0] == date(2026, 12, 3)


def test_a_holiday_is_remembered_but_a_recent_missing_file_is_asked_again(tmp_path):
    old_holiday, recent = date(2026, 11, 25), date(2026, 12, 3)
    portal = FakePortal(holidays={old_holiday, recent})
    jobs = make_jobs(tmp_path, portal, days=14)
    jobs.fill_history(now=at(2026, 12, 4))
    msg = last_message(tmp_path)["message"]
    assert "1 days with no PSX file" in msg and "1 not published yet" in msg
    portal.calls.clear()
    jobs.fill_history(now=at(2026, 12, 4, 22))
    assert portal.calls == [recent]  # the old holiday is never asked for again


def test_a_refusal_stops_the_run_and_is_reported(tmp_path):
    portal = FakePortal(refuse_from=3)
    assert make_jobs(tmp_path, portal, days=14).fill_history(now=at(2026, 12, 5)) is False
    assert len(portal.calls) == 3  # no further requests after PSX said no
    ok, msg = last_message(tmp_path)
    assert not ok and "stopped: PSX portal returned HTTP 403" in msg and "2 days saved" in msg


def test_an_unreadable_file_is_reported_and_not_downloaded_again(tmp_path):
    portal = FakePortal(bad={date(2026, 12, 2)})
    jobs = make_jobs(tmp_path, portal, days=7)
    assert jobs.fill_history(now=at(2026, 12, 5)) is False
    assert "FAILED to read 2026-12-02" in last_message(tmp_path)["message"]
    portal.calls.clear()
    jobs.fill_history(now=at(2026, 12, 5, 22))
    assert portal.calls == []


def test_a_long_backfill_is_spread_over_runs(tmp_path):
    portal = FakePortal()
    jobs = make_jobs(tmp_path, portal, days=60, per_run=10)
    jobs.fill_history(now=at(2026, 12, 5))
    assert len(portal.calls) == 10
    assert "still to read" in last_message(tmp_path)["message"]


def test_switched_off_it_makes_no_requests(tmp_path):
    portal = FakePortal()
    jobs = Jobs(tmp_path / "h.db", portal, None, CAL, closing_files=False)
    assert jobs.fill_history(now=at(2026, 12, 5)) is None and portal.calls == []


def test_two_runs_at_once_never_download_twice(tmp_path):
    portal = FakePortal()
    jobs = make_jobs(tmp_path, portal, days=7)
    jobs._fill_lock.acquire()
    try:
        assert jobs.fill_history(now=at(2026, 12, 5)) is None
    finally:
        jobs._fill_lock.release()
    assert portal.calls == []


def test_saved_history_reaches_the_stock_chart(tmp_path):
    from app.services import history as hist
    portal = FakePortal()
    jobs = make_jobs(tmp_path, portal, days=45)
    jobs.fill_history(now=at(2026, 12, 5))
    c = connect(tmp_path / "h.db")
    for i, d in enumerate(sorted(portal.calls)):  # the index on the same days, so both lines can be drawn
        c.execute("INSERT INTO price_history(symbol, date, close, source) VALUES ('KSE100',?,?,'derived')", (d.isoformat(), 170000 + i))
    c.commit()
    chart = hist.stock_vs_index(c, "OGDC", "1M", date(2026, 12, 5))
    assert chart["available"] and len(chart["points"]) >= 15 and chart["points"][-1]["date"] == "2026-12-04"
    assert chart["points"][-1]["index"] is not None
    assert chart["candles_available"]  # the file has open/high/low, so candlesticks work too


def test_days_without_a_saved_index_level_keep_the_stock_line_and_leave_a_gap_in_the_index(tmp_path):
    """Seen on real data: the KSE-100 had no level for 23 Nov to 3 Dec (the app was off), and the chart used to
    drop those stock days too, joining 20 Nov straight to 4 Dec."""
    from app.services import history as hist
    portal = FakePortal()
    make_jobs(tmp_path, portal, days=45).fill_history(now=at(2026, 12, 5))
    c = connect(tmp_path / "h.db")
    days = sorted(portal.calls)
    gap = {d for d in days if date(2026, 11, 23) <= d <= date(2026, 12, 3)}
    for i, d in enumerate(days):
        if d not in gap:
            c.execute("INSERT INTO price_history(symbol, date, close, source) VALUES ('KSE100',?,?,'derived')", (d.isoformat(), 170000 + i))
    c.commit()
    chart = hist.stock_vs_index(c, "OGDC", "1M", date(2026, 12, 5))
    pts = {p["date"]: p for p in chart["points"]}
    assert all(d.isoformat() in pts for d in gap)  # every stock day is drawn
    assert all(pts[d.isoformat()]["index"] is None for d in gap)  # the index is not invented
    assert chart["index_gaps"] == len(gap) and not chart["index_missing"]
    first = chart["points"][0]
    assert first["stock"] == 100 and first["index"] == 100  # both lines still start together


def test_once_history_is_saved_the_switched_off_notes_say_not_built_and_point_to_relationships():
    from app.services import insights
    from app.settings import load_insights_config
    from tests.test_phase7 import banned_in
    cfg = load_insights_config()
    h = {"days": 115, "last_date": "2026-12-04", "needed": 60, "usable": False, "reason": "not_built"}
    text = insights._history_insight(cfg, "portfolio", None, h).text
    assert "not switched on yet" in text and "Relationships tab" in text
    assert "so they stay switched off" not in text and not banned_in(text)
    few = insights._history_insight(cfg, "portfolio", None, {**h, "days": 10, "reason": "few"}).text
    assert "Only 10 days" in few
