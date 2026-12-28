"""Read-only analytics endpoints. Computed from SQLite on request; nothing here contacts PSX."""

from __future__ import annotations

import hashlib
import json
from typing import Literal

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request

from .. import storage
from ..services import analytics
from ..deps import get_db, get_insights_cfg, session_dates
from ..services import portfolio as pf_svc
from ..services import history as hist
from ..services import insights as engine
from ..services import market_view as mv
from ..services import relations as rel

router = APIRouter(prefix="/api", tags=["analytics"])

Sensitivity = Literal["low", "normal", "high"]
_SENSITIVITY = Query("normal", description="How easily the unusual-move check fires: low, normal or high.")


def _report(request: Request, conn, cfg, sensitivity: str) -> dict:
    today, session = session_dates(request, conn)
    return engine.build_report(conn, cfg, today=today, session=session, sensitivity=sensitivity)


@router.get("/market")
def market(request: Request, conn=Depends(get_db), cfg=Depends(get_insights_cfg)):
    """The KSE-100 today: points, % move, breadth, biggest contributors, plus plain-language insights."""
    report = _report(request, conn, cfg, "normal")
    return {"session_date": report["session_date"], **report["market"]}


def position_key(pf: dict) -> str:
    # Same total cost can conceal an entirely different collection of shares.
    # Ignore market prices and sorting by value so price movements never change the key.
    positions = sorted((p["symbol"], p["shares"], p["cost"], p["is_sample"]) for p in pf["positions"])
    return hashlib.sha256(json.dumps(positions).encode()).hexdigest()


@router.get("/overview")
def overview(request: Request, sensitivity: Sensitivity = _SENSITIVITY, conn=Depends(get_db), cfg=Depends(get_insights_cfg)):
    """What Home needs: headline numbers, up to three things that need attention, recent notices."""
    report = _report(request, conn, cfg, sensitivity)
    pf = report["portfolio"]["state"]
    totals = pf.get("totals", {})
    market_state = report["market"]["state"]
    return {
        "session_date": report["session_date"],
        "has_holdings": bool(pf.get("positions")),
        "position_key": position_key(pf),
        "kpis": {
            "value": totals.get("value"),
            "cost": totals.get("cost"),
            "day_change": totals.get("day_change"),
            "day_change_pct": totals.get("day_change_pct"),
            "pl": totals.get("pl"),
            "pl_pct": totals.get("pl_pct"),
            "index_change_pct": market_state.get("change_pct"),
            "vs_market_gap_pts": pf.get("vs_market_gap_pts"),
            "missing_quotes": totals.get("missing_quotes"),
            "has_sample": pf.get("has_sample", False),
        },
        "advanced": analytics.advanced_summary(pf, report["portfolio_history_stats"], cfg["anomaly"]["min_history_days"]),
        "impact": engine.impact_with_history(conn, pf, cfg, report["session_date"], sensitivity),
        "portfolio_insights": report["portfolio"]["insights"],
        "needs_attention": report["needs_attention"],
        "upcoming": report["upcoming"],
        "sensitivity": report["sensitivity"],
    }


@router.get("/insights")
def insights(request: Request, sensitivity: Sensitivity = _SENSITIVITY, conn=Depends(get_db), cfg=Depends(get_insights_cfg)):
    """Everything: market, portfolio, every held stock, and the ranked attention list."""
    return _report(request, conn, cfg, sensitivity)


@router.get("/stock/{symbol}")
def stock(symbol: str, request: Request, sensitivity: Sensitivity = _SENSITIVITY, conn=Depends(get_db),
          cfg=Depends(get_insights_cfg)):
    """One stock: quote, fundamentals explained in plain words, why it moved, notices, linked news, insights."""
    symbol = _symbol_or_404(symbol)
    today, session = session_dates(request, conn)
    view = engine.stock_view(conn, cfg, symbol, today=today, session=session, sensitivity=sensitivity)
    if view is None:
        listed = conn.execute("SELECT name FROM symbols WHERE symbol=?", (symbol,)).fetchone()
        if listed:
            raise HTTPException(404, detail={"message": f"{symbol} is a listed company, but no price is saved for it yet.",
                                             "code": "no_price", "name": listed["name"], "symbol": symbol})
        raise HTTPException(404, detail={"message": f"'{symbol}' is not a symbol on the PSX list this app has. Search by company name instead.",
                                         "code": "unknown_symbol", "symbol": symbol})
    view["news"] = storage.news_for_symbols(conn, [symbol], 6)
    return view


def _symbol_or_404(symbol: str) -> str:
    if not symbol.isalnum() or len(symbol) > 12:
        raise HTTPException(404, detail={"message": "That isn't a PSX symbol.", "code": "unknown_symbol", "symbol": symbol[:12]})
    return symbol.upper()


