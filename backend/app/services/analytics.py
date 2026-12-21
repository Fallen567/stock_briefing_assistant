"""The numbers behind the insights: market state, sector comparisons, portfolio, move attribution.

Pure computation over rows read from SQLite. No wording lives here (see insights.py) and nothing
here touches the network. Every threshold comes from config/insights.yaml.

Finance words, in plain language:
- Breadth: how many stocks rose versus fell. An index can rise because of a few giants while most
  stocks fall, so breadth shows whether a move was shared widely.
- Index points: the unit a stock-market index is quoted in (the KSE-100 trades around 177,000
  points). Each stock adds or removes some of those points each day, in proportion to its size.
- Beta: how strongly a stock follows the market. Beta 1 = moves one-for-one with the index,
  2 = twice as much. It is measured from saved history (history_metrics.beta); without enough shared
  days with the KSE-100 it is ASSUMED to be 1, and the explanation says so.
- Sector: a group of similar companies (banks, cement, oil...). Comparing a stock with the
  other companies in its sector says what is normal for that kind of business.
- Median: the middle value of a list (half above, half below). Unlike an average, one extreme
  value cannot drag it, which suits P/E ratios.
- Effective number of holdings: 1 / (sum of squared weights). Ten stocks of equal size give 10.
  One giant and nine tiny ones give a number close to 1: the portfolio is really one bet.
"""

from __future__ import annotations

import sqlite3
import statistics
from datetime import date, datetime, timedelta, timezone

from ..data.base import index_return_pct
from . import portfolio as portfolio_svc

UNKNOWN_SECTOR = "Unknown sector"

_STOCK_SQL = """
SELECT s.symbol, s.name, s.sector, s.in_kse100, s.shariah_compliant,
       q.price, q.change, q.change_pct, q.ldcp, q.volume, q.volume_fetched_at, q.circuit_low, q.circuit_high,
       q.index_points, q.index_weight_pct, q.ex_dividend, q.fetched_at, q.source, q.as_of,
       f.pe, f.eps, f.market_cap, f.wk52_low, f.wk52_high, f.dividend_yield, f.avg_volume_30d,
       f.year_change_pct, f.free_float_pct
FROM symbols s JOIN quotes q ON q.symbol = s.symbol LEFT JOIN fundamentals f ON f.symbol = s.symbol
WHERE q.price IS NOT NULL
"""


def prices_session(conn: sqlite3.Connection, cal, session: date | None) -> date | None:
    """The trading day the SAVED prices belong to. Normally that is the latest session, but if the app was off for a
    few days the newest prices are older: prices saved on Sat 29 Nov describe Fri 27 Nov, not today's session. Every
    "today" / "on 4 Dec" label uses this date, so old prices are never described as if they were from a later day."""
    newest = conn.execute("SELECT MAX(fetched_at) FROM quotes WHERE price IS NOT NULL").fetchone()[0]
    if newest is None or session is None:
        return session
    saved = datetime.fromisoformat(newest.replace("Z", "+00:00"))
    if saved.tzinfo is None:
        saved = saved.replace(tzinfo=timezone.utc)
    of_prices = cal.latest_session_date(saved)
    return min(session, of_prices) if of_prices else session


def load_stocks(conn: sqlite3.Connection) -> dict[str, dict]:
    """Every listed stock that has a price: {symbol: row as dict}."""
    return {r["symbol"]: dict(r) for r in conn.execute(_STOCK_SQL)}


