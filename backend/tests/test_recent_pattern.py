from datetime import date

import pytest

from app.services.history_metrics import default_calendar, daily_changes, recent_pattern
from app.services.insights import pattern_summary
from app.settings import load_insights_config
from tests.test_phase4 import banned_in


def sample(prices):
    cal = default_calendar()
    session = date(2026, 12, 21)
    day = session
    rows = []
    for price in reversed(prices):
        day = cal.previous_trading_day(day)
        rows.append((day.isoformat(), price))
    rows.reverse()
    return rows, session, cal


def measure(prices, skip=None):
    rows, session, cal = sample(prices)
    if skip is not None:
        rows.pop(skip)
    return recent_pattern(rows, daily_changes(rows, cal), session, load_insights_config(), cal)


def test_completed_sessions_only_and_gaps():
    assert measure([100] * 5) is None
    assert measure([100] * 100, -1) is None
    assert measure([100] * 100, -3) is None
    short = measure([100] * 99 + [105], -7)
    assert short["short_pct"] == pytest.approx(5)
    assert short["long_pct"] is None


def test_flat_is_not_missing_and_no_zero_division():
    flat = measure([100] * 81)
    assert flat["up"] == flat["peak_pct"] == flat["prior_sd"] == flat["recent_sd"] == 0
    assert flat["scores"] is None
    summary = pattern_summary(flat, 2, 60)
    assert summary["unusual"] is None
    assert not banned_in(summary["explanation"])


def test_rolling_baselines_exclude_the_move_being_tested():
    data = measure([100, 101] * 40 + [80])
    assert data["long_pct"] == pytest.approx(-20)
    assert data["peak_pct"] == pytest.approx(100 * (80 / 101 - 1))
    assert data["up"] == 10
    assert data["scores"][-1] > 19
    assert data["recent_sd"] > data["prior_sd"]
    assert pattern_summary(data, 2, 60)["unusual"] == 1
    assert pattern_summary(data, 0.5, 60)["unusual"] == 20
    assert not banned_in(pattern_summary(data, 2, 60)["explanation"])
    assert measure([100, 101] * 40)["scores"] is None

