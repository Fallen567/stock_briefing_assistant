"""Phase D: the briefing and Ask answers in Urdu. Same numbers, same facts, only the words change."""

from __future__ import annotations

import re
import string
from datetime import date

import pytest

from app.services import briefing as bf
from app.services import i18n_ur as ur
from app.services import insights
from app.services import intents

FIELDS = string.Formatter()


def placeholders(t: str) -> list[tuple[str, str]]:
    return sorted((f, spec or "") for _, f, spec, _ in FIELDS.parse(t) if f)


def test_every_template_has_an_urdu_twin_with_the_same_placeholders():
    assert set(ur.TEMPLATES_UR) == set(insights.TEMPLATES)
    for key, en in insights.TEMPLATES.items():
        assert placeholders(ur.TEMPLATES_UR[key]) == placeholders(en), key
    assert set(ur.ASK_TEMPLATES_UR) == set(intents.ASK_TEMPLATES)
    for key, en in intents.ASK_TEMPLATES.items():
        assert placeholders(ur.ASK_TEMPLATES_UR[key]) == placeholders(en), key
    assert set(ur.HISTORY_REASONS_UR) == set(insights.HISTORY_REASONS)


def test_urdu_templates_hold_no_numbers_and_no_advice_words():
    for key, t in {**ur.TEMPLATES_UR, **ur.ASK_TEMPLATES_UR}.items():
        words = re.sub(r"\{[^}]*\}", "", t).replace("کے ایس ای-100", "")
        assert not re.search(r"\d", words), key
        for w in ur.BANNED_UR:
            assert w not in t, (key, w)


def numbers(text: str) -> list[str]:
    return re.findall(r"\d[\d,]*(?:\.\d+)?", text.replace(ur.LRI, "").replace(ur.PDI, ""))


SAMPLES = {
    "market_up": {"when": "today", "change_pct": 1.8, "points": 2750.0},
    "portfolio_day_down": {"when": "on 4 Dec", "day_abs": 3200.0, "day_change_pct": -0.4},
    "unusual_up": {"symbol": "MEBL", "when": "today", "abs_pct": 2.81, "ratio": 2.4, "sigma": 1.15},
    "calendar_best": {"date": "2026-04-08", "change_pct": 9.75, "change": 23599.0},
    "drivers_up": {"drivers": [{"symbol": "HBL", "points": 120.5}, {"symbol": "OGDC", "points": 80.0}]},
    "briefing_open": {"age": 12, "time": "14:05"},
}


@pytest.mark.parametrize("key", SAMPLES)
def test_english_and_urdu_carry_exactly_the_same_numbers(key):
    en = insights.render(key, SAMPLES[key])
    with insights.language("ur"):
        u = insights.render(key, SAMPLES[key])
    assert sorted(numbers(u)) == sorted(numbers(en)), (en, u)
    assert u != en


def test_signs_and_percent_stay_together_inside_right_to_left_text():
    with insights.language("ur"):
        u = insights.render("portfolio_day_down", SAMPLES["portfolio_day_down"])
    assert f"{ur.LRI}−0.40%{ur.PDI}" in u  # the minus sign can't drift to the other side of the number
    assert "دسمبر کو" in u and "روپے" in u


def test_the_language_does_not_leak_out_of_its_block():
    with insights.language("ur"):
        pass
    assert insights.current_language() == "en"
    assert insights.render("closing_short", {}) == "That is everything in this briefing."


def test_urdu_speech_says_the_same_numbers_in_words_a_voice_reads():
    with insights.language("ur"):
        s = bf.speechify(insights.render("market_up", SAMPLES["market_up"]))
    assert "فیصد" in s and ur.LRI not in s and "کے ایس ای 100" in s
    assert numbers(s) == ["100", "1.80", "2,750.0"]  # "100" is the index's own name, KSE 100


def test_urdu_dates_use_urdu_month_names():
    assert ur.when_ur("today") == "آج"
    assert ur.when_ur("on 4 Dec") == f"{ur.LRI}4{ur.PDI} دسمبر کو"
    assert ur.FORMATS_UR["date"](date(2026, 4, 8)) == f"{ur.LRI}8{ur.PDI} اپریل"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "ur.db"))
    monkeypatch.setenv("RUN_SCHEDULER", "false")
    from fastapi.testclient import TestClient

    from app.settings import get_settings
    get_settings.cache_clear()
    from app.main import create_app
    with TestClient(create_app()) as c:
        yield c
    get_settings.cache_clear()


def test_endpoints_answer_in_urdu_and_never_cache_it_as_english(client):
    b = client.get("/api/briefing/today?lang=ur").json()
    assert b["lang"] == "ur"
    assert b["sentences"][-1]["text"] == ur.TEMPLATES_UR["disclaimer"]
    assert [s["title"] for s in b["sections"]][0] in ur.SECTIONS_UR.values()
    en = client.get("/api/briefing/today").json()
    assert en["lang"] == "en" and en["sentences"][-1]["text"] == "Information only, not investment advice."
    a = client.post("/api/ask", json={"q": "help", "lang": "ur"}).json()
    assert a["sentences"][0]["text"] == ur.ASK_TEMPLATES_UR["ask_help_1"]
    assert client.get("/api/briefing/today?lang=fr").status_code == 422