# ------------------------------------------------------------------ market
def market_state(stocks: dict[str, dict], cfg: dict, index_close: dict | None = None) -> dict:
    """Facts about the KSE-100 today, rebuilt from its 100 stocks (the portal gives no index row).

    - points_change: the sum of every stock's index points.
    - change_pct: the index's % move, from the stocks' weights (see base.index_return_pct).
    - breadth: share of the 100 stocks that rose. >= 65% broad gains, <= 35% broad losses.
    - drivers: the stocks that moved the index most IN THE DIRECTION it moved.
    """
    members = [s for s in stocks.values() if s["index_points"] is not None]
    if not members:
        return {"available": False}
    mcfg = cfg["market"]
    points = round(sum(s["index_points"] for s in members), 2)
    pairs = [(s["index_weight_pct"], s["change_pct"]) for s in members
             if s["index_weight_pct"] is not None and s["change_pct"] is not None]
    move = index_return_pct(pairs)

    def moved(s: dict) -> float:
        return s["change"] if s["change"] is not None else (s["change_pct"] or 0.0)

    up = sum(1 for s in members if moved(s) > 0)
    down = sum(1 for s in members if moved(s) < 0)
    n = len(members)
    up_pct = 100 * up / n

    flat = abs(move) < mcfg["flat_move_pct"] if move is not None else points == 0
    if flat:
        direction = "flat"
    else:
        direction = "up" if (move if move is not None else points) > 0 else "down"

    if up_pct >= mcfg["breadth_broad_gain_pct"]:
        breadth = "broad_gains"
    elif up_pct <= mcfg["breadth_broad_loss_pct"]:
        breadth = "broad_losses"
    else:
        breadth = "mixed"
    # Index rose on a minority of rising stocks (or fell on a majority of rising ones): a few big names did it.
    narrow = (direction == "up" and up_pct < 50) or (direction == "down" and up_pct > 50)

    if direction == "up":
        ranked = sorted((s for s in members if s["index_points"] > 0), key=lambda s: -s["index_points"])
    elif direction == "down":
        ranked = sorted((s for s in members if s["index_points"] < 0), key=lambda s: s["index_points"])
    else:
        ranked = sorted(members, key=lambda s: -abs(s["index_points"]))
    drivers = [
        {"symbol": s["symbol"], "name": s["name"], "points": round(s["index_points"], 2), "change_pct": s["change_pct"]}
        for s in ranked[: int(mcfg["drivers"])]
    ]
    return {
        "available": True,
        "points_change": points,
        "change_pct": None if move is None else round(move, 4),
        "direction": direction,
        "count": n,
        "advancers": up,
        "decliners": down,
        "unchanged": n - up - down,
        "breadth_up_pct": round(up_pct, 1),
        "breadth": breadth,
        "narrow": narrow,
        "drivers": drivers,
        "index_level": index_close["close"] if index_close else None,
        "index_level_source": index_close["source"] if index_close else None,
        "as_of": max(s["fetched_at"] for s in members),
    }


def index_close_on(conn: sqlite3.Connection, day: date | None) -> dict | None:
    """The KSE-100 level we saved for `day`, if any."""
    if day is None:
        return None
    row = conn.execute("SELECT date, close, source FROM price_history WHERE symbol='KSE100' AND date=?",
                       (day.isoformat(),)).fetchone()
    return dict(row) if row else None


# ------------------------------------------------------------------ sector comparison
def peer_stats(stocks: dict[str, dict], symbol: str, min_peers: int) -> dict:
    """How the OTHER companies in this stock's sector look today. The stock itself is left out so a
    giant (OGDC is most of its sector's size) is not compared with itself.

    - pe_median: median P/E of peers that have a positive P/E.
    - yield_median: median dividend yield of peers that pay one.
    - avg_change_pct: today's average move of the peers, weighted by market value (so a tiny, rarely
      traded company counts for little).
    Each is None when fewer than `min_peers` companies back it up.
    """
    me = stocks.get(symbol)
    sector = me["sector"] if me else None
    out = {"sector": sector, "peers": 0, "pe_median": None, "pe_n": 0, "yield_median": None, "yield_n": 0,
           "avg_change_pct": None, "avg_n": 0}
    if not sector:
        return out
    peers = [s for s in stocks.values() if s["sector"] == sector and s["symbol"] != symbol]
    out["peers"] = len(peers)
    pes = [s["pe"] for s in peers if s["pe"] and s["pe"] > 0]
    yields = [s["dividend_yield"] for s in peers if s["dividend_yield"] and s["dividend_yield"] > 0]
    weighted = [(s["market_cap"], s["change_pct"]) for s in peers
                if s["market_cap"] and s["market_cap"] > 0 and s["change_pct"] is not None]
    out["pe_n"], out["yield_n"], out["avg_n"] = len(pes), len(yields), len(weighted)
    if len(pes) >= min_peers:
        out["pe_median"] = statistics.median(pes)
    if len(yields) >= min_peers:
        out["yield_median"] = statistics.median(yields)
    if len(weighted) >= min_peers:
        out["avg_change_pct"] = sum(c * r for c, r in weighted) / sum(c for c, _ in weighted)
    return out


