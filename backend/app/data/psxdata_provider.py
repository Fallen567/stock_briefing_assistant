"""History provider backed by the `psxdata` PyPI library (v1.2.0).

psxdata scrapes the PSX Data Portal. It is unofficial and can break, so the rest of
the app only sees the `HistoryProvider` interface (base.py). To swap in EODHD later,
write another class with the same `history()` method.
"""

from __future__ import annotations

import logging
from datetime import date
from typing import Callable

import pandas as pd

from .cleaning import CleaningReport, clean_ohlcv

log = logging.getLogger(__name__)

# The index is requested under this symbol (confirmed working: 220 rows from 2026-01-01).
BENCHMARK_SYMBOL = "KSE100"


def _default_fetch(symbol: str, start: str, end: str | None) -> pd.DataFrame:
    import psxdata  # imported lazily so tests and the API start without it

    kwargs = {"start": start}
    if end:
        kwargs["end"] = end
    return psxdata.stocks(symbol, **kwargs)


class PsxdataProvider:
    def __init__(self, fetch: Callable[[str, str, str | None], pd.DataFrame] = _default_fetch):
        self._fetch = fetch  # injectable so tests can pass a fake
        self.last_report: CleaningReport | None = None

    def history(self, symbol: str, start: date, end: date | None = None) -> pd.DataFrame:
        raw = self._fetch(symbol.upper(), start.isoformat(), end.isoformat() if end else None)
        if raw is None or len(raw) == 0:
            log.warning("psxdata returned no rows for %s since %s", symbol, start)
            return pd.DataFrame(columns=["date", "open", "high", "low", "close", "volume"])
        clean, self.last_report = clean_ohlcv(raw)
        return clean
