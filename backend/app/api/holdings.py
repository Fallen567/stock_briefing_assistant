"""Holdings, symbol search, CSV import and the sample portfolio. Reads and writes SQLite only."""

from __future__ import annotations

import sqlite3
from dataclasses import asdict
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field

from ..visitors import COOKIE
from ..settings import get_settings
from ..deps import get_db, request_sync, session_dates, today_pkt
from ..services import portfolio as svc

router = APIRouter(prefix="/api", tags=["holdings"])


class LotIn(BaseModel):
    symbol: str = Field(min_length=1, max_length=12)
    shares: float = Field(allow_inf_nan=False)
    buy_price: float = Field(allow_inf_nan=False)
    buy_date: date


class CsvImport(BaseModel):
    csv: str
    dry_run: bool = True


def _check(conn: sqlite3.Connection, lot: LotIn, today: date) -> str:
    symbol = lot.symbol.strip().upper()
    errors = svc.validate_lot(conn, symbol, lot.shares, lot.buy_price, lot.buy_date, today)
    if errors:
        raise HTTPException(422, detail={"message": "Please fix the highlighted fields.", "errors": errors})
    return symbol


@router.get("/symbols")
def symbols(q: str = Query("", max_length=60), limit: int = Query(10, ge=1, le=50), conn=Depends(get_db)):
    """Search by symbol or company name."""
    return {"results": svc.search_symbols(conn, q, limit)}


@router.get("/holdings")
def list_holdings(request: Request, conn=Depends(get_db)):
    """All lots and totals, plus the trading day the saved prices belong to (for the "Latest day" label)."""
    _, session = session_dates(request, conn)
    return {"public_portfolios": get_settings().public_portfolios, **svc.portfolio_view(conn), "session_date": session.isoformat() if session else None}


@router.post("/holdings", status_code=201)
def add_holding(lot: LotIn, request: Request, conn=Depends(get_db), today: date = Depends(today_pkt)):
    symbol = _check(conn, lot, today)
    lot_id = svc.add_lot(conn, symbol, lot.shares, lot.buy_price, lot.buy_date)
    return {"id": lot_id, "sync_requested": request_sync(request, [symbol])}


@router.put("/holdings/{lot_id}")
def edit_holding(lot_id: int, lot: LotIn, request: Request, conn=Depends(get_db), today: date = Depends(today_pkt)):
    symbol = _check(conn, lot, today)
    if not svc.update_lot(conn, lot_id, symbol, lot.shares, lot.buy_price, lot.buy_date):
        raise HTTPException(404, detail="That holding no longer exists. Refresh the page.")
    return {"id": lot_id, "sync_requested": request_sync(request, [symbol])}


@router.delete("/holdings/{lot_id}")
def remove_holding(lot_id: int, conn=Depends(get_db)):
    if not svc.delete_lot(conn, lot_id):
        raise HTTPException(404, detail="That holding no longer exists. Refresh the page.")
    return {"id": lot_id, "deleted": True}


@router.post("/holdings/{lot_id}/restore")
def undo_remove(lot_id: int, conn=Depends(get_db)):
    if not svc.restore_lot(conn, lot_id):
        raise HTTPException(404, detail="Nothing to restore: that holding wasn't deleted.")
    return {"id": lot_id, "restored": True}


@router.get("/holdings/template.csv")
def template():
    return Response(
        svc.csv_template(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="holdings-template.csv"'},
    )


@router.post("/holdings/import")
def import_csv(body: CsvImport, request: Request, conn=Depends(get_db), today: date = Depends(today_pkt)):
    """`dry_run=true` previews every row with its problems. `false` imports the valid rows."""
    try:
        rows = svc.parse_csv(conn, body.csv, today)
    except svc.CsvError as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    good = [r for r in rows if not r.errors]
    imported = 0
    synced = False
    if not body.dry_run:
        for r in good:
            svc.add_lot(conn, r.symbol, r.shares, r.buy_price, date.fromisoformat(r.buy_date), commit=False)
        conn.commit()
        imported = len(good)
        synced = request_sync(request, [r.symbol for r in good])
    return {
        "rows": [asdict(r) for r in rows],
        "valid": len(good),
        "invalid": len(rows) - len(good),
        "imported": imported,
        "sync_requested": synced,
    }


@router.post("/sample-portfolio", status_code=201)
def create_sample(request: Request, conn=Depends(get_db), today: date = Depends(today_pkt)):
    view = svc.portfolio_view(conn)
    if any(not x["is_sample"] for x in view["holdings"]):
        raise HTTPException(409, detail="You already have your own holdings. The sample is only for an empty portfolio.")
    try:
        ids = svc.create_sample(conn, today)
    except svc.SampleUnavailable as exc:
        raise HTTPException(409, detail=str(exc)) from exc
    symbols_added = [x["symbol"] for x in svc.portfolio_view(conn)["holdings"]]
    return {"ids": ids, "sync_requested": request_sync(request, symbols_added)}


@router.delete("/sample-portfolio")
def delete_sample(conn=Depends(get_db)):
    return {"removed": svc.remove_sample(conn)}


@router.delete("/visitor-portfolio")
def erase_visitor(response: Response, conn=Depends(get_db)):
    if not get_settings().public_portfolios:
        raise HTTPException(404)
    with conn:
        conn.execute("DELETE FROM holdings WHERE owner=portfolio_owner()")
        conn.execute("DELETE FROM visitors WHERE owner=portfolio_owner()")
    response.delete_cookie(COOKIE, secure=True, httponly=True, samesite="strict")
    return {"deleted": True}
