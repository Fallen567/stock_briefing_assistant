"""Builds the /health report: is the data fresh, and can the user trust what they see?

The UI uses this for the "Data as of HH:MM PKT" stamp and the market open/closed badge
(Nielsen: visibility of system status).
"""

from __future__ import annotations

import sqlite3
from datetime import datetime, timezone

from . import storage
from .market_hours import MarketCalendar

STALE_AFTER_SECONDS = 15 * 60  # during market hours, quotes older than this are "stale"


def _age_seconds(ts: str | None, now: datetime) -> int | None:
    if not ts:
        return None
    then = datetime.strptime(ts, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
    return max(int((now - then).total_seconds()), 0)


def build_health(
    conn: sqlite3.Connection, calendar: MarketCalendar, now: datetime | None = None, history_source: str = "off"
) -> dict:
    now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    market_open = calendar.is_open(now)

    q = conn.execute("SELECT COUNT(*) AS n, MAX(fetched_at) AS latest, MAX(as_of) AS market_time FROM quotes").fetchone()
    quote_age = _age_seconds(q["latest"], now)
    jobs = storage.last_job_runs(conn)

    session_end = calendar.last_session_end(now)
    tracked = [r[0] for r in conn.execute(
        "SELECT DISTINCT symbol FROM my_holdings WHERE deleted_at IS NULL ORDER BY symbol")]
    if conn.execute("SELECT portfolio_owner()").fetchone()[0] != "local":
        # Scheduler messages can name symbols requested by other visitors.
        for job in jobs.values():
            job["message"] = None
    missing = storage.symbols_needing_history(conn, tracked)
    quotes_job = jobs.get("refresh_quotes")

    if q["n"] == 0:
        status = "empty"  # first start, nothing fetched yet (or PSX unreachable since the start)
    elif market_open and (quote_age is None or quote_age > STALE_AFTER_SECONDS):
        status = "stale"
    elif quotes_job and not quotes_job["last_ok"] and market_open:
        status = "stale"
    else:
        status = "ok"

    return {
        "status": status,
        "server_time_pkt": now.astimezone(calendar.tz).isoformat(timespec="seconds"),
        "market_open": market_open,
        # Lets the UI say "closing prices, Fri 27 Nov" only if the data was read after that close.
        "last_session_end": session_end.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if session_end else None,
        "quotes": {
            "count": q["n"],
            "latest_fetched_at": q["latest"],
            "age_seconds": quote_age,
            "latest_market_time": q["market_time"],  # PSX's own "as of" stamp (Asia/Karachi)
        },
        "history": {
            "source": history_source,  # "off" until a history source is chosen
            "benchmark_days": storage.history_days(conn, "KSE100"),
            "holdings_missing_history": missing,  # fewer than 60 days -> z-score rules skipped
        },
        "holdings": len(tracked),
        "jobs": jobs,
    }
