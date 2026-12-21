"""Saved closing prices for sparklines and trend lines. Reads `price_history` only.

Phase 5 shows these as small "trend" lines. They are drawn from saved closes: PSX's daily market summary files
(jobs.fill_history) plus the app's own after-close snapshot (storage.save_daily_closes), so on a fresh install
there are only a few days until the first history run has finished. The caller says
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
        "SELECT symbol, shares, buy_date FROM my_holdings WHERE deleted_at IS NULL").fetchall()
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


# ------------------------------------------------------------------ one stock against the KSE-100
def _day(iso: str) -> str:  # "2026-12-02" -> "2 Dec 2026"
    d = date.fromisoformat(iso)
    return f"{d.day} {d:%b %Y}"


RANGES = {"1M": 30, "3M": 91, "6M": 182, "1Y": 365}  # calendar days
MIN_POINTS = 5  # fewer saved closes than this is not a line worth drawing


def _closes(conn: sqlite3.Connection, symbol: str, start: str, end: str) -> list[dict]:
    return [dict(r) for r in conn.execute(
        "SELECT date, close, source FROM price_history WHERE symbol=? AND date>=? AND date<=? ORDER BY date",
        (symbol, start, end))]


def _candles(conn: sqlite3.Connection, symbol: str, start: str, end: str) -> tuple[list[dict], int]:
    """Days with a REAL saved open, high and low (a history provider wrote them). Days missing any of the three,
    or where high is below or low is above the open/close (a data error), are left out, never repaired or invented."""
    out, bad = [], 0
    for r in conn.execute("SELECT date, open, high, low, close FROM price_history WHERE symbol=? AND date>=? AND date<=? "
                          "AND open IS NOT NULL AND high IS NOT NULL AND low IS NOT NULL ORDER BY date", (symbol, start, end)):
        if r["high"] < max(r["open"], r["close"]) or r["low"] > min(r["open"], r["close"]) or r["low"] <= 0:
            bad += 1
            continue
        out.append({"date": r["date"], "open": r["open"], "high": r["high"], "low": r["low"], "close": r["close"]})
    return out, bad


def stock_vs_index(conn: sqlite3.Connection, symbol: str, range_key: str, today: date) -> dict:
    """The stock's saved closes next to the KSE-100's, both rebased to 100 on the first day they share, so the
    two lines start together and the gap between them is the difference in % change since then.

    Only SAVED closes are used (PSX's daily market summary files, plus the app's own after-close snapshot). Nothing is filled in.
    Each range says whether it can be drawn: it needs at least MIN_POINTS saved days, and a longer range is
    only offered when the saved history reaches back before the start of the shorter one (otherwise it would
    show exactly the same picture under a different label).
    """
    symbol = symbol.upper()
    end = today.isoformat()
    first_row = conn.execute("SELECT MIN(date), COUNT(*) FROM price_history WHERE symbol=? AND date<=?", (symbol, end)).fetchone()
    earliest, saved_total = first_row[0], first_row[1]
    ranges: dict[str, dict] = {}
    previous_days = 0
    for key, days in RANGES.items():
        start = window_start(today, days)
        n = conn.execute("SELECT COUNT(*) FROM price_history WHERE symbol=? AND date>=? AND date<=?", (symbol, start, end)).fetchone()[0]
        enabled, why = True, None
        if n < MIN_POINTS:
            enabled = False
            why = (f"Only {n} saved day{'s' if n != 1 else ''} so far; at least {MIN_POINTS} are needed to draw a line."
                   if n else "No saved closing prices yet for this stock.")
        elif previous_days and earliest and earliest >= window_start(today, previous_days):
            enabled = False
            why = f"Saved history only goes back to {_day(earliest)}, so this range would look the same as the shorter one."
        ranges[key] = {"days": days, "saved": n, "enabled": enabled, "why": why}
        previous_days = days
    if range_key not in RANGES:
        range_key = "1M"
    info = ranges[range_key]
    start = window_start(today, RANGES[range_key])
    stock = _closes(conn, symbol, start, end)
    index = {r["date"]: r for r in _closes(conn, "KSE100", start, end)}
    shared = [r for r in stock if r["date"] in index]
    series: list[dict] = []
    index_missing = False
    index_gaps = 0
    if len(shared) >= MIN_POINTS:
        # Every saved day of the stock is drawn. Both lines start at 100 on the first day that has both; on a day
        # with no saved KSE-100 level (the app was not running: PSX's daily file has no index row) the index is
        # None, so its line has a gap there instead of a straight line drawn across days it does not have.
        first = shared[0]["date"]
        base_s, base_i = shared[0]["close"], index[first]["close"]
        for r in stock:
            if r["date"] < first:
                continue
            i = index.get(r["date"])
            index_gaps += i is None
            series.append({"date": r["date"], "close": r["close"], "index_close": i["close"] if i else None,
                           "stock": round(100 * r["close"] / base_s, 2),
                           "index": round(100 * i["close"] / base_i, 2) if i else None})
    elif len(stock) >= MIN_POINTS:  # the stock alone is still worth showing; say the index is missing
        index_missing = True
        base_s = stock[0]["close"]
        series = [{"date": r["date"], "close": r["close"], "index_close": None, "stock": round(100 * r["close"] / base_s, 2), "index": None}
                  for r in stock]
    candles, bad = _candles(conn, symbol, start, end)
    est = sorted({index[d]["source"] for d in index if index[d]["source"] in ("estimated", "derived")})
    return {
        "symbol": symbol, "range": range_key, "ranges": ranges, "points": series, "saved_in_range": info["saved"],
        "available": bool(series) and info["enabled"], "reason": info["why"] if not info["enabled"] else None,
        "index_missing": index_missing, "index_gaps": index_gaps, "index_estimated": bool(est), "earliest_saved": earliest, "saved_total": saved_total,
        "needed": MIN_POINTS, "base_date": series[0]["date"] if series else None,
        "candles": candles if len(candles) >= MIN_POINTS else [],
        "candles_available": len(candles) >= MIN_POINTS and info["enabled"],
        "candles_reason": None if len(candles) >= MIN_POINTS else (
            "Open, high and low prices are not saved for this stock. The app saves only each day's closing price, "
            "so a candlestick chart would need numbers it does not have." if not candles else
            f"Only {len(candles)} day{'s' if len(candles) != 1 else ''} with saved open, high and low prices; at least {MIN_POINTS} are needed."),
        "candles_skipped": bad,
    }
