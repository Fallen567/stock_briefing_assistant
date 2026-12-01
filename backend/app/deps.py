"""Shared FastAPI dependencies."""

from __future__ import annotations

from datetime import date

from fastapi import Request

from functools import lru_cache

from .db import connect
from .settings import get_settings, load_insights_config


def get_db():
    """One short-lived connection per request (SQLite connections aren't shared across threads)."""
    conn = connect(get_settings().resolved_db_path())
    try:
        yield conn
    finally:
        conn.close()


def today_pkt(request: Request) -> date:
    return request.app.state.calendar.now().date()


def request_sync(request: Request, symbols: list[str]) -> bool:
    """Ask the SCHEDULER to fetch data for these stocks now. API routes never fetch from PSX.
    Returns False when the scheduler is switched off."""
    sync = getattr(request.app.state, "sync_symbols", None)
    if sync is None or not symbols:
        return False
    sync(sorted(set(symbols)))
    return True


@lru_cache
def _insights_config() -> dict:
    return load_insights_config()


def get_insights_cfg() -> dict:
    """Thresholds from config/insights.yaml (read once)."""
    return _insights_config()


def session_dates(request: Request) -> tuple[date, date | None]:
    """(today in Karachi, the trading day whose prices are showing)."""
    cal = request.app.state.calendar
    return cal.now().date(), cal.latest_session_date()