@router.get("/stock/{symbol}/chart")
def stock_chart(symbol: str, request: Request, range: Literal["1M", "3M", "6M", "1Y"] = Query("1M"),
                conn=Depends(get_db)):
    """The stock against the KSE-100, both rebased to 100, from SAVED closes only, with which ranges can be drawn."""
    symbol = _symbol_or_404(symbol)
    today, _ = session_dates(request)
    return hist.stock_vs_index(conn, symbol, range, today)


@router.get("/history")
def history(request: Request, symbols: str = Query(..., description="Comma-separated symbols, e.g. OGDC,HBL"),
            days: int = Query(30, ge=1, le=hist.MAX_DAYS), conn=Depends(get_db)):
    """Saved closing prices per symbol (oldest first), for sparklines. Reads the database only."""
    wanted = list(dict.fromkeys(x.strip().upper() for x in symbols.split(",") if x.strip()))
    if not wanted or len(wanted) > hist.MAX_SYMBOLS or not all(x.isalnum() and len(x) <= 12 for x in wanted):
        raise HTTPException(422, detail=f"Give 1 to {hist.MAX_SYMBOLS} PSX symbols, separated by commas.")
    today, _ = session_dates(request)
    return {"days": days, "series": hist.symbol_history(conn, wanted, days, today)}


@router.get("/history/portfolio")
def portfolio_history(request: Request, days: int = Query(30, ge=1, le=hist.MAX_DAYS), conn=Depends(get_db)):
    """What today's holdings were worth at each saved close (only days where every held stock has one)."""
    today, _ = session_dates(request)
    return {"days": days, **hist.portfolio_history(conn, days, today)}


@router.post("/overview/since")
def compare_visit(previous_value: float = Body(..., ge=0, allow_inf_nan=False),
                  previous_cost: float = Body(..., ge=0, allow_inf_nan=False), conn=Depends(get_db)):
    """Keep the earlier portfolio totals out of web server URL logs."""
    return since(previous_value, previous_cost, conn)


@router.get("/overview/since")
def since(previous_value: float = Query(..., ge=0, allow_inf_nan=False), previous_cost: float = Query(..., ge=0, allow_inf_nan=False),
          conn=Depends(get_db)):
    """How the portfolio's value changed since an earlier visit (the browser remembers that visit's value).

    `comparable` is False when the holdings changed in between (the amount paid differs), because the
    difference would then mostly be the user adding or removing shares, not the market moving."""
    totals = pf_svc.portfolio_view(conn)["totals"]
    value, cost = totals["value"], totals["cost"]
    if value is None or cost is None or previous_value <= 0:
        return {"comparable": False, "previous_value": previous_value, "value": value, "change": None, "change_pct": None}
    comparable = abs(cost - previous_cost) < 0.01
    change = round(value - previous_value, 2)
    return {
        "comparable": comparable,
        "previous_value": previous_value,
        "value": value,
        "change": change if comparable else None,
        "change_pct": round(100 * change / previous_value, 2) if comparable else None,
    }


@router.get("/analysis/relations")
def relations(request: Request, conn=Depends(get_db), cfg=Depends(get_insights_cfg)):
    """Correlation matrix and risk/return points for the holdings, from SAVED closes only. Below the minimum
    number of paired daily changes (config relations.min_paired_returns) the answer carries no numbers."""
    today, _ = session_dates(request)
    return rel.build_relations(conn, cfg, request.app.state.calendar, today)


@router.get("/calendar")
def notices_calendar(request: Request, month: str | None = Query(None, pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
                     conn=Depends(get_db), cfg=Depends(get_insights_cfg)):
    """PSX notices (results, board meeting, dividend, other) for held companies in one month, by PUBLICATION date."""
    today, _ = session_dates(request)
    return rel.notices_for_month(conn, cfg, month or today.strftime("%Y-%m"))


# ------------------------------------------------------------------ the whole market and the portfolio's year
@router.get("/market/sectors")
def market_sectors(conn=Depends(get_db)):
    """Every sector's move today (market-value-weighted), with its companies, and the up/down tally of all shares."""
    return mv.sectors_today(conn)


@router.get("/market/movers")
def market_movers(conn=Depends(get_db)):
    """The KSE-100 stocks that moved most today, by % and by index points. Facts, not a recommendation."""
    return mv.movers(conn)


@router.get("/market/breadth")
def market_breadth(request: Request, days: int = Query(365, ge=5, le=mv.MAX_BREADTH_DAYS), conn=Depends(get_db)):
    """How many listed shares rose and fell on each saved trading day."""
    today, _ = session_dates(request)
    return mv.breadth_history(conn, days, today)


@router.get("/history/portfolio/calendar")
def portfolio_calendar(request: Request, conn=Depends(get_db)):
    """The portfolio's % move on each saved trading day of the past year, plus best, worst and longest rise."""
    today, _ = session_dates(request)
    return mv.portfolio_calendar(conn, today)


@router.get("/market/terrain")
def market_terrain(conn=Depends(get_db)):
    """Companies with a known market value, by sector, for the 3D market terrain (height = size, colour = today's move)."""
    return mv.terrain(conn)
