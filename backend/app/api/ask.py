"""POST/GET /api/ask: one matcher for typed and spoken questions (see services/intents.py). SQLite only."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from ..deps import get_db, get_insights_cfg
from ..services import intents
from ..services.insights import language

router = APIRouter(prefix="/api", tags=["ask"])


class AskIn(BaseModel):
    q: str = Field(max_length=intents.MAX_QUERY, description="The question, typed or from speech recognition.")
    symbol: str | None = Field(None, max_length=12, description="A company the user already picked from the candidates.")
    context_symbol: str | None = Field(None, max_length=12, description='The stock page in view, for "tell me about this one".')
    sensitivity: Literal["low", "normal", "high"] = Field("normal", description="Needs-attention sensitivity from Settings.")
    lang: Literal["en", "ur"] = Field("en", description="Language of the answer: English or Urdu.")


def _answer(request: Request, conn, cfg, body: AskIn) -> dict:
    if not body.q.strip():
        raise HTTPException(422, detail="Type or say a question first.")
    with language(body.lang):
        return intents.answer(conn, cfg, request.app.state.calendar, body.q, symbol=body.symbol, context_symbol=body.context_symbol,
                               sensitivity=body.sensitivity)


@router.post("/ask")
def ask_post(body: AskIn, request: Request, conn=Depends(get_db), cfg=Depends(get_insights_cfg)):
    """Answer a question with facts only: intent, sentences (screen text + spoken form), a link, follow-ups,
    the matched symbol and, when a name fits several companies, the candidates to choose from."""
    return _answer(request, conn, cfg, body)


@router.get("/ask")
def ask_get(request: Request, q: str = Query(..., max_length=intents.MAX_QUERY), symbol: str | None = Query(None, max_length=12),
            sensitivity: Literal["low", "normal", "high"] = Query("normal"), lang: Literal["en", "ur"] = Query("en"),
            conn=Depends(get_db), cfg=Depends(get_insights_cfg)):
    """The same as POST, for quick checks from a browser address bar."""
    return _answer(request, conn, cfg, AskIn(q=q, symbol=symbol, sensitivity=sensitivity, lang=lang))
