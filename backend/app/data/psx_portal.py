"""Polite HTTP client for the PSX Data Portal pages (company page, KSE-100 table).

Rules from CLAUDE.md:
- Only the scheduler should call this, never a user request.
- At least `min_interval` seconds between requests, descriptive User-Agent.
- If PSX answers with an error (e.g. 403), raise and let the caller fall back to cached
  data. We do NOT try to get around blocks.
"""

from __future__ import annotations

import re
import threading
import time

import httpx

from .base import CompanyPage, IndexConstituent
from .psx_parsers import BASE_URL, ParseError, parse_company_page, parse_kse100_page

USER_AGENT = "PSX-Briefing-Student-Project/0.1 (university coursework; low request rate)"
_SYMBOL = re.compile(r"^[A-Z0-9]{2,12}$")


class PortalError(RuntimeError):
    """The portal could not be reached or refused the request."""


class PsxPortalClient:
    def __init__(self, min_interval: float = 2.0, timeout: float = 20.0, client: httpx.Client | None = None):
        self._min_interval = min_interval
        self._http = client or httpx.Client(
            headers={"User-Agent": USER_AGENT}, timeout=timeout, follow_redirects=True
        )
        self._lock = threading.Lock()
        self._last_request = 0.0

    def _get(self, path: str) -> bytes:
        with self._lock:  # one request at a time, spaced out
            wait = self._min_interval - (time.monotonic() - self._last_request)
            if wait > 0:
                time.sleep(wait)
            try:
                resp = self._http.get(BASE_URL + path)
            except httpx.HTTPError as exc:
                raise PortalError(f"could not reach PSX portal: {exc}") from exc
            finally:
                self._last_request = time.monotonic()
        if resp.status_code != 200:
            raise PortalError(f"PSX portal returned HTTP {resp.status_code} for {path}")
        return resp.content

    def company(self, symbol: str) -> CompanyPage:
        symbol = symbol.strip().upper()
        if not _SYMBOL.match(symbol):
            raise ValueError(f"invalid PSX symbol: {symbol!r}")
        return parse_company_page(self._get(f"/company/{symbol}"), symbol)

    def kse100(self) -> list[IndexConstituent]:
        return parse_kse100_page(self._get("/indices/KSE100"))

    def close(self) -> None:
        self._http.close()


__all__ = ["PsxPortalClient", "PortalError", "ParseError"]
