"""Phase 4b numbers: how today compares with the past. Pure computation over SAVED closes in `price_history`.

No wording here (see insights.py) and no network. Every threshold comes from config/insights.yaml.

Finance ideas, in plain words:
- Daily change (return): today's close / the previous trading day's close - 1. Only back-to-back trading days
  count: if a day is missing, Monday to Wednesday is a two-day move and would look like one big day, so it is
  left out. Nothing is filled in.
- Typical daily move (volatility): the standard deviation of recent daily changes. About two days in three
  move less than this, so it is the stock's own "normal size" of move.
- z-score: today's change divided by the typical daily move. z = 2 means "twice as big as usual". Beyond 2 (the
  default) is rare for that stock: about 1 trading day in 20 if moves were bell-shaped. The user picks 2.5 / 2 /
  1.5 in Settings (sensitivity).
- Streak: how many trading days in a row the close rose (or fell).
- Beta: how strongly a stock follows the KSE-100. It is the slope of "stock change" against "index change"
  over the same days: covariance / variance of the index. Beta 1.3 = when the index moved 1%, the stock moved
  about 1.3% on average. It describes the past, not the future.
- Moving average: the average close over the last N saved days. Above its 20- and 50-day averages (and the
  20 above the 50) is the usual plain-language test for "has been rising over recent weeks".
- Correlation: how often two stocks' daily changes go the same way, from -1 to +1.
"""

from __future__ import annotations

import sqlite3
import statistics
from datetime import date, timedelta
from functools import lru_cache

from ..market_hours import MarketCalendar
from ..settings import load_market_config

BENCHMARK = "KSE100"


@lru_cache
def default_calendar() -> MarketCalendar:
    """The same trading calendar the scheduler uses (config/market.yaml). Only its weekdays and holidays are
    used here, to tell back-to-back trading days from gaps."""
    return MarketCalendar(load_market_config())


# ------------------------------------------------------------------ reading saved closes
def closes(conn: sqlite3.Connection, symbol: str, until: date, *, inclusive: bool = False) -> list[tuple[str, float]]:
    """[(iso date, close)] oldest first, before `until` (or up to and including it)."""
    op = "<=" if inclusive else "<"
    return [(r[0], r[1]) for r in conn.execute(
        f"SELECT date, close FROM price_history WHERE symbol=? AND date {op} ? AND close > 0 ORDER BY date",
        (symbol, until.isoformat()))]


def volumes(conn: sqlite3.Connection, symbol: str, until: date) -> list[int]:
    """Saved daily volumes before `until`, oldest first (days without a volume are skipped)."""
    return [r[0] for r in conn.execute(
        "SELECT volume FROM price_history WHERE symbol=? AND date < ? AND volume IS NOT NULL AND volume > 0 ORDER BY date",
        (symbol, until.isoformat()))]


def daily_changes(rows: list[tuple[str, float]], cal: MarketCalendar) -> dict[tuple[str, str], float]:
    """{(previous day, day): change in %} for back-to-back trading days only."""
    out: dict[tuple[str, str], float] = {}
    for (d0, c0), (d1, c1) in zip(rows, rows[1:]):
        if c0 > 0 and cal.previous_trading_day(date.fromisoformat(d1)) == date.fromisoformat(d0):
            out[(d0, d1)] = 100 * (c1 / c0 - 1)
    return out


def _sd(xs: list[float]) -> float | None:
    return statistics.stdev(xs) if len(xs) >= 2 else None


# ------------------------------------------------------------------ one stock
def z_score(today_pct: float | None, past: list[float], window: int, minimum: int) -> dict:
    """Today's change against the typical daily move of the last `window` changes (today never counts in its own
    'normal'). {'n', 'sigma', 'z'}; sigma and z are None when fewer than `minimum` changes exist."""
    recent = past[-window:]
    sigma = _sd(recent) if len(recent) >= minimum else None
    z = today_pct / sigma if sigma and today_pct is not None else None
    return {"n": len(recent), "sigma": sigma, "z": z}