# ------------------------------------------------------------------ move attribution
def attribution(stock_pct: float | None, market_pct: float | None, sector_avg_pct: float | None, beta: float = 1.0,
                beta_assumed: bool = True) -> dict | None:
    """Split a stock's move today into: the market's part, its sector's part, and what is left.

        market part   = beta x KSE-100 move
        sector part   = sector average move - market part   (the sector's move beyond the market's)
        specific part = stock move - market part - sector part

    The three always add up to the stock's move. When the sector can't be estimated (too few peers) the
    sector part is None and everything beyond the market is called specific.
    """
    if stock_pct is None or market_pct is None:
        return None
    market = beta * market_pct
    if sector_avg_pct is None:
        sector, specific = None, stock_pct - market
    else:
        sector = sector_avg_pct - market
        specific = stock_pct - market - sector
    parts = {"market": market, "sector": sector or 0.0, "company": specific}
    return {
        "stock_pct": stock_pct,
        "market_pct": market,
        "sector_pct": sector,
        "specific_pct": specific,
        "beta": beta,
        "beta_assumed": beta_assumed,
        "sector_avg_pct": sector_avg_pct,
        "dominant": max(parts, key=lambda k: abs(parts[k])),
    }


# ------------------------------------------------------------------ portfolio
def advanced_summary(pf: dict, history: dict | None, minimum: int) -> dict | None:
    """Today's percentage leaders differ from the biggest rupee contributions.
    Suppress portfolio-wide comparisons when even one holding lacks a price."""
    if not pf.get("positions") or pf["totals"]["missing_quotes"]:
        return None
    positions = pf["positions"]
    moves = [p["change_pct"] for p in positions]
    complete = all(move is not None for move in moves)

    def leaders(high: bool):
        if not complete:
            return None
        move = max(moves) if high else min(moves)
        if (high and move <= 0) or (not high and move >= 0):
            return None
        return {"symbols": sorted(p["symbol"] for p in positions if p["change_pct"] == move), "move": move}

    # Sigma is the spread of daily percentage changes, using today's share counts.
    return {
        "pl": pf["totals"]["pl"], "pl_pct": pf["totals"]["pl_pct"],
        "effective": pf["effective_holdings"], "count": pf["stock_count"],
        "sectors": [s["sector"] for s in pf["sectors"] if s["value"] == pf["largest_sector"]["value"]],
        "sector_pct": pf["largest_sector"]["weight_pct"],
        "rise": leaders(True), "fall": leaders(False), "moves_complete": complete,
        "swing": history["sigma"] if history else None,
        "days": history["n"] if history else None, "minimum": minimum,
    }


def daily_impact(pf: dict, preview: int) -> dict:
    """A small price move on many shares can matter more than a big move on a few."""
    stocks, sectors = [], {}
    partial = bool(pf.get("totals", {}).get("missing_quotes"))
    for p in pf["positions"]:
        if p["day_change"] is None:
            partial = True
            continue
        amount = round(p["day_change"], 2)
        stocks.append(dict(label=p["symbol"], amount=amount, shares=p["shares"],
                           move=p["change_pct"], weight=p["weight_pct"]))
        sector = p["sector"]
        sectors[sector] = sectors.get(sector, 0) + amount

    def ranked(rows):
        return sorted(rows, key=lambda r: (-abs(r["amount"]), r["label"]))

    return dict(stocks=ranked(stocks), partial=partial, preview=preview,
                sectors=ranked(dict(label=k, amount=round(v, 2)) for k, v in sectors.items()))


