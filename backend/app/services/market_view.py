"""The whole market at a glance (Market page) and the portfolio's year as a calendar (Portfolio page).

Everything here is read from SQLite and computed deterministically; the sentences come from insights.TEMPLATES.
Finance words, in plain terms:
- "Market value" (market capitalisation): share price x number of shares, what the whole company is worth on the
  exchange. Bigger companies count for more in a sector's average move, the same way an index weighs them.
- "Breadth": how many shares rose versus fell on a day. An index can rise while most shares fall, if a few big
  companies rise a lot; breadth shows how widely a move was shared.
- "Index points": how much one stock pushed the KSE-100 up or down by itself today (its weight x its move).
"""

from __future__ import annotations

import sqlite3
from collections import defaultdict
from datetime import date, timedelta

from . import insights
from .analytics import UNKNOWN_SECTOR, load_stocks

FLAT = 0.005  # a move smaller than this (in %) counts as unchanged, as elsewhere in the app
MAX_BREADTH_DAYS = 400
MOVERS = 5
MIN_SECTOR_COMPANIES = 3  # "the sector that rose most" needs a few companies, not one share at its daily limit


def _moved(s: dict) -> float | None:
    v = s.get("change_pct")
    return None if v is None else float(v)


def _direction(v: float | None) -> str:
    if v is None or abs(v) < FLAT:
        return "flat"
    return "up" if v > 0 else "down"


# ------------------------------------------------------------------ sectors today
def sectors_today(conn: sqlite3.Connection) -> dict:
    """Every sector's move today: the market-value-weighted average of its companies' moves.

    A company without a known market value still counts in the up/down tally but not in the average. When no
    company in a sector has a market value, the average is the plain mean (marked `weighted: False`)."""
    stocks = load_stocks(conn)
    groups: dict[str, list[dict]] = defaultdict(list)
    for s in stocks.values():
        groups[s["sector"] or UNKNOWN_SECTOR].append(s)
    out = []
    totals = {"up": 0, "down": 0, "flat": 0}
    for name, members in groups.items():
        counts = {"up": 0, "down": 0, "flat": 0}
        for s in members:
            counts[_direction(_moved(s))] += 1
        for k in totals:
            totals[k] += counts[k]
        capped = [s for s in members if s["market_cap"] and _moved(s) is not None]
        moved = [s for s in members if _moved(s) is not None]
        if capped:
            cap = sum(s["market_cap"] for s in capped)
            change = sum(s["market_cap"] * _moved(s) for s in capped) / cap
            weighted = True
        elif moved:
            change = sum(_moved(s) for s in moved) / len(moved)
            weighted = False
        else:
            change, weighted = None, False
        out.append({
            "sector": name,
            "change_pct": None if change is None else round(change, 2),
            "weighted": weighted,
            "market_cap": round(sum(s["market_cap"] or 0 for s in members), 2),
            "count": len(members),
            **counts,
            "companies": sorted(
                ({"symbol": s["symbol"], "name": s["name"], "change_pct": _moved(s), "market_cap": s["market_cap"],
                  "in_kse100": bool(s["in_kse100"])} for s in members),
                key=lambda c: -(c["market_cap"] or 0)),
        })
    out.sort(key=lambda g: -g["market_cap"])
    known = [g for g in out if g["change_pct"] is not None and g["sector"] != UNKNOWN_SECTOR and g["count"] >= MIN_SECTOR_COMPANIES]
    sentences = []
    n = sum(totals.values())
    if n:
        sentences.append(insights.render("market_all_breadth", {"up": totals["up"], "down": totals["down"], "count": n}))
    if len(known) >= 2:
        best = max(known, key=lambda g: g["change_pct"])
        worst = min(known, key=lambda g: g["change_pct"])
        if best["change_pct"] >= FLAT:
            sentences.append(insights.render("sector_best", {"sector": best["sector"], "change_pct": best["change_pct"]}))
        if worst["change_pct"] <= -FLAT:
            sentences.append(insights.render("sector_worst", {"sector": worst["sector"], "change_pct": worst["change_pct"]}))
    return {"sectors": out, "totals": {**totals, "count": n}, "sentences": sentences}


