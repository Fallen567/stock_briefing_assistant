"""Phase 8: how the holdings move together (correlation) and how big their swings are (volatility vs return).

Only SAVED closes are used (PSX's daily market summary files, plus the app's own after-close snapshot). Nothing is filled in,
and nothing is drawn until there are enough paired daily changes (config: relations.min_paired_returns).
Below that the answer says "collecting (n of 60)" and carries NO number.

Finance words, in plain language:
- Daily change (return): today's close divided by the previous close, minus 1.
- Correlation (r): do two stocks rise and fall on the same days? It runs from -1 to +1.
  +1 = always together, 0 = no pattern, -1 = always opposite. It says nothing about size or about the future.
- Volatility: the "typical daily swing" = the standard deviation of the daily changes. A stock with
  1.5% volatility usually moves about 1.5% up or down in a day. It is NOT annualised here: that would
  magnify a short sample into a number that looks more certain than it is.
- Period change: the % change between the first and the last close of the period used.
"""

from __future__ import annotations

import math
import sqlite3
import statistics
from datetime import date, timedelta

from ..market_hours import MarketCalendar

BENCHMARK = "KSE100"


def _date(iso: str) -> str:  # "2026-12-02" -> "2 Dec 2026"
    d = date.fromisoformat(iso)
    return f"{d.day} {d:%b %Y}"


def _daily_changes(rows: list[tuple[str, float]], cal: MarketCalendar) -> dict[tuple[str, str], float]:
    """{(previous_date, date): change}, only where the two closes are from back-to-back trading days. If the app
    missed a day, Monday to Wednesday is a two-day move, so it is left out instead of being called a daily change.
    (A holiday missing from config/market.yaml looks like a missed day: one change is lost, nothing is wrong.)"""
    out: dict[tuple[str, str], float] = {}
    for (d0, c0), (d1, c1) in zip(rows, rows[1:]):
        if c0 and c0 > 0 and cal.previous_trading_day(date.fromisoformat(d1)) == date.fromisoformat(d0):
            out[(d0, d1)] = c1 / c0 - 1
    return out


def pearson(xs: list[float], ys: list[float]) -> float | None:
    """Correlation of two equally long lists, or None when either one never varies."""
    n = len(xs)
    if n < 3 or n != len(ys):
        return None
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    syy = sum((y - my) ** 2 for y in ys)
    if sxx <= 1e-18 or syy <= 1e-18:
        return None
    r = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / math.sqrt(sxx * syy)
    return max(-1.0, min(1.0, r))


def strength_word(r: float, cfg: dict) -> str:
    a = abs(r)
    s = cfg["relations"]["strength"]
    kind = ("very strongly" if a >= s["very_strong"] else "strongly" if a >= s["strong"]
            else "moderately" if a >= s["moderate"] else "only weakly")
    return f"{kind} {'together' if r >= 0 else 'in opposite directions'}"


def _load(conn: sqlite3.Connection, symbol: str, today: date) -> list[tuple[str, float]]:
    return [(r["date"], r["close"]) for r in conn.execute(
        "SELECT date, close FROM price_history WHERE symbol=? AND date<=? ORDER BY date", (symbol, today.isoformat()))]


def _held(conn: sqlite3.Connection) -> list[dict]:
    return [dict(r) for r in conn.execute(
        "SELECT h.symbol, COALESCE(s.name, h.symbol) AS name FROM my_holdings h LEFT JOIN symbols s ON s.symbol = h.symbol "
        "WHERE h.deleted_at IS NULL GROUP BY h.symbol ORDER BY h.symbol")]


def _pct(v: float) -> str:
    return "0.00%" if abs(v) < 0.005 else f"{'+' if v > 0 else '−'}{abs(v):.2f}%"


def _r(v: float) -> str:
    return f"{'+' if v > 0 else '−' if v < 0 else ''}{abs(v):.2f}"


