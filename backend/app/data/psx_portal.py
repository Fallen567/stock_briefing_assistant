"""Polite HTTP client for the PSX Data Portal pages (company page, KSE-100 table).

Rules from CLAUDE.md:
- Only the scheduler should call this, never a user request.
- At least `min_interval` seconds between requests, descriptive User-Agent.
- If PSX answers with an error (e.g. 403), raise and let the caller fall back to cached
  data. We do NOT retry a refusal and we do NOT try to get around blocks.
- Network hiccups (timeouts, dropped connections) get ONE retry after a short pause.
"""

from __future__ import annotations

import re
from datetime import date
import threading
import time
from typing import Callable

import httpx

from .base import CompanyPage, DailyClose, IndexSnapshot, ScreenerRow
from .psx_parsers import BASE_URL, ParseError, parse_closing_file, parse_company_page, parse_kse100_page, parse_screener_page

USER_AGENT = "PSX-Briefing-Student-Project/0.1 (university coursework; low request rate)"
_SYMBOL = re.compile(r"^[A-Z0-9]{2,12}$")


class PortalError(RuntimeError):
    """The portal could not be reached or refused the request. `status` is the HTTP code, if there was one."""

    def __init__(self, message: str, status: int | None = None):
        super().__init__(message)
        self.status = status


class PsxPortalClient:
    def __init__(
        self,
        min_interval: float = 2.0,
        timeout: float = 20.0,
        client: httpx.Client | None = None,
        retry_delay: float = 3.0,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ):
        self._min_interval = min_interval
        self._retry_delay = retry_delay
        self._sleep = sleep  # injectable so tests don't really wait
        self._clock = clock
        self._http = client or httpx.Client(
            headers={"User-Agent": USER_AGENT}, timeout=timeout, follow_redirects=True
        )
        self._lock = threading.Lock()
        self._last_request = float("-inf")  # first request goes out immediately

    def _wait_turn(self) -> None:
        wait = self._min_interval - (self._clock() - self._last_request)
        if wait > 0:
            self._sleep(wait)

    def _get(self, path: str) -> bytes:
        with self._lock:  # one request at a time, spaced out
            resp = None
            for attempt in (1, 2):
                self._wait_turn()
                try:
                    resp = self._http.get(BASE_URL + path)
                    break
                except httpx.TransportError as exc:  # timeout, connection reset, DNS...
                    if attempt == 2:
                        raise PortalError(f"could not reach PSX portal: {exc}") from exc
                    self._sleep(self._retry_delay)
                finally:
                    self._last_request = self._clock()
        if resp.status_code != 200:  # a refusal is final: no retry
            raise PortalError(f"PSX portal returned HTTP {resp.status_code} for {path}", resp.status_code)
        return resp.content

    def company(self, symbol: str) -> CompanyPage:
        symbol = symbol.strip().upper()
        if not _SYMBOL.match(symbol):
            raise ValueError(f"invalid PSX symbol: {symbol!r}")
        return parse_company_page(self._get(f"/company/{symbol}"), symbol)

    def kse100(self) -> IndexSnapshot:
        return IndexSnapshot(parse_kse100_page(self._get("/indices/KSE100")))

    def screener(self) -> list[ScreenerRow]:
        """Every PSX listing in one page (~700 KB): call every 15 minutes, not more."""
        return parse_screener_page(self._get("/screener"))

    def closing_file(self, day: date) -> list[DailyClose] | None:
        """Every share's open/high/low/close/volume for one trading day, from PSX's public daily market summary
        download (~23 KB). None when PSX has no file for that day (HTTP 404: a holiday, or not published yet).
        Any other refusal raises PortalError, like every other page."""
        try:
            content = self._get(f"/download/mkt_summary/{day.isoformat()}.Z")
        except PortalError as exc:
            if exc.status == 404:
                return None
            raise
        return parse_closing_file(content, day)

    def close(self) -> None:
        self._http.close()


__all__ = ["PsxPortalClient", "PortalError", "ParseError"]