def streak(rows: list[tuple[str, float]], cal: MarketCalendar) -> dict:
    """Trading days in a row with a rise (or a fall), counted back from the newest close. A missing day or an
    unchanged close ends the streak: a streak is never claimed across days we do not have."""
    changes = daily_changes(rows, cal)
    days, direction, start = 0, None, None
    if not rows or not any(d1 == rows[-1][0] for _, d1 in changes):
        return {"days": 0, "direction": None, "since": None}  # the newest close has no back-to-back neighbour
    for (d0, d1) in sorted(changes, key=lambda k: k[1], reverse=True):
        if start is not None and d1 != start:
            break  # a gap: the run stops here
        c = changes[(d0, d1)]
        sign = "up" if c > 0 else "down" if c < 0 else None
        if sign is None or (direction and sign != direction):
            break
        direction, days, start = sign, days + 1, d0
    return {"days": days, "direction": direction, "since": start}


def beta(stock: dict[tuple[str, str], float], index: dict[tuple[str, str], float], days: int, fallback: int) -> dict:
    """Slope of stock change on index change over the most recent shared days (at most `days`, at least
    `fallback`). {'beta', 'n'}; beta None when there are too few shared days or the index never moved."""
    shared = sorted(set(stock) & set(index), key=lambda k: k[1])[-days:]
    if len(shared) < fallback:
        return {"beta": None, "n": len(shared)}
    xs = [index[k] for k in shared]
    ys = [stock[k] for k in shared]
    mx, my = statistics.fmean(xs), statistics.fmean(ys)
    var = sum((x - mx) ** 2 for x in xs)
    if var == 0:
        return {"beta": None, "n": len(shared)}
    cov = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    return {"beta": cov / var, "n": len(shared)}


def recent_pattern(rows: list[tuple[str, float]], changes: dict, session: date, cfg: dict,
                   cal: MarketCalendar) -> dict | None:
    """Use a continuous run of completed sessions. A missing close breaks the run."""
    short = int(cfg["holding"]["pattern_short_days"])
    long = int(cfg["holding"]["pattern_long_days"])
    window = int(cfg["anomaly"]["window_days"])
    if not rows or rows[-1][0] != cal.previous_trading_day(session).isoformat():
        return None
    returns = []
    for i in range(len(rows) - 1, 0, -1):
        pair = (rows[i - 1][0], rows[i][0])
        if pair not in changes:
            break
        returns.append(changes[pair])
        if len(returns) >= max(long * 2, long + window):
            break
    if len(returns) < short:
        return None
    returns.reverse()
    last = rows[-1][1]
    result = dict(end=rows[-1][0], start=rows[-short-1][0], short=short, long=long,
                  short_pct=100 * (last / rows[-short-1][1] - 1), long_pct=None,
                  peak_pct=None, up=None, recent_sd=None, prior_sd=None, scores=None)
    if len(returns) < long:
        return result
    # The opening reference close precedes the first of the long window's daily changes.
    peak = max(price for _, price in rows[-long:])
    result.update(start=rows[-long-1][0], long_pct=100 * (last / rows[-long-1][1] - 1),
                  peak_pct=100 * (last / peak - 1), up=sum(r > 0 for r in returns[-long:]),
                  recent_sd=_sd(returns[-long:]))
    if len(returns) >= 2 * long:
        result["prior_sd"] = _sd(returns[-2 * long:-long])
    if len(returns) >= long + window:
        # Each move is compared only with days already known before that move.
        scores = []
        for i in range(len(returns) - long, len(returns)):
            sigma = _sd(returns[i-window:i])
            if not sigma:
                break
            scores.append(abs(returns[i]) / sigma)
        if len(scores) == long:
            result["scores"] = scores
    return result


