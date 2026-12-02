"""GET /api/briefing/today: the spoken briefing as sentences. Reads SQLite only."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query, Request

from ..deps import get_db, get_insights_cfg
from ..services import briefing as svc

router = APIRouter(prefix="/api", tags=["briefing"])


@router.get("/briefing/today")
def briefing_today(request: Request, length: Literal["short", "standard", "detailed"] = Query("standard"),
                   sensitivity: Literal["low", "normal", "high"] = Query("normal", description="Needs-attention sensitivity."),
                   conn=Depends(get_db), cfg=Depends(get_insights_cfg)):
    """Three sections (market, your portfolio, needs attention). Every sentence has `text` for the screen
    and `speech` for the voice, with the same numbers. States how old the prices are."""
    brief, source = svc.get_briefing(conn, cfg, request.app.state.calendar, length, sensitivity=sensitivity)
    return {**{k: v for k, v in brief.items() if k != "fingerprint"}, "source": source}
