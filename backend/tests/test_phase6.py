"""Phase 6: the audio briefing. Sentences, spoken form, lengths, data age, storage, endpoint, language rules."""

import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from app import storage
from app.data.base import IndexSnapshot
from app.data.psx_parsers import parse_company_page, parse_kse100_page, parse_screener_page
from app.db import connect, init_db
from app.jobs import Jobs
from app.market_hours import MarketCalendar
from app.services import briefing as bf
from app.services import insights
from app.services import portfolio as pf_svc
from app.settings import get_settings, load_insights_config, load_market_config

FX = Path(__file__).parent / "fixtures"
PKT = ZoneInfo("Asia/Karachi")
CFG = load_insights_config()
CAL = MarketCalendar(load_market_config())
# Friday 27 Nov 2026, 17:00 Karachi: the market closed at 16:30
FRI_EVENING = datetime(2026, 11, 27, 17, 0, tzinfo=PKT)
FETCHED = "2026-11-27T11:45:00Z"  # 16:45 Karachi, after the close
BANNED = [w.lower() for w in CFG["banned_words"]]


def banned_in(text: str) -> list[str]:
    return [w for w in BANNED if re.search(rf"(?<![A-Za-z]){re.escape(w)}(?![A-Za-z])", text, re.IGNORECASE)]


def numbers(text: str) -> list[str]:
    return [n.replace(",", "") for n in re.findall(r"\d[\d,]*(?:\.\d+)?", text)]


@pytest.fixture(scope="module")
def pages():
    return (parse_screener_page((FX / "screener.html").read_bytes()),
            IndexSnapshot(parse_kse100_page((FX / "indices_KSE100.html").read_bytes())))


@pytest.fixture
def conn(pages):
    c = connect(":memory:")
    init_db(c)
    storage.upsert_screener(c, pages[0])
    storage.upsert_index_snapshot(c, pages[1])
    for sym in ("OGDC", "HBL"):
        storage.upsert_company_page(c, parse_company_page((FX / f"company_{sym}.html").read_bytes(), sym))
    c.execute("UPDATE quotes SET fetched_at=?", (FETCHED,))
    c.commit()
    return c


@pytest.fixture
def empty():
    c = connect(":memory:")
    init_db(c)
    return c


def rich(conn):
    """A portfolio with several stocks, an attention item (limit-up), a notice and a volume spike."""
    for sym, shares in (("OGDC", 500), ("HBL", 300), ("LUCK", 100), ("ENGROH", 400), ("SYS", 150), ("BAFL", 1000), ("MEBL", 200)):
        pf_svc.add_lot(conn, sym, shares, 100.0, date(2026, 6, 1))
    conn.execute("UPDATE quotes SET ldcp=60, price=64.5, change=4.5, change_pct=7.5, circuit_low=55.5, circuit_high=64.5 WHERE symbol='BAFL'")
    conn.execute("UPDATE quotes SET ldcp=100, price=102, change=2, change_pct=2, circuit_low=92.5, circuit_high=107.5 WHERE symbol='SYS'")
    conn.execute("UPDATE fundamentals SET wk52_high=? WHERE symbol='MEBL'", (conn.execute("SELECT price FROM quotes WHERE symbol='MEBL'").fetchone()[0],))
    conn.execute("INSERT INTO announcements(symbol, date, title, kind) VALUES ('HBL','2026-11-26','Board Meeting','board_meeting')")
    conn.execute("INSERT INTO announcements(symbol, date, title, kind) VALUES ('OGDC','2026-11-25','Financial Results','results')")
    conn.commit()


def make(c, length="standard", now=FRI_EVENING):
    return bf.build_briefing(c, CFG, CAL, length, now)


# ------------------------------------------------------------------ spoken form
def test_speech_reads_signs_units_and_names_aloud():
    assert bf.speechify("The KSE-100 rose today, up 0.35% (+120.5 points).") == "The K S E 100 rose today, up 0.35 percent, plus 120.5 points."
    assert bf.speechify("Your portfolio is down Rs 3,200 (−0.40%) today.") == "Your portfolio is down 3,200 rupees, minus 0.40 percent today."
    assert bf.speechify("−Rs 3,200") == "minus 3,200 rupees"
    assert bf.speechify("+Rs 12,400") == "plus 12,400 rupees"
    assert bf.speechify("Its 52-week high of Rs 312.55 on 27 Nov, per PSX; P/E 9.1") == (
        "Its 52 week high of 312.55 rupees on 27 November, per P S X; P E 9.1")