def stock_metrics(conn: sqlite3.Connection, cfg: dict, symbol: str, *, session: date, quote: dict,
                  index_changes: dict[tuple[str, str], float] | None, cal: MarketCalendar | None = None) -> dict:
    """Everything the per-stock history rules need. `quote` is today's row from analytics.load_stocks (price,
    change_pct, volume). Today's close comes from the quote, the past from saved closes before `session`."""
    cal = cal or default_calendar()
    acfg, hcfg, pcfg = cfg["anomaly"], cfg["holding"], cfg["portfolio"]
    past = closes(conn, symbol, session)
    changes = daily_changes(past, cal)
    ordered = [changes[k] for k in sorted(changes, key=lambda k: k[1])]
    z = z_score(quote.get("change_pct"), ordered, int(acfg["window_days"]), int(acfg["min_history_days"]))
    with_today = past + ([(session.isoformat(), quote["price"])] if quote.get("price") else [])
    vols = volumes(conn, symbol, session)[-int(hcfg["volume_avg_days"]):]
    vol_avg = statistics.fmean(vols) if len(vols) >= int(hcfg["volume_avg_days"]) else None
    b = beta(changes, index_changes or {}, int(pcfg["beta_days"]), int(pcfg["beta_fallback_days"]))
    return {"changes": changes, "z": z, "streak": streak(with_today, cal),
            "volume_avg": vol_avg, "volume_days": len(vols), "beta": b["beta"], "beta_n": b["n"]}


def index_changes(conn: sqlite3.Connection, session: date, cal: MarketCalendar | None = None) -> dict[tuple[str, str], float]:
    return daily_changes(closes(conn, BENCHMARK, session), cal or default_calendar())


