"""Data-layer types and provider interfaces.

Everything the rest of the app knows about the outside world is expressed with
these small dataclasses. Providers (psxdata, PSX portal scrape, EODHD later) turn
messy external data into these, so analytics never depends on a specific source.

Finance words used here, in plain language:
- OHLCV: one day of trading = Open, High, Low, Close price and Volume (shares traded).
- LDCP: "Last Day Closing Price", i.e. yesterday's close. Today's change is measured from it.
- Circuit breaker: PSX's daily price limits. A stock cannot trade outside this band today.
- P/E (TTM): price divided by the last 12 months of earnings per share. Higher = pricier
  relative to profit.
- XD: the stock is "ex-dividend" today; buying now no longer entitles you to the next dividend.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Protocol

import pandas as pd


@dataclass(frozen=True)
class Announcement:
    published: date
    title: str
    kind: str  # "results" | "board_meeting" | "other"
    url: str | None = None


@dataclass
class CompanyPage:
    """Everything we read from https://dps.psx.com.pk/company/{SYMBOL}."""

    symbol: str
    name: str
    sector: str | None
    price: float | None
    change: float | None
    change_pct: float | None
    as_of: datetime | None  # market time, Asia/Karachi (naive)
    open: float | None = None
    high: float | None = None
    low: float | None = None
    volume: int | None = None
    ldcp: float | None = None
    circuit_low: float | None = None
    circuit_high: float | None = None
    week52_low: float | None = None
    week52_high: float | None = None
    pe_ttm: float | None = None
    ytd_change_pct: float | None = None
    one_year_change_pct: float | None = None
    market_cap: float | None = None  # in PKR (the page shows thousands; we convert)
    shares: int | None = None
    free_float_shares: int | None = None
    free_float_pct: float | None = None
    tags: list[str] = field(default_factory=list)  # e.g. ["XD"]
    annual: dict[str, dict[str, float | None]] = field(default_factory=dict)
    quarterly: dict[str, dict[str, float | None]] = field(default_factory=dict)
    announcements: list[Announcement] = field(default_factory=list)


@dataclass(frozen=True)
class IndexConstituent:
    """One row of the KSE-100 table: a stock inside the index and how it moved today."""

    symbol: str
    name: str
    ldcp: float
    price: float
    change: float
    change_pct: float
    index_weight_pct: float  # share of the index this stock makes up
    index_points: float  # how many index points this stock added (+) or removed (-) today
    volume: int
    free_float_m: float | None
    market_cap_m: float | None


class HistoryProvider(Protocol):
    """Daily price history. Returns a CLEAN frame (see cleaning.py), oldest row first,
    columns: date (datetime64), open, high, low, close, volume."""

    def history(self, symbol: str, start: date, end: date | None = None) -> pd.DataFrame: ...