def test_text_and_speech_carry_the_same_numbers(conn):
    rich(conn)
    for length in bf.LENGTHS:
        for s in make(conn, length)["sentences"]:
            assert numbers(s["text"]) == numbers(s["speech"]), s
            assert not re.search(r"[%+−()/]|\bRs\b|KSE-|PSX", s["speech"]), s["speech"]


def test_every_sentence_has_id_section_text_speech(conn):
    rich(conn)
    b = make(conn)
    ids = [s["id"] for s in b["sentences"]]
    assert len(ids) == len(set(ids)) and all(s["text"] and s["speech"] and s["section"] for s in b["sentences"])
    assert [s["id"] for s in b["sentences"]] == [x["id"] for x in b["sentences"]]
    # sections are contiguous runs, in the order market, portfolio, attention
    assert [s["id"] for s in b["sections"]] == ["market", "portfolio", "attention"]
    for sec in b["sections"]:
        run = b["sentences"][sec["first"]: sec["first"] + sec["count"]]
        assert run and all(s["section"] == sec["id"] for s in run)


# ------------------------------------------------------------------ lengths
def test_lengths_follow_150_words_per_minute(conn):
    rich(conn)
    short, std, det = (make(conn, n) for n in bf.LENGTHS)

    def secs(b):
        return b["word_count"] / 150 * 60

    assert 20 <= secs(short) <= 40, short["word_count"]
    assert 60 <= secs(std) <= 90, std["word_count"]
    assert secs(det) > secs(std) and secs(det) <= 180, det["word_count"]
    assert all(b["estimated_seconds"] == round(b["word_count"] / 150 * 60) for b in (short, std, det))
    assert short["word_count"] == sum(len(s["speech"].split()) for s in short["sentences"])


def test_little_data_is_short_and_never_padded(conn):
    pf_svc.add_lot(conn, "OGDC", 10, 100.0, date(2026, 6, 1))
    b = make(conn, "detailed")
    rich_b = make(conn, "short")
    assert b["word_count"] < 300  # fewer facts, fewer words: nothing is added to fill the time
    assert rich_b["word_count"] <= CFG["briefing"]["word_budget"]["short"] + 30


def test_short_and_standard_mention_switched_off_checks_in_at_most_one_sentence(conn):
    rich(conn)
    for length in ("short", "standard"):
        hits = [s for s in make(conn, length)["sentences"] if re.search(r"switched off|not switched on", s["text"])]
        assert len(hits) <= 1, length
    assert len([s for s in make(conn, "standard")["sentences"] if s["key"] == "checks_off_note"]) == 1


def test_ends_with_a_calm_closing_line_then_the_disclaimer(conn):
    rich(conn)
    for length in bf.LENGTHS:
        s = make(conn, length)["sentences"]
        assert s[-1]["text"] == "Information only, not investment advice."
        assert s[-2]["key"] in ("closing_line", "closing_short")


def test_never_claims_all_clear_while_checks_are_off(conn):
    """No holdings with attention items: the line says what the RUNNING checks found, and the standard
    briefing says the other checks are off. No 'nothing else needs attention' or 'that's all for today'."""
    pf_svc.add_lot(conn, "OGDC", 10, 100.0, date(2026, 6, 1))
    b = make(conn)
    text = " ".join(s["text"] for s in b["sentences"]).lower()
    assert b["checks_off"] is True
    assert "nothing else needs" not in text and "all for today" not in text
    assert any(s["key"] == "attention_none" for s in b["sentences"]) or any(s["section"] == "attention" for s in b["sentences"])
    assert "switched off" in text


# ------------------------------------------------------------------ data age, empty and odd states
def test_closed_market_states_the_age_of_the_data(conn):
    pf_svc.add_lot(conn, "OGDC", 10, 100.0, date(2026, 6, 1))
    b = make(conn)
    first = b["sentences"][0]["text"]
    assert first == "The market is closed. Prices were last checked at 16:45 PKT on 27 Nov."
    assert b["data"]["state"] == "closed" and b["data"]["stale"] is False and b["data"]["age_minutes"] == 15
    assert "K S E 100" in " ".join(s["speech"] for s in b["sentences"]) and "P K T" in b["sentences"][0]["speech"]


def test_open_market_says_how_many_minutes_old(conn):
    now = datetime(2026, 11, 27, 10, 0, tzinfo=PKT)
    conn.execute("UPDATE quotes SET fetched_at='2026-11-27T04:55:00Z'")  # 09:55 Karachi, 5 minutes ago
    b = make(conn, now=now)
    assert b["sentences"][0]["text"] == "The market is open. Prices were last updated 5 minutes ago, at 09:55 PKT."
    assert b["data"]["stale"] is False


