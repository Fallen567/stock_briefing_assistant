"""Saved closing prices for sparklines and trend lines. Reads `price_history` only.

Phase 5 shows these as small "trend" lines. They are drawn from the closes the app has saved itself
(see storage.save_daily_closes), so right after setup there are only a few days. The caller says
how many points exist, and the screen says so honestly instead of drawing a trend from nothing.
"""

from __future__ import annotations

import sqlite3
from datetime import date, timedelta

MAX_SYMBOLS = 30
MAX_DAYS = 400


def window_start(today: date, days: int) -> str:
    return (today - timedelta(days=days)).isoformat()


def symbol_history(conn: sqlite3.Connection, symbols: list[str], days: int, today: date) -> dict[str, list[dict]]:
    """{SYMBOL: [{date, close, source}, ...]} oldest first, only rows inside the last `days` days."""
    start = window_start(today, days)
    out: dict[str, list[dict]] = {}
    for sym in symbols:
        rows = conn.execute(
            "SELECT date, close, source FROM price_history WHERE symbol=? AND date>=? AND date<=? ORDER BY date",
            (sym, start, today.isoformat()),
        ).fetchall()
        out[sym] = [dict(r) for r in rows]
    return out


def portfolio_history(conn: sqlite3.Connection, days: int, today: date) -> dict:
    """What the portfolio was worth on each saved day: sum of shares x that day's close.

    Only lots already bought on that day count (buy_date <= day), and a day is used only when EVERY
    stock held that day has a saved close, because a partial sum would look like a crash. The result is
    today's holdings priced at past closes ("what these shares were worth"), not your real account history.
    """
    start = window_start(today, days)
    lots = conn.execute(
        "SELECT symbol, shares, buy_date FROM holdings WHERE deleted_at IS NULL").fetchall()
    out = {"points": [], "stocks": len({l["symbol"] for l in lots}), "days_saved": 0, "skipped_days": 0}
    if not lots:
        return out
    symbols = sorted({l["symbol"] for l in lots})
    closes: dict[str, dict[str, float]] = {s: {} for s in symbols}
    for s in symbols:
        for r in conn.execute("SELECT date, close FROM price_history WHERE symbol=? AND date>=? AND date<=?",
                              (s, start, today.isoformat())):
            closes[s][r["date"]] = r["close"]
    all_days = sorted({d for per in closes.values() for d in per})
    out["days_saved"] = len(all_days)
    for day in all_days:
        held = [l for l in lots if l["buy_date"] <= day]
        if not held:
            continue
        if any(day not in closes[l["symbol"]] for l in held):
            out["skipped_days"] += 1
            continue
        out["points"].append({"date": day, "value": round(sum(l["shares"] * closes[l["symbol"]][day] for l in held), 2)})
    return out
