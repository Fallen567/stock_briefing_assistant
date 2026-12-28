"""Shared FastAPI dependencies."""

from __future__ import annotations

from datetime import date

import sqlite3
from fastapi import HTTPException, Request, Response
from .device import prepare

from functools import lru_cache

from .db import connect
from .settings import get_settings, load_insights_config


def get_db(request: Request, response: Response):
    """One short-lived connection per request (SQLite connections aren't shared across threads)."""
    conn = connect(get_settings().resolved_db_path())
    try:
        if get_settings().public_portfolios or hasattr(request.state, "device_lots"):
            prepare(conn, getattr(request.state, "device_lots", []), today_pkt(request))
        yield conn
    except sqlite3.IntegrityError as exc:
        if str(exc) == "visitor_limit":
            conn.rollback()
            raise HTTPException(422, detail="This portfolio can have up to 100 active lots. No changes were saved.") from exc
        raise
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


def session_dates(request: Request, conn=None) -> tuple[date, date | None]:
    """(today in Karachi, the trading day whose prices are showing). With `conn`, the day is the one the saved prices
    really belong to (older than the latest session when the app was off for a while)."""
    cal = request.app.state.calendar
    session = cal.latest_session_date()
    if conn is not None:
        from .services.analytics import prices_session
        session = prices_session(conn, cal, session)
    return cal.now().date(), session
