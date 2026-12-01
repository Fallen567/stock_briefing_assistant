"""Read-only analytics endpoints. Computed from SQLite on request; nothing here contacts PSX."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from ..deps import get_db, get_insights_cfg, session_dates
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