# ------------------------------------------------------------------ KSE-100 movers
def movers(conn: sqlite3.Connection, n: int = MOVERS) -> dict:
    """The KSE-100 stocks that moved most today, by % and by index points. Facts only: a big move says nothing
    about what happens next."""
    members = [s for s in load_stocks(conn).values() if s["index_points"] is not None and _moved(s) is not None]

    def row(s: dict) -> dict:
        return {"symbol": s["symbol"], "name": s["name"], "change_pct": _moved(s), "index_points": s["index_points"],
                "price": s["price"]}

    risers = sorted((s for s in members if _moved(s) >= FLAT), key=lambda s: -_moved(s))[:n]
    fallers = sorted((s for s in members if _moved(s) <= -FLAT), key=lambda s: _moved(s))[:n]
    pushed_up = sorted((s for s in members if s["index_points"] > 0), key=lambda s: -s["index_points"])[:n]
    pulled_down = sorted((s for s in members if s["index_points"] < 0), key=lambda s: s["index_points"])[:n]
    return {"count": len(members), "risers": [row(s) for s in risers], "fallers": [row(s) for s in fallers],
            "pushed_up": [row(s) for s in pushed_up], "pulled_down": [row(s) for s in pulled_down]}


# ------------------------------------------------------------------ breadth over time
def breadth_history(conn: sqlite3.Connection, days: int, today: date) -> dict:
    """For each saved trading day: how many listed shares closed higher, lower or unchanged than on the trading day
    before. A share counts only when it has a saved close on BOTH days (a share that did not trade has no row in
    PSX's file, so it is simply not counted, never treated as unchanged)."""
    start = (today - timedelta(days=days)).isoformat()
    rows = conn.execute(
        "SELECT symbol, date, close, LAG(close) OVER w AS prev, LAG(date) OVER w AS prev_date "
        "FROM price_history WHERE symbol != 'KSE100' AND date >= ? AND date <= ? "
        "WINDOW w AS (PARTITION BY symbol ORDER BY date)",
        ((today - timedelta(days=days + 14)).isoformat(), today.isoformat())).fetchall()
    market_days = sorted({r["date"] for r in rows})
    previous = {d: market_days[i - 1] for i, d in enumerate(market_days) if i}
    per: dict[str, dict] = {}
    for r in rows:
        d = r["date"]
        if d < start or r["prev"] is None or r["prev_date"] != previous.get(d):
            continue
        b = per.setdefault(d, {"date": d, "up": 0, "down": 0, "flat": 0})
        diff = r["close"] - r["prev"]
        b["up" if diff > 0 else "down" if diff < 0 else "flat"] += 1
    points = []
    for d in sorted(per):
        b = per[d]
        moved = b["up"] + b["down"]
        b["up_share"] = round(100 * b["up"] / moved, 1) if moved else None
        points.append(b)
    shares = [p["up_share"] for p in points if p["up_share"] is not None]
    sentences = []
    if len(shares) >= 20:
        broad_up = sum(1 for v in shares if v >= 65)
        broad_down = sum(1 for v in shares if v <= 35)
        sentences.append(insights.render("breadth_history", {"days": len(shares), "broad_up": broad_up, "broad_down": broad_down}))
    return {"days": days, "points": points, "sentences": sentences}