def build_relations(conn: sqlite3.Connection, cfg: dict, cal: MarketCalendar, today: date) -> dict:
    rc = cfg["relations"]
    need, window = int(rc["min_paired_returns"]), int(rc["window_returns"])
    held = _held(conn)
    closes = {h["symbol"]: _load(conn, h["symbol"], today) for h in held}
    changes = {s: _daily_changes(rows, cal) for s, rows in closes.items()}
    labels = [h["symbol"] for h in held]

    # ---------------------------------------------------------------- correlation matrix
    matrix: list[list[dict]] = []
    pairs: list[dict] = []
    best_n = 0
    for a in labels:
        row = []
        for b in labels:
            if a == b:
                row.append({"a": a, "b": b, "r": 1.0, "n": None, "ready": True, "self": True})
                continue
            shared = sorted(set(changes[a]) & set(changes[b]))[-window:]  # same two dates in both: same interval
            n = len(shared)
            r = pearson([changes[a][k] for k in shared], [changes[b][k] for k in shared]) if n >= need else None
            cell = {"a": a, "b": b, "r": round(r, 2) if r is not None else None, "n": n, "ready": r is not None,
                    "self": False, "from": shared[0][0] if shared else None, "to": shared[-1][1] if shared else None}
            if n >= need and r is None:
                cell["note"] = "One of the two prices did not change at all, so no correlation can be worked out."
            row.append(cell)
            if a < b:
                pairs.append(cell)
                best_n = max(best_n, n)
        matrix.append(row)
    ready_pairs = [p for p in pairs if p["ready"]]
    if len(labels) < 2:
        state = "need_two"
    elif not ready_pairs:
        state = "collecting"
    elif len(ready_pairs) == len(pairs):
        state = "ok"
    else:
        state = "partial"
    summary, strongest = None, None
    if ready_pairs:
        hi = max(ready_pairs, key=lambda p: p["r"])
        lo = min(ready_pairs, key=lambda p: p["r"])
        avg = sum(p["r"] for p in ready_pairs) / len(ready_pairs)
        strongest = {"a": hi["a"], "b": hi["b"], "r": hi["r"], "words": strength_word(hi["r"], cfg)}
        summary = (f"Across {len(ready_pairs)} pair{'s' if len(ready_pairs) != 1 else ''} with enough saved days, the average "
                   f"correlation is {_r(avg)}. The pair that moved most alike is {hi['a']} and {hi['b']} ({_r(hi['r'])}); "
                   f"the pair that moved least alike is {lo['a']} and {lo['b']} ({_r(lo['r'])}). "
                   f"Based on the last {max(p['n'] for p in ready_pairs)} or fewer daily changes. Correlation describes the past, not the future.")
    heat = {"state": state, "labels": labels, "matrix": matrix, "min_required": need, "best_n": best_n,
            "pairs_ready": len(ready_pairs), "pairs_total": len(pairs), "summary": summary, "strongest": strongest}

    # ---------------------------------------------------------------- risk / return scatter
    def point(symbol: str, name: str, rows: list[tuple[str, float]]) -> dict:
        ch = _daily_changes(rows, cal)
        keys = sorted(ch)[-window:]
        n = len(keys)
        if n < need:
            return {"symbol": symbol, "name": name, "n": n, "ready": False}
        vals = [ch[k] for k in keys]
        by_date = dict(rows)
        base, last = by_date[keys[0][0]], by_date[keys[-1][1]]
        return {"symbol": symbol, "name": name, "n": n, "ready": True,
                "volatility_pct": round(100 * statistics.stdev(vals), 2),
                "return_pct": round(100 * (last / base - 1), 2),
                "from": keys[0][0], "to": keys[-1][1]}

    pts = [point(h["symbol"], h["name"], closes[h["symbol"]]) for h in held]
    ready_pts = [p for p in pts if p["ready"]]
    bench = None
    if held:
        b = point(BENCHMARK, "KSE-100 index", _load(conn, BENCHMARK, today))
        if b["ready"]:
            src = {r[0] for r in conn.execute("SELECT DISTINCT source FROM price_history WHERE symbol=?", (BENCHMARK,))}
            b["estimated"] = bool(src & {"estimated", "derived"})
            bench = b
    sc_summary = None
    if ready_pts:
        calm = min(ready_pts, key=lambda p: p["volatility_pct"])
        wild = max(ready_pts, key=lambda p: p["volatility_pct"])
        start = min(p["from"] for p in ready_pts)
        end = max(p["to"] for p in ready_pts)
        sc_summary = (f"Period: {_date(start)} to {_date(end)}, saved daily closes from PSX's market summary files (not annualised). "
                      f"The typical daily swing ranges from {calm['volatility_pct']:.2f}% ({calm['symbol']}) to "
                      f"{wild['volatility_pct']:.2f}% ({wild['symbol']}). "
                      f"The change over the period ranges from {_pct(min(p['return_pct'] for p in ready_pts))} to "
                      f"{_pct(max(p['return_pct'] for p in ready_pts))}. A past period does not predict the next one.")
    if not held:
        sstate = "empty"
    elif not ready_pts:
        sstate = "collecting"
    else:
        sstate = "ok" if len(ready_pts) == len(pts) else "partial"
    scatter = {"state": sstate, "points": ready_pts, "pending": [p for p in pts if not p["ready"]], "benchmark": bench,
               "min_required": need, "best_n": max([p["n"] for p in pts], default=0), "summary": sc_summary}
    return {"asof": today.isoformat(), "min_required": need, "window": window, "heatmap": heat, "scatter": scatter,
            "explain": {
                "correlation": "Correlation (r) shows whether two stocks tended to rise and fall on the same days. +1 means always together, 0 means no pattern, −1 means always opposite. It does not say how big the moves were.",
                "volatility": "Volatility here is the typical daily swing: how much the price usually moves up or down in one day, measured over the saved days shown. Higher means bigger day-to-day moves, in either direction. It is not a score of quality.",
                "period": "Period change is the change between the first and last saved close in the period. It is not annualised, because a short period would be stretched into a figure that looks more certain than it is.",
            }}


