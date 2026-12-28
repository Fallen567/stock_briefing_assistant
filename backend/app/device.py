"""Use a connection-private, memory-only portfolio alongside shared market tables."""
from datetime import date
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field, TypeAdapter

from .services.portfolio import MAX_PRICE, MAX_SHARES, EARLIEST_BUY_DATE


class DeviceLot(BaseModel):
    id: int = Field(gt=0, le=2**53-1)
    symbol: str = Field(pattern=r"^[A-Z0-9][A-Z0-9.\-]{0,11}$")
    shares: int = Field(gt=0, le=MAX_SHARES)
    buy_price: float = Field(gt=0, le=MAX_PRICE, allow_inf_nan=False)
    buy_date: date
    is_sample: bool
    price_basis: Literal["user", "history", "year_change"]
    deleted: bool = False


lots_adapter = TypeAdapter(list[DeviceLot])


def prepare(conn, lots, today):
    if (len(lots) > 510 or len({lot.id for lot in lots}) != len(lots)
            or any(not EARLIEST_BUY_DATE <= lot.buy_date <= today for lot in lots)):
        raise HTTPException(422, detail="Invalid portfolio dates, size or row identifiers.")
    conn.create_function("portfolio_owner", 0, lambda: "device")
    # Both names shadow the disk tables on this request's connection only.
    conn.execute("PRAGMA temp_store=MEMORY")
    conn.execute("""CREATE TEMP TABLE holdings(
        id INTEGER PRIMARY KEY, owner TEXT, symbol TEXT, shares INTEGER, buy_price REAL,
        buy_date TEXT, created_at TEXT, is_sample INTEGER, price_basis TEXT, deleted_at TEXT)""")
    conn.execute("CREATE TEMP VIEW my_holdings AS SELECT * FROM temp.holdings")
    conn.executemany("""INSERT INTO temp.holdings VALUES(?, 'device', ?, ?, ?, ?, '', ?, ?, ?)""",
                     [(r.id, r.symbol, r.shares, r.buy_price, r.buy_date.isoformat(),
                       r.is_sample, r.price_basis, "deleted" if r.deleted else None) for r in lots])
    conn.commit()


def changed(conn, result):
    if conn.execute("SELECT portfolio_owner()").fetchone()[0] == "device":
        rows = [dict(r) for r in conn.execute("""
            SELECT id,symbol,shares,buy_price,buy_date,is_sample,price_basis,
                   deleted_at IS NOT NULL AS deleted FROM temp.holdings ORDER BY id""")]
        if sum(not row["deleted"] for row in rows) > 500:
            raise HTTPException(422, detail="Up to 500 lots fit in a portfolio. No changes were saved.")
        result["deviceLots"] = rows
    return result
