"""Clean raw daily price data before any maths touches it.

Why this exists: the free PSX history source returns rows newest-first, sometimes
repeats a date, and sometimes reports a High below the Close (or a Low above the
Open), which is physically impossible. Analytics (returns, volatility, z-scores)
must only ever see the cleaned frame.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass

import pandas as pd

log = logging.getLogger(__name__)

COLUMNS = ["date", "open", "high", "low", "close", "volume"]


@dataclass
class CleaningReport:
    rows_in: int = 0
    rows_out: int = 0
    reordered: bool = False
    duplicate_dates_dropped: int = 0
    ohlc_fixed: int = 0  # rows where high/low had to be widened to include open/close
    invalid_dropped: int = 0  # rows with missing or non-positive close

    def summary(self) -> str:
        return (
            f"{self.rows_in} rows in -> {self.rows_out} out; reordered={self.reordered}, "
            f"duplicates dropped={self.duplicate_dates_dropped}, OHLC fixed={self.ohlc_fixed}, "
            f"invalid dropped={self.invalid_dropped}"
        )


def clean_ohlcv(raw: pd.DataFrame) -> tuple[pd.DataFrame, CleaningReport]:
    """Return (clean_frame, report). Input is not modified.

    Rules (PLAN.md section 1):
    1. Sort by date ascending (oldest first).
    2. Drop duplicate dates, keeping the last occurrence.
    3. Drop rows with a missing or non-positive close (returns need a real close).
    4. Widen high/low so they include open and close (fixes impossible rows).
    5. Drop extra columns (e.g. the library's own `is_anomaly`; we compute our own z-score).
    """
    report = CleaningReport(rows_in=len(raw))
    missing = [c for c in COLUMNS if c not in raw.columns]
    if missing:
        raise ValueError(f"price data is missing columns: {missing}")

    df = raw[COLUMNS].copy()
    df["date"] = pd.to_datetime(df["date"]).dt.normalize()
    for col in ("open", "high", "low", "close", "volume"):
        df[col] = pd.to_numeric(df[col], errors="coerce")

    report.reordered = not df["date"].is_monotonic_increasing
    df = df.sort_values("date", kind="stable")

    before = len(df)
    df = df.drop_duplicates(subset="date", keep="last")
    report.duplicate_dates_dropped = before - len(df)

    before = len(df)
    df = df[df["close"].notna() & (df["close"] > 0)]
    report.invalid_dropped = before - len(df)

    # If open is missing, fall back to close so the clamp below still works.
    df["open"] = df["open"].fillna(df["close"])
    top = df[["open", "high", "low", "close"]].max(axis=1)
    bottom = df[["open", "high", "low", "close"]].min(axis=1)
    fixed = (df["high"].isna() | (df["high"] < top)) | (df["low"].isna() | (df["low"] > bottom))
    report.ohlc_fixed = int(fixed.sum())
    df["high"] = top
    df["low"] = bottom
    df["volume"] = df["volume"].fillna(0).astype("int64")

    df = df.reset_index(drop=True)
    report.rows_out = len(df)
    if report.reordered or report.duplicate_dates_dropped or report.ohlc_fixed or report.invalid_dropped:
        log.info("price data cleaned: %s", report.summary())
    return df, report