# ------------------------------------------------------------------ notices calendar
def month_bounds(month: str) -> tuple[date, date]:
    y, m = int(month[:4]), int(month[5:7])
    first = date(y, m, 1)
    nxt = date(y + (m == 12), 1 if m == 12 else m + 1, 1)
    return first, nxt - timedelta(days=1)


def notices_for_month(conn: sqlite3.Connection, cfg: dict, month: str) -> dict:
    """PSX notices published in `month` for the companies the user holds. The date is the day PSX PUBLISHED the
    notice, not the day of any meeting or payout the notice may mention."""
    from .insights import notice_label
    first, last = month_bounds(month)
    limit = int(cfg["calendar"]["max_notices"])
    rows = conn.execute(
        "SELECT a.symbol, a.date, a.title, a.url, a.kind, COALESCE(s.name, a.symbol) AS name FROM announcements a "
        "LEFT JOIN symbols s ON s.symbol=a.symbol "
        "WHERE a.symbol IN (SELECT symbol FROM my_holdings WHERE deleted_at IS NULL) AND a.date>=? AND a.date<=? "
        "ORDER BY a.date, a.symbol, a.id LIMIT ?", (first.isoformat(), last.isoformat(), limit)).fetchall()
    items = [{"symbol": r["symbol"], "name": r["name"], "date": r["date"], "title": r["title"], "url": r["url"],
              "label": notice_label(r["kind"], r["title"])} for r in rows]
    span = conn.execute(
        "SELECT MIN(date), MAX(date), COUNT(*) FROM announcements "
        "WHERE symbol IN (SELECT symbol FROM my_holdings WHERE deleted_at IS NULL)").fetchone()
    return {"month": month, "first": first.isoformat(), "last": last.isoformat(), "items": items,
            "held_count": conn.execute("SELECT COUNT(DISTINCT symbol) FROM my_holdings WHERE deleted_at IS NULL").fetchone()[0],
            "saved_total": span[2], "earliest": span[0], "latest": span[1],
            "note": "Dates are the days PSX published each notice. A notice may mention a meeting or payout on a later day; this app does not read that date."}