def portfolio_state(conn: sqlite3.Connection, index_change_pct: float | None) -> dict:
    """Value, day change, gain and how concentrated the portfolio is. Money figures come from
    portfolio.portfolio_view (lots without a price yet are left out and counted in missing_quotes)."""
    view = portfolio_svc.portfolio_view(conn)
    totals = view["totals"]
    priced = [l for l in view["holdings"] if l["value"] is not None]
    if not priced or not totals["value"]:
        return {"available": False, "has_sample": view["has_sample"], "totals": totals, "positions": []}

    by_symbol: dict[str, dict] = {}
    for lot in priced:
        p = by_symbol.setdefault(lot["symbol"], {
            "symbol": lot["symbol"], "name": lot["name"], "sector": lot["sector"] or UNKNOWN_SECTOR,
            "shares": 0.0, "cost": 0.0, "value": 0.0, "day_change": 0.0, "has_day": False, "pl": 0.0,
            "price": lot["price"], "change_pct": lot["change_pct"], "is_sample": lot["is_sample"],
        })
        p["shares"] += lot["shares"]
        p["cost"] += lot["cost"]
        p["value"] += lot["value"]
        p["pl"] += lot["pl"]
        if lot["day_change"] is not None:
            p["day_change"] += lot["day_change"]
            p["has_day"] = True
    total_value = sum(p["value"] for p in by_symbol.values())
    positions = sorted(by_symbol.values(), key=lambda p: -p["value"])
    for p in positions:
        p["weight_pct"] = 100 * p["value"] / total_value
        p["pl_pct"] = 100 * p["pl"] / p["cost"] if p["cost"] else None
        p["day_change"] = p["day_change"] if p["has_day"] else None
        del p["has_day"]

    sectors: dict[str, float] = {}
    for p in positions:
        sectors[p["sector"]] = sectors.get(p["sector"], 0.0) + p["value"]
    sector_rows = sorted(({"sector": k, "value": v, "weight_pct": 100 * v / total_value} for k, v in sectors.items()),
                         key=lambda r: -r["weight_pct"])
    effective = 1 / sum((p["value"] / total_value) ** 2 for p in positions)
    gap = None
    if totals["day_change_pct"] is not None and index_change_pct is not None:
        gap = totals["day_change_pct"] - index_change_pct
    return {
        "available": True,
        "has_sample": view["has_sample"],
        "totals": totals,
        "positions": positions,
        "sectors": sector_rows,
        "stock_count": len(positions),
        "largest_stock": positions[0],
        "largest_sector": sector_rows[0],
        "effective_holdings": effective,
        "vs_market_gap_pts": gap,
    }


# ------------------------------------------------------------------ saved price history
def history_status(conn: sqlite3.Connection, symbols: list[str], today: date, cfg: dict) -> dict[str, dict]:
    """Is there enough RECENT saved history to run the checks that compare today with the past?

    Usable = at least `min_history_days` rows AND the newest row is recent (stale data would give a wrong
    answer, so it does not count). Usable history has reason 'ok'; the rules then still check that enough
    back-to-back daily changes exist (history_metrics), and say so if not.
    """
    need = int(cfg["anomaly"]["min_history_days"])
    newest_ok = (today - timedelta(days=int(cfg["history"]["usable_max_gap_days"]))).isoformat()
    out = {}
    for s in symbols:
        row = conn.execute("SELECT COUNT(*) AS n, MAX(date) AS last FROM price_history WHERE symbol=?", (s,)).fetchone()
        days, last = row["n"], row["last"]
        if days == 0:
            reason = "none"
        elif days < need:
            reason = "few"
        elif last is None or last < newest_ok:
            reason = "stale"
        else:
            reason = "ok"
        out[s] = {"days": days, "last_date": last, "needed": need, "usable": reason == "ok", "reason": reason}
    return out


def save_analytics_snapshot(conn: sqlite3.Connection, day: date, attributions: dict[str, dict]) -> int:
    """Keep each held stock's move split for the day (a record for later trend work). Moves are stored
    as fractions (0.0035 = +0.35%). sigma / z stay empty until history-based checks exist."""
    def frac(v):
        return None if v is None else v / 100

    rows = [(day.isoformat(), sym, frac(a["stock_pct"]), a["beta"], frac(a["market_pct"]), frac(a["sector_pct"]),
             frac(a["specific_pct"])) for sym, a in attributions.items()]
    conn.executemany(
        "INSERT OR REPLACE INTO analytics_snapshot(date, symbol, ret, beta, market_part, sector_part, specific_part) "
        "VALUES (?,?,?,?,?,?,?)", rows)
    conn.commit()
    return len(rows)