# ------------------------------------------------------------------ the KSE-100
def market_metrics(conn: sqlite3.Connection, cfg: dict, *, session: date, today_pct: float | None,
                   cal: MarketCalendar | None = None) -> dict:
    """Strength of today's index move, the trend, how jumpy the market has been and the distance from the
    52-week high. Each part is None when the saved index history cannot support it."""
    cal = cal or default_calendar()
    acfg, mcfg = cfg["anomaly"], cfg["market"]
    usable_gap = int(cfg["history"]["usable_max_gap_days"])
    past = closes(conn, BENCHMARK, session)
    changes = daily_changes(past, cal)
    ordered = [changes[k] for k in sorted(changes, key=lambda k: k[1])]
    out: dict = {"z": z_score(today_pct, ordered, int(acfg["window_days"]), int(acfg["min_history_days"])),
                 "trend": None, "volatility": None, "peak": None}

    levels = closes(conn, BENCHMARK, session, inclusive=True)
    if not levels or date.fromisoformat(levels[-1][0]) < session - timedelta(days=usable_gap):
        return out  # the newest saved level is too old to describe "now"
    last_day, last = levels[-1]

    short, long_ = (int(d) for d in mcfg["trend_ma_days"])
    if len(levels) >= long_:
        ma_s = statistics.fmean(c for _, c in levels[-short:])
        ma_l = statistics.fmean(c for _, c in levels[-long_:])
        month_ago = [c for d, c in levels if d <= (date.fromisoformat(last_day) - timedelta(days=30)).isoformat()]
        month = 100 * (last / month_ago[-1] - 1) if month_ago else None
        state = ("rising" if last > ma_s and last > ma_l and ma_s > ma_l
                 else "falling" if last < ma_s and last < ma_l else "sideways")
        out["trend"] = {"state": state, "ma_short": ma_s, "ma_long": ma_l, "short_days": short, "long_days": long_,
                        "month_pct": month, "level": last, "date": last_day}

    vcfg = mcfg["volatility"]
    recent_n, base_n = int(vcfg["recent_days"]), int(vcfg["baseline_days"])
    if len(ordered) >= max(recent_n * 3, base_n // 2):  # at least half a year of daily changes for the baseline
        window = ordered[-base_n:]
        rolling = [statistics.stdev(window[i - recent_n:i]) for i in range(recent_n, len(window) + 1)]
        recent = statistics.stdev(ordered[-recent_n:])
        usual = statistics.median(rolling)
        if usual > 0:
            ratio = recent / usual
            state = "jumpy" if ratio >= vcfg["jumpy_ratio"] else "calm" if ratio <= vcfg["calm_ratio"] else "usual"
            out["volatility"] = {"state": state, "ratio": ratio, "recent": recent, "usual": usual,
                                 "recent_days": recent_n, "baseline_n": len(window)}

    year_start = (date.fromisoformat(last_day) - timedelta(days=365)).isoformat()
    year = [(d, c) for d, c in levels if d >= year_start]
    if levels[0][0] <= (date.fromisoformat(last_day) - timedelta(days=300)).isoformat() and year:
        high_day, high = max(year, key=lambda r: r[1])
        out["peak"] = {"high": high, "high_date": high_day, "level": last,
                       "below_pct": 100 * (high - last) / high if high else 0.0}
    return out


# ------------------------------------------------------------------ the portfolio
def portfolio_metrics(conn: sqlite3.Connection, cfg: dict, *, session: date, positions: list[dict],
                      today_pct: float | None, betas: dict[str, float | None], cal: MarketCalendar | None = None) -> dict:
    """Unusual portfolio day (today's change against the typical daily change of TODAY's holdings on past
    prices), portfolio beta (value-weighted average of the holdings' betas) and how much the holdings move
    together (average pairwise correlation)."""
    from .relations import pearson  # the same correlation the Relationships tab shows

    cal = cal or default_calendar()
    acfg, pcfg, rcfg = cfg["anomaly"], cfg["portfolio"], cfg["relations"]
    shares = {p["symbol"]: p["shares"] for p in positions}
    per = {s: dict(closes(conn, s, session)) for s in shares}
    days = sorted(set.intersection(*(set(v) for v in per.values()))) if per else []
    value = [(d, sum(shares[s] * per[s][d] for s in shares)) for d in days]  # only days where every holding has a close
    changes = daily_changes(value, cal)
    ordered = [changes[k] for k in sorted(changes, key=lambda k: k[1])]
    z = z_score(today_pct, ordered, int(acfg["window_days"]), int(acfg["min_history_days"]))

    total = sum(p["value"] for p in positions) or 1.0
    with_beta = [(p["value"] / total, betas.get(p["symbol"])) for p in positions if betas.get(p["symbol"]) is not None]
    covered = sum(w for w, _ in with_beta)
    pf_beta = sum(w * b for w, b in with_beta) / covered if with_beta and covered >= 0.8 else None

    stock_changes = {s: daily_changes(sorted(per[s].items()), cal) for s in shares}
    pairs = []
    syms = sorted(shares)
    for i, a in enumerate(syms):
        for b in syms[i + 1:]:
            shared = sorted(set(stock_changes[a]) & set(stock_changes[b]), key=lambda k: k[1])[-int(rcfg["window_returns"]):]
            if len(shared) >= int(rcfg["min_paired_returns"]):
                r = pearson([stock_changes[a][k] for k in shared], [stock_changes[b][k] for k in shared])
                if r is not None:
                    pairs.append({"a": a, "b": b, "r": r, "n": len(shared)})
    all_pairs = len(syms) * (len(syms) - 1) // 2
    together = None
    if pairs and len(pairs) == all_pairs:  # an average over only some pairs would describe a different portfolio
        together = {"average": statistics.fmean(p["r"] for p in pairs), "pairs": pairs,
                    "close": sorted((p for p in pairs if p["r"] > pcfg["correlation_pair"]), key=lambda p: -p["r"]),
                    "n": min(p["n"] for p in pairs)}
    return {"z": z, "beta": pf_beta, "beta_coverage": covered, "together": together}
