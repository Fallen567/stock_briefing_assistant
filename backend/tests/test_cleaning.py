from datetime import date

import pandas as pd
import pytest

from app.data.cleaning import clean_ohlcv
from app.data.psxdata_provider import PsxdataProvider


def frame(rows):
    return pd.DataFrame(rows, columns=["date", "open", "high", "low", "close", "volume"]).assign(is_anomaly=False)


def test_sorts_newest_first_input_ascending():
    raw = frame([("2026-09-03", 10, 11, 9, 10.5, 100), ("2026-09-02", 10, 11, 9, 10.2, 100), ("2026-09-01", 9, 10, 9, 9.8, 100)])
    df, rep = clean_ohlcv(raw)
    assert df["date"].is_monotonic_increasing
    assert rep.reordered
    assert list(df["close"]) == [9.8, 10.2, 10.5]


def test_drops_duplicate_dates_keeping_last():
    raw = frame([("2026-09-01", 9, 10, 9, 9.8, 100), ("2026-09-02", 10, 11, 9, 10.0, 100), ("2026-09-02", 10, 11, 9, 10.4, 200)])
    df, rep = clean_ohlcv(raw)
    assert len(df) == 2
    assert rep.duplicate_dates_dropped == 1
    assert df.iloc[-1]["close"] == 10.4


def test_fixes_ohlc_violations():
    # high (10) is below close (12); low (11) is above open (9): both impossible.
    raw = frame([("2026-09-01", 9, 10, 11, 12, 100)])
    df, rep = clean_ohlcv(raw)
    row = df.iloc[0]
    assert row["high"] == 12 and row["low"] == 9
    assert rep.ohlc_fixed == 1


def test_valid_rows_are_untouched():
    raw = frame([("2026-09-01", 10, 12, 9, 11, 100)])
    df, rep = clean_ohlcv(raw)
    assert (df.iloc[0][["open", "high", "low", "close"]] == [10, 12, 9, 11]).all()
    assert rep.ohlc_fixed == 0


def test_drops_rows_without_a_usable_close():
    raw = frame([("2026-09-01", 10, 12, 9, 0, 100), ("2026-09-02", 10, 12, 9, None, 100), ("2026-09-03", 10, 12, 9, 11, 100)])
    df, rep = clean_ohlcv(raw)
    assert len(df) == 1 and rep.invalid_dropped == 2


def test_drops_library_anomaly_column_and_does_not_mutate_input():
    raw = frame([("2026-09-01", 10, 12, 9, 11, 100)])
    df, _ = clean_ohlcv(raw)
    assert "is_anomaly" not in df.columns
    assert "is_anomaly" in raw.columns


def test_missing_columns_raise():
    with pytest.raises(ValueError):
        clean_ohlcv(pd.DataFrame({"date": ["2026-09-01"], "close": [1.0]}))


def test_provider_returns_clean_frame_and_passes_dates():
    calls = []

    def fake_fetch(symbol, start, end):
        calls.append((symbol, start, end))
        return frame([("2026-09-02", 10, 11, 9, 10.5, 100), ("2026-09-01", 9, 10, 9, 9.8, 100)])

    p = PsxdataProvider(fetch=fake_fetch)
    df = p.history("ogdc", date(2026, 9, 1))
    assert calls == [("OGDC", "2026-09-01", None)]
    assert df["date"].is_monotonic_increasing
    assert p.last_report.reordered


def test_provider_handles_empty_result():
    p = PsxdataProvider(fetch=lambda s, a, b: pd.DataFrame())
    assert p.history("XXXX", date(2026, 1, 1)).empty
