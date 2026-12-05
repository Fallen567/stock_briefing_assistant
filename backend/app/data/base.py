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


def index_return_pct(rows: "list[tuple[float, float]]") -> float | None:
    """Today's KSE-100 move in %, rebuilt from the constituents: [(index weight %, stock change %), ...].

    The KSE-100 page shows no row for the index itself, but the index is just its stocks weighted by
    size, so its move is the weighted average of their moves. The page shows TODAY's weights, which
    already include today's moves, so each weight is first undone: weight_before = weight / (1 + move).
    (Checked on the saved 20 Nov 2026 page: 0.3453% rebuilt vs 0.3453% from the index's own closes.)
    """
    before = [(w / (1 + r / 100), r) for w, r in rows if w and r > -100]
    total = sum(w for w, _ in before)
    if not before or total <= 0:
        return None
    return sum(w * r for w, r in before) / total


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
    ex_dividend: bool = False  # "XD" badge: new buyers no longer get the upcoming dividend


@dataclass
class IndexSnapshot:
    """The whole KSE-100 table at one moment, plus the market-level numbers derived from it.

    The portal table has no row for the index itself, so today's change is rebuilt by adding
    up each stock's "index points" (how many points that stock added to or removed from the
    index today). `change_pct` then needs yesterday's index close, which comes from history.
    """

    constituents: list[IndexConstituent]

    @property
    def points_change(self) -> float:
        return round(sum(c.index_points for c in self.constituents), 2)

    @property
    def advancers(self) -> int:  # stocks that rose
        return sum(1 for c in self.constituents if c.change > 0)

    @property
    def decliners(self) -> int:  # stocks that fell
        return sum(1 for c in self.constituents if c.change < 0)

    @property
    def unchanged(self) -> int:
        return len(self.constituents) - self.advancers - self.decliners

    @property
    def breadth_up_pct(self) -> float:
        """Share of stocks that rose today. >65% = broad gains, <35% = broad losses (PLAN 4b-A)."""
        return 100 * self.advancers / len(self.constituents) if self.constituents else 0.0

    def change_pct(self, previous_close: float) -> float:
        """Today's index move in %, given yesterday's index close."""
        return 100 * self.points_change / previous_close

    def top_movers(self, n: int = 3) -> list[IndexConstituent]:
        """Stocks that moved the index most today, by absolute points."""
        return sorted(self.constituents, key=lambda c: abs(c.index_points), reverse=True)[:n]


@dataclass(frozen=True)
class ScreenerRow:
    """One listing from https://dps.psx.com.pk/screener (every stock on PSX in one page).

    - listed_in: the indices it belongs to, e.g. KSE100, KMI30 (the Shariah-compliant index).
    - dividend_yield: yearly dividends as a % of the price (0 = pays none).
    - year_change_pct: price change over 1 year, NOT adjusted for dividends paid out.
    """

    symbol: str
    name: str
    sector: str | None
    listed_in: tuple[str, ...]
    price: float
    change_pct: float | None
    market_cap: float | None  # PKR
    year_change_pct: float | None
    pe_ttm: float | None
    dividend_yield: float | None
    free_float_shares: int | None
    avg_volume_30d: int | None
    ex_dividend: bool = False


class HistoryProvider(Protocol):
    """Daily price history. Returns a CLEAN frame (see cleaning.py), oldest row first,
    columns: date (datetime64), open, high, low, close, volume."""

    def history(self, symbol: str, start: date, end: date | None = None) -> pd.DataFrame: ...


@dataclass(frozen=True)
class DailyClose:
    """One line of PSX's daily market summary file (closing rates): one stock on one trading day.

    open/high/low are None when the stock did not trade that day (PSX writes 0 for them).
    ldcp = "last day close price", the previous session's close.
    """

    symbol: str
    day: date
    sector_code: str
    open: float | None
    high: float | None
    low: float | None
    close: float
    volume: int
    ldcp: float | None