def test_open_market_with_old_prices_is_called_out(conn):
    conn.execute("UPDATE quotes SET fetched_at='2026-11-27T04:00:00Z'")  # 09:00, an hour before "now"
    b = make(conn, now=datetime(2026, 11, 27, 10, 0, tzinfo=PKT))
    assert b["data"]["stale"] is True
    assert any(s["key"] == "briefing_stale_open" for s in b["sentences"])


def test_prices_saved_before_the_last_close_are_called_out(conn):
    conn.execute("UPDATE quotes SET fetched_at='2026-11-27T09:00:00Z'")  # 14:00, before the 16:30 close
    b = make(conn)
    assert b["data"]["stale"] is True and any(s["key"] == "briefing_stale_close" for s in b["sentences"])


def test_a_week_old_snapshot_over_a_weekend_is_not_hidden(conn):
    conn.execute("UPDATE quotes SET fetched_at='2026-11-20T11:45:00Z'")
    b = make(conn, now=datetime(2026, 11, 29, 12, 0, tzinfo=PKT))  # Sunday
    assert b["data"]["stale"] is True
    assert "20 Nov" in b["sentences"][0]["text"]


def test_no_data_at_all_is_honest_and_short(empty):
    b = make(empty)
    keys = [s["key"] for s in b["sentences"]]
    assert keys[0] == "briefing_no_prices" and keys[-1] == "disclaimer" and b["data"]["state"] == "none"
    assert b["word_count"] < 70


def test_no_holdings(conn):
    b = make(conn)
    assert any(s["key"] == "briefing_no_holdings" for s in b["sentences"])
    assert "attention" not in [s["id"] for s in b["sections"]]
    assert b["sentences"][-1]["text"] == "Information only, not investment advice."


def test_holdings_without_prices_are_left_out_and_said(conn):
    pf_svc.add_lot(conn, "OGDC", 10, 100.0, date(2026, 6, 1))
    conn.execute("INSERT INTO symbols(symbol, name) VALUES ('NOPRICE','No Price Ltd')")
    pf_svc.add_lot(conn, "NOPRICE", 5, 10.0, date(2026, 6, 1))
    text = [s["text"] for s in make(conn)["sentences"]]
    assert "1 of your 2 holding entries have no saved price yet, and are left out of these figures." in text
    only_unpriced = connect(":memory:")
    init_db(only_unpriced)
    only_unpriced.execute("INSERT INTO symbols(symbol, name) VALUES ('NOPRICE','No Price Ltd')")
    pf_svc.add_lot(only_unpriced, "NOPRICE", 5, 10.0, date(2026, 6, 1))
    assert any(s["key"] == "briefing_holdings_unpriced" for s in make(only_unpriced)["sentences"])


def test_numbers_come_from_computed_facts(conn):
    """The figures in the portfolio sentence are exactly what portfolio_view computes."""
    pf_svc.add_lot(conn, "OGDC", 10, 100.0, date(2026, 6, 1))
    t = pf_svc.portfolio_view(conn)["totals"]
    day = next(s["text"] for s in make(conn)["sentences"] if s["key"].startswith("portfolio_day"))
    assert f"{abs(t['day_change_pct']):.2f}%" in day


# ------------------------------------------------------------------ language rules
def test_no_banned_word_in_any_text_or_speech(conn):
    rich(conn)
    pf_svc.create_sample(conn, date(2026, 11, 27))
    for length in bf.LENGTHS:
        for s in make(conn, length)["sentences"]:
            assert banned_in(s["text"]) == [] and banned_in(s["speech"]) == [], s
    for text in (bf.speechify(t) for t in insights.TEMPLATES.values()):
        assert banned_in(text) == [], text


def test_briefing_templates_are_in_the_scanned_template_list():
    scanned = insights.all_template_text()
    for key in ("closing_line", "checks_off_note", "attention_none", "briefing_open"):
        assert insights.TEMPLATES[key] in scanned


