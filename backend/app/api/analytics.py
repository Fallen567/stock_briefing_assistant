"""Read-only analytics endpoints. Computed from SQLite on request; nothing here contacts PSX."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from ..deps import get_db, get_insights_cfg, session_dates
from ..services import portfolio as pf_svc
from ..services import history as hist
from ..services import insights as engine

router = APIRouter(prefix="/api", tags=["analytics"])

Sensitivity = Literal["low", "normal", "high"]
_SENSITIVITY = Query("normal", description="How easily the unusual-move check fires: low, normal or high.")


def _report(request: Request, conn, cfg, sensitivity: str) -> dict:
    today, session = session_dates(request)
    return engine.build_report(conn, cfg, today=today, session=session, sensitivity=sensitivity)


@router.get("/market")
def market(request: Request, conn=Depends(get_db), cfg=Depends(get_insights_cfg)):
    """The KSE-100 today: points, % move, breadth, biggest contributors, plus plain-language insights."""
    report = _report(request, conn, cfg, "normal")
    return {"session_date": report["session_date"], **report["market"]}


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
    """One stock: quote, fundamentals explained in plain words, why it moved, notices, insights."""
    if not symbol.isalnum() or len(symbol) > 12:
        raise HTTPException(404, detail="That isn't a PSX symbol.")
    today, session = session_dates(request)
    view = engine.stock_view(conn, cfg, symbol, today=today, session=session, sensitivity=sensitivity)
    if view is None:
        raise HTTPException(404, detail=f"No price is stored for '{symbol.upper()}'. Pick a company from the search list.")
    return view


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
