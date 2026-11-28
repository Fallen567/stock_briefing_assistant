"""Time-to-live cache for raw responses, stored in SQLite (table `http_cache`).

Why: the free PSX sources have no official rate limit but we must be polite, and a failed
fetch must never leave the app empty. So:
- a fresh entry (younger than its TTL) is returned without touching the network;
- if the fetch fails, the OLD entry is returned and flagged `stale=True`, so the UI can
  say "data as of 14:05" instead of an error.

Suggested TTLs (PLAN.md section 1): quotes 5 min, history 1 day, company pages 7 days.
"""

from __future__ import annotations

import logging
import sqlite3
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Callable

log = logging.getLogger(__name__)

TTL_QUOTES = 5 * 60
TTL_HISTORY = 24 * 3600
TTL_PROFILE = 7 * 24 * 3600


@dataclass(frozen=True)
class CacheResult:
    body: str
    fetched_at: datetime
    stale: bool  # True = the refresh failed and this is older than its TTL


def _parse(ts: str) -> datetime:
    return datetime.strptime(ts, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


class TtlCache:
    def __init__(self, conn: sqlite3.Connection, now: Callable[[], datetime] | None = None):
        self._conn = conn
        self._now = now or (lambda: datetime.now(timezone.utc))

    def _row(self, key: str):
        return self._conn.execute("SELECT body, fetched_at, ttl_s FROM http_cache WHERE key = ?", (key,)).fetchone()

    def get(self, key: str) -> CacheResult | None:
        """Return the entry only if it is still fresh."""
        row = self._row(key)
        if row is None:
            return None
        fetched = _parse(row["fetched_at"])
        if self._now() - fetched > timedelta(seconds=row["ttl_s"]):
            return None
        return CacheResult(row["body"], fetched, stale=False)

    def peek_stale(self, key: str) -> CacheResult | None:
        """Return the entry even if expired (used as a fallback when a fetch fails)."""
        row = self._row(key)
        if row is None:
            return None
        fetched = _parse(row["fetched_at"])
        expired = self._now() - fetched > timedelta(seconds=row["ttl_s"])
        return CacheResult(row["body"], fetched, stale=expired)

    def set(self, key: str, body: str, ttl_s: int) -> None:
        stamp = self._now().strftime("%Y-%m-%dT%H:%M:%SZ")
        self._conn.execute(
            "INSERT INTO http_cache(key, body, fetched_at, ttl_s) VALUES (?,?,?,?) "
            "ON CONFLICT(key) DO UPDATE SET body=excluded.body, fetched_at=excluded.fetched_at, ttl_s=excluded.ttl_s",
            (key, body, stamp, ttl_s),
        )
        self._conn.commit()

    def get_or_fetch(self, key: str, ttl_s: int, fetch: Callable[[], str]) -> CacheResult | None:
        """Fresh cache -> return it. Else fetch and store. If the fetch raises, fall back to the
        stale entry (flagged), or None if we never had one."""
        fresh = self.get(key)
        if fresh is not None:
            return fresh
        try:
            body = fetch()
        except Exception as exc:  # any failure -> serve the old copy rather than an empty app
            log.warning("fetch for %s failed (%s); serving cached copy if any", key, exc)
            return self.peek_stale(key)
        self.set(key, body, ttl_s)
        return CacheResult(body, self._now(), stale=False)