# ------------------------------------------------------------------ the portfolio's year
def portfolio_calendar(conn: sqlite3.Connection, today: date, days: int = 365) -> dict:
    """The portfolio's % move on each saved trading day of the past year, for a calendar heatmap.

    Like the value line (history.portfolio_history) this prices TODAY's holdings at past closes, counting a lot
    only from its buy date. A day's move compares it with the trading day before, using only lots held on both
    days, so buying more shares never shows up as a "gain". A day is left out when any of those stocks has no
    saved close on either day."""
    start = (today - timedelta(days=days)).isoformat()
    lots = conn.execute("SELECT symbol, shares, buy_date FROM my_holdings WHERE deleted_at IS NULL").fetchall()
    out = {"days": [], "months": [], "summary": None, "sentences": [], "stocks": len({l["symbol"] for l in lots})}
    if not lots:
        return out
    market_days = [r[0] for r in conn.execute(
        "SELECT DISTINCT date FROM price_history WHERE symbol != 'KSE100' AND date >= ? AND date <= ? ORDER BY date",
        ((today - timedelta(days=days + 14)).isoformat(), today.isoformat()))]
    symbols = sorted({l["symbol"] for l in lots})
    closes: dict[str, dict[str, float]] = {s: {} for s in symbols}
    for s in symbols:
        for r in conn.execute("SELECT date, close FROM price_history WHERE symbol=? AND date >= ?", (s, market_days[0] if market_days else start)):
            closes[s][r["date"]] = r["close"]
    for d0, d1 in zip(market_days, market_days[1:]):
        if d1 < start:
            continue
        held = [l for l in lots if l["buy_date"] <= d0]
        if not held or any(d0 not in closes[l["symbol"]] or d1 not in closes[l["symbol"]] for l in held):
            continue
        before = sum(l["shares"] * closes[l["symbol"]][d0] for l in held)
        after = sum(l["shares"] * closes[l["symbol"]][d1] for l in held)
        if before <= 0:
            continue
        out["days"].append({"date": d1, "change_pct": round(100 * (after - before) / before, 2), "change": round(after - before, 2)})
    days_ = out["days"]
    if not days_:
        return out
    # months: daily moves compounded (a 1% rise then a 1% rise is +2.01%, not +2%)
    by_month: dict[str, list[float]] = defaultdict(list)
    for d in days_:
        by_month[d["date"][:7]].append(d["change_pct"])
    for m in sorted(by_month):
        growth = 1.0
        for v in by_month[m]:
            growth *= 1 + v / 100
        out["months"].append({"month": m, "change_pct": round(100 * (growth - 1), 2), "days": len(by_month[m])})
    # the longest run of rising days, counting only back-to-back trading days
    index_of = {d: i for i, d in enumerate(market_days)}
    best_run = run = 0
    run_end = best_end = None
    prev_i = None
    for d in days_:
        i = index_of[d["date"]]
        if d["change_pct"] > 0:
            run = run + 1 if prev_i is not None and i == prev_i + 1 and run else 1
            run_end = d["date"]
            if run > best_run:
                best_run, best_end = run, run_end
        else:
            run = 0
        prev_i = i
    best = max(days_, key=lambda d: d["change_pct"])
    worst = min(days_, key=lambda d: d["change_pct"])
    up = sum(1 for d in days_ if d["change_pct"] >= FLAT)
    down = sum(1 for d in days_ if d["change_pct"] <= -FLAT)
    out["summary"] = {"count": len(days_), "up": up, "down": down, "best": best, "worst": worst,
                      "longest_rise": best_run, "longest_rise_end": best_end}
    out["sentences"].append(insights.render("calendar_updown", {"count": len(days_), "up": up, "down": down}))
    if best["change_pct"] > 0:
        out["sentences"].append(insights.render("calendar_best", {"date": best["date"], "change_pct": best["change_pct"], "change": best["change"]}))
    if worst["change_pct"] < 0:
        out["sentences"].append(insights.render("calendar_worst", {"date": worst["date"], "change_pct": worst["change_pct"], "change": worst["change"]}))
    if best_run >= 2:
        out["sentences"].append(insights.render("calendar_streak", {"run": best_run, "end": best_end}))
    return out


# ------------------------------------------------------------------ 3D terrain
def terrain(conn: sqlite3.Connection) -> dict:
    """Every listed company with a known market value, grouped by sector, for the 3D market terrain: block height
    follows company size, colour follows today's move. Companies without a market value are counted, not drawn."""
    stocks = load_stocks(conn)
    sized = [s for s in stocks.values() if s["market_cap"] and s["market_cap"] > 0]
    groups: dict[str, list[dict]] = defaultdict(list)
    for s in sized:
        groups[s["sector"] or UNKNOWN_SECTOR].append({
            "symbol": s["symbol"], "name": s["name"], "market_cap": s["market_cap"], "change_pct": _moved(s),
            "in_kse100": bool(s["in_kse100"]),
        })
    sectors = [{"sector": k, "market_cap": round(sum(c["market_cap"] for c in v), 2),
                "companies": sorted(v, key=lambda c: -c["market_cap"])} for k, v in groups.items()]
    sectors.sort(key=lambda g: -g["market_cap"])
    return {"sectors": sectors, "drawn": len(sized), "left_out": len(stocks) - len(sized)}