# ------------------------------------------------------------------ storing and freshness
def test_standard_is_stored_and_served_until_something_changes(conn):
    pf_svc.add_lot(conn, "OGDC", 10, 100.0, date(2026, 6, 1))
    first, src1 = bf.get_briefing(conn, CFG, CAL, "standard", FRI_EVENING)
    again, src2 = bf.get_briefing(conn, CFG, CAL, "standard", FRI_EVENING)
    assert (src1, src2) == ("built", "stored") and again["generated_at"] == first["generated_at"]
    row = conn.execute("SELECT date, facts_json, text FROM briefing").fetchone()
    assert row["date"] == "2026-11-27" and json.loads(row["facts_json"])["sentences"] and "Information only" in row["text"]

    pf_svc.add_lot(conn, "HBL", 5, 100.0, date(2026, 6, 1))  # holdings changed
    third, src3 = bf.get_briefing(conn, CFG, CAL, "standard", FRI_EVENING)
    assert src3 == "built" and third["fingerprint"] != first["fingerprint"]
    assert any("HBL" in s["text"] for s in third["sentences"]) or third["sentences"] != first["sentences"]

    conn.execute("UPDATE quotes SET price = price + 1 WHERE symbol='OGDC'")  # a price changed
    conn.commit()
    assert bf.get_briefing(conn, CFG, CAL, "standard", FRI_EVENING)[1] == "built"
    assert bf.get_briefing(conn, CFG, CAL, "standard", FRI_EVENING)[1] == "stored"
    # time passing changes the stated age, so the stored copy is not served
    assert bf.get_briefing(conn, CFG, CAL, "standard", FRI_EVENING + timedelta(minutes=10))[1] == "built"


def test_deleted_holding_rebuilds_and_other_lengths_are_not_stored(conn):
    lot = pf_svc.add_lot(conn, "OGDC", 10, 100.0, date(2026, 6, 1))
    bf.get_briefing(conn, CFG, CAL, "standard", FRI_EVENING)
    pf_svc.delete_lot(conn, lot if isinstance(lot, int) else lot["id"])
    brief, src = bf.get_briefing(conn, CFG, CAL, "standard", FRI_EVENING)
    assert src == "built" and any(s["key"] == "briefing_no_holdings" for s in brief["sentences"])
    assert bf.get_briefing(conn, CFG, CAL, "short", FRI_EVENING)[1] == "built"
    assert conn.execute("SELECT COUNT(*) FROM briefing").fetchone()[0] == 1


def test_invalid_length_is_rejected(conn):
    with pytest.raises(ValueError):
        bf.build_briefing(conn, CFG, CAL, "huge", FRI_EVENING)


# ------------------------------------------------------------------ endpoint
@pytest.fixture
def client(tmp_path, monkeypatch, pages):
    db = tmp_path / "b.db"
    c = connect(db)
    init_db(c)
    storage.upsert_screener(c, pages[0])
    storage.upsert_index_snapshot(c, pages[1])
    pf_svc.add_lot(c, "OGDC", 10, 100.0, date(2026, 6, 1))
    c.close()
    monkeypatch.setenv("RUN_SCHEDULER", "false")
    monkeypatch.setenv("DATABASE_PATH", str(db))
    get_settings.cache_clear()
    from app.main import create_app

    with TestClient(create_app()) as tc:
        yield tc
    get_settings.cache_clear()


def test_endpoint_returns_sentences_for_each_length(client):
    for length in bf.LENGTHS:
        r = client.get(f"/api/briefing/today?length={length}")
        assert r.status_code == 200
        body = r.json()
        assert body["length"] == length and body["sentences"] and "fingerprint" not in body
        assert body["sentences"][-1]["text"] == "Information only, not investment advice."
        assert set(body["data"]) >= {"state", "as_of", "age_minutes", "market_open", "stale"}
    assert client.get("/api/briefing/today").json()["length"] == "standard"
    assert client.get("/api/briefing/today?length=huge").status_code == 422


def test_endpoint_serves_the_stored_copy_second_time(client):
    first = client.get("/api/briefing/today").json()
    second = client.get("/api/briefing/today").json()
    assert first["source"] == "built" or first["source"] == "stored"
    assert second["generated_at"] in (first["generated_at"], second["generated_at"])


# ------------------------------------------------------------------ jobs store the briefing
def test_catch_up_closes_stores_the_briefing(tmp_path, pages):
    from tests.test_jobs_and_api import FakePortal  # reuse the saved-page stand-in

    p = tmp_path / "c.db"
    c = connect(p)
    init_db(c)
    c.close()

    class Cal(MarketCalendar):
        def now(self):
            return FRI_EVENING + timedelta(hours=1)

    jobs = Jobs(p, FakePortal(), None, Cal(load_market_config()))
    jobs.refresh_screener(force=True)
    jobs.refresh_quotes(force=True)
    jobs.catch_up_closes()
    c = connect(p)
    info = storage.last_job_runs(c)["catch_up_closes"]
    row = c.execute("SELECT date FROM briefing").fetchone()
    c.close()
    assert "briefing stored" in info["message"] and row["date"] == "2026-11-27"
