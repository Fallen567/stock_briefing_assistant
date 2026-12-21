"""Holdings: validation, valuation, CSV import, symbol search and the sample portfolio.

Every number shown for a holding is computed here (never in the UI, never by a language model).

Finance words, in plain language:
- Lot: one purchase. Buying the same stock twice gives two lots with their own prices.
- Cost basis: what you paid (shares x buy price).
- Value: what the shares are worth now (shares x latest price).
- Unrealized profit/loss (P/L): value minus cost. "Unrealized" = you haven't sold, so it can change.
- Day change: how much the value moved since yesterday's close.
"""

from __future__ import annotations

import csv
import io
import sqlite3
from dataclasses import dataclass
from datetime import date, timedelta

from ..db import utc_now

MAX_SHARES = 1_000_000_000
MAX_PRICE = 10_000_000
EARLIEST_BUY_DATE = date(1990, 1, 1)

CSV_COLUMNS = ["symbol", "shares", "buy_price", "buy_date"]
CSV_MAX_CHARS = 200_000
CSV_MAX_ROWS = 500

# Eight large PSX companies from different sectors (PLAN 5e). Only the share counts are invented.
SAMPLE_HOLDINGS: list[tuple[str, int]] = [
    ("OGDC", 150), ("HBL", 120), ("LUCK", 80), ("ENGROH", 100),
    ("SYS", 200), ("MEBL", 60), ("HUBC", 150), ("FFC", 50),
]
SAMPLE_MIN_SYMBOLS = 4


# ------------------------------------------------------------------ validation
def validate_lot(
    conn: sqlite3.Connection, symbol: str, shares: float, buy_price: float, buy_date: date, today: date
) -> dict[str, str]:
    """Return {field: message}. Messages say what is wrong and how to fix it."""
    errors: dict[str, str] = {}
    if not conn.execute("SELECT 1 FROM symbols WHERE symbol = ?", (symbol,)).fetchone():
        errors["symbol"] = f"'{symbol}' isn't a listed PSX symbol. Pick a company from the search list."
    if not (0 < shares <= MAX_SHARES) or shares != int(shares):
        errors["shares"] = "Shares must be a whole number greater than 0."
    if not (0 < buy_price <= MAX_PRICE):
        errors["buy_price"] = "Buy price must be more than Rs 0 (per share)."
    if buy_date > today:
        errors["buy_date"] = "Buy date can't be in the future."
    elif buy_date < EARLIEST_BUY_DATE:
        errors["buy_date"] = "Buy date looks too old. Use a date from 1990 onwards."
    return errors


# ------------------------------------------------------------------ CRUD
def add_lot(
    conn: sqlite3.Connection, symbol: str, shares: float, buy_price: float, buy_date: date,
    is_sample: bool = False, price_basis: str = "user", commit: bool = True,
) -> int:
    cur = conn.execute(
        "INSERT INTO holdings(owner, symbol, shares, buy_price, buy_date, created_at, is_sample, price_basis) "
        "VALUES (portfolio_owner(),?,?,?,?,?,?,?)",
        (symbol, shares, buy_price, buy_date.isoformat(), utc_now(), int(is_sample), price_basis),
    )
    if commit:
        conn.commit()
    return int(cur.lastrowid)


def update_lot(conn: sqlite3.Connection, lot_id: int, symbol: str, shares: float, buy_price: float, buy_date: date) -> bool:
    """Editing a sample lot makes it the user's own (it is no longer a real-price sample)."""
    cur = conn.execute(
        "UPDATE holdings SET symbol=?, shares=?, buy_price=?, buy_date=?, is_sample=0, price_basis='user' "
        "WHERE owner=portfolio_owner() AND id=? AND deleted_at IS NULL",
        (symbol, shares, buy_price, buy_date.isoformat(), lot_id),
    )
    conn.commit()
    return cur.rowcount == 1


def delete_lot(conn: sqlite3.Connection, lot_id: int) -> bool:
    """Soft delete, so the Undo button can bring it back."""
    cur = conn.execute("UPDATE holdings SET deleted_at=? WHERE owner=portfolio_owner() AND id=? AND deleted_at IS NULL", (utc_now(), lot_id))
    conn.commit()
    return cur.rowcount == 1


def restore_lot(conn: sqlite3.Connection, lot_id: int) -> bool:
    cur = conn.execute("UPDATE holdings SET deleted_at=NULL WHERE owner=portfolio_owner() AND id=? AND deleted_at IS NOT NULL", (lot_id,))
    conn.commit()
    return cur.rowcount == 1


# ------------------------------------------------------------------ valuation
def _pct(part: float, whole: float) -> float | None:
    return round(100 * part / whole, 2) if whole else None


def _value_lot(row: sqlite3.Row) -> dict:
    cost = row["shares"] * row["buy_price"]
    price = row["price"]
    lot = {
        "id": row["id"], "symbol": row["symbol"], "name": row["name"] or row["symbol"], "sector": row["sector"],
        "shariah_compliant": bool(row["shariah_compliant"]), "shares": row["shares"],
        "buy_price": row["buy_price"], "buy_date": row["buy_date"], "is_sample": bool(row["is_sample"]),
        "price_basis": row["price_basis"], "cost": round(cost, 2), "price": price,
        "change": row["change"], "change_pct": row["change_pct"], "value": None, "day_change": None,
        "pl": None, "pl_pct": None,
    }
    if price is not None:
        value = row["shares"] * price
        lot["value"] = round(value, 2)
        lot["pl"] = round(value - cost, 2)
        lot["pl_pct"] = _pct(value - cost, cost)
        if row["change"] is not None:
            lot["day_change"] = round(row["shares"] * row["change"], 2)
    return lot


def portfolio_view(conn: sqlite3.Connection) -> dict:
    """All lots with their current values, plus totals. Lots without a price yet are listed but
    left out of the totals (and counted in `missing_quotes`) so totals are never half-invented."""
    rows = conn.execute(
        "SELECT h.id, h.symbol, h.shares, h.buy_price, h.buy_date, h.is_sample, h.price_basis, "
        "s.name, s.sector, s.shariah_compliant, q.price, q.change, q.change_pct "
        "FROM my_holdings h LEFT JOIN symbols s ON s.symbol = h.symbol LEFT JOIN quotes q ON q.symbol = h.symbol "
        "WHERE h.deleted_at IS NULL ORDER BY h.symbol, h.buy_date, h.id"
    ).fetchall()
    lots = [_value_lot(r) for r in rows]
    priced = [x for x in lots if x["value"] is not None]
    value = sum(x["value"] for x in priced)
    cost = sum(x["cost"] for x in priced)
    with_day = [x for x in priced if x["day_change"] is not None]
    day = sum(x["day_change"] for x in with_day)
    previous = sum(x["value"] for x in with_day) - day  # value at yesterday's close
    return {
        "holdings": lots,
        "totals": {
            "lots": len(lots),
            "stocks": len({x["symbol"] for x in lots}),
            "value": round(value, 2) if priced else None,
            "cost": round(cost, 2) if priced else None,
            "pl": round(value - cost, 2) if priced else None,
            "pl_pct": _pct(value - cost, cost),
            "day_change": round(day, 2) if with_day else None,
            "day_change_pct": _pct(day, previous) if with_day else None,
            "missing_quotes": len(lots) - len(priced),
        },
        "has_sample": any(x["is_sample"] for x in lots),
    }


# ------------------------------------------------------------------ symbol search
def ranked_symbols(conn: sqlite3.Connection, query: str) -> list[tuple[int, dict]]:
    """Every listing that matches `query`, as (rank, row), best first.

    rank 0 = the symbol is exactly the query, 1 = the symbol starts with it, 2 = the company name starts with
    it, 3 = every word typed starts some word of the name, 4 = the query appears somewhere inside the name.
    Within a rank the biggest companies (market value) come first. The Ask feature uses the rank to tell a
    clear match from a close call; search boxes just take the order.
    """
    q = " ".join(query.lower().split())
    if not q:
        return []
    tokens = q.split()
    scored = []
    for r in conn.execute(
        "SELECT s.symbol, s.name, s.sector, s.shariah_compliant, q.price, q.change_pct, f.market_cap "
        "FROM symbols s LEFT JOIN quotes q ON q.symbol = s.symbol "
        "LEFT JOIN fundamentals f ON f.symbol = s.symbol"
    ):
        symbol, name = r["symbol"].lower(), (r["name"] or "").lower()
        words = name.replace("(", " ").replace(")", " ").split()
        if symbol == q:
            rank = 0
        elif symbol.startswith(q):
            rank = 1
        elif name.startswith(q):
            rank = 2
        elif all(any(w.startswith(t) for w in words) for t in tokens):
            rank = 3
        elif q in name:
            rank = 4
        else:
            continue
        scored.append((rank, -(r["market_cap"] or 0), symbol, {
            "symbol": r["symbol"], "name": r["name"], "sector": r["sector"],
            "shariah_compliant": bool(r["shariah_compliant"]), "price": r["price"], "change_pct": r["change_pct"],
        }))
    return [(item[0], item[-1]) for item in sorted(scored, key=lambda x: x[:3])]


def search_symbols(conn: sqlite3.Connection, query: str, limit: int = 10) -> list[dict]:
    """Find a company by symbol OR name: "ogdc", "lucky cem", "meezan". Best matches first."""
    return [row for _, row in ranked_symbols(conn, query)[:limit]]


# ------------------------------------------------------------------ CSV import
class CsvError(ValueError):
    """The file as a whole can't be read (wrong columns, too big...)."""


@dataclass
class CsvRow:
    line: int
    symbol: str
    shares: float | None
    buy_price: float | None
    buy_date: str | None  # ISO
    errors: list[str]


def _csv_number(text: str) -> float | None:
    try:
        value = float(text.replace(",", "").strip())
    except ValueError:
        return None
    return value if value == value and abs(value) != float("inf") else None  # reject nan / inf


def _csv_date(text: str) -> date | None:
    """ISO (2025-01-31) or the day-first format common in Pakistan (31/01/2025)."""
    text = text.strip()
    try:
        return date.fromisoformat(text)
    except ValueError:
        pass
    for sep in ("/", "-"):
        parts = text.split(sep)
        if len(parts) == 3 and len(parts[2]) == 4:
            try:
                return date(int(parts[2]), int(parts[1]), int(parts[0]))
            except ValueError:
                return None
    return None


def parse_csv(conn: sqlite3.Connection, text: str, today: date) -> list[CsvRow]:
    """Check every row and report all problems, so the user can fix the file in one go."""
    if len(text) > CSV_MAX_CHARS:
        raise CsvError("The file is too large. A holdings list should be well under 200 KB.")
    reader = csv.reader(io.StringIO(text.lstrip("﻿")))
    try:
        records = [(n, r) for n, r in enumerate(reader, start=1) if any(c.strip() for c in r)]
    except csv.Error as exc:
        raise CsvError(f"This isn't a readable CSV file ({exc}).") from exc
    if not records:
        raise CsvError("The file is empty. Download the template to see the expected columns.")
    header = [c.strip().lower() for c in records[0][1]]
    missing = [c for c in CSV_COLUMNS if c not in header]
    if missing:
        raise CsvError(
            f"Missing column(s): {', '.join(missing)}. The first line must be: {','.join(CSV_COLUMNS)}"
        )
    if len(records) - 1 > CSV_MAX_ROWS:
        raise CsvError(f"Too many rows. The limit is {CSV_MAX_ROWS}.")
    index = {c: header.index(c) for c in CSV_COLUMNS}

    out: list[CsvRow] = []
    for line, record in records[1:]:
        cell = {c: (record[i].strip() if i < len(record) else "") for c, i in index.items()}
        symbol = cell["symbol"].upper()
        shares, price, when = _csv_number(cell["shares"]), _csv_number(cell["buy_price"]), _csv_date(cell["buy_date"])
        errors: list[str] = []
        if not symbol:
            errors.append("Symbol is empty.")
        if shares is None:
            errors.append("Shares isn't a number.")
        if price is None:
            errors.append("Buy price isn't a number.")
        if when is None:
            errors.append("Buy date must look like 2025-01-31 or 31/01/2025.")
        # Run the shared rules, skipping fields that already failed to parse.
        checks = validate_lot(conn, symbol, shares if shares is not None else 1,
                              price if price is not None else 1, when or today, today)
        if not symbol:
            checks.pop("symbol", None)
        errors += list(checks.values())
        out.append(CsvRow(line, symbol, shares, price, when.isoformat() if when else None, errors))
    if not out:
        raise CsvError("The file has a header but no holdings underneath it.")
    return out


def csv_template() -> str:
    return ",".join(CSV_COLUMNS) + "\r\nOGDC,100,250.00,2025-01-15\r\n"


# ------------------------------------------------------------------ sample portfolio
class SampleUnavailable(RuntimeError):
    pass


def _past_price(conn: sqlite3.Connection, symbol: str, target: date) -> tuple[float, date, str] | None:
    """A REAL past price for `symbol` around `target`, and where it came from:
    1. a stored daily close within 10 days before the target ('history'), else
    2. worked back from PSX's published 1-year price change ('year_change'):
       price a year ago = price now / (1 + change)."""
    row = conn.execute(
        "SELECT date, close FROM price_history WHERE symbol=? AND date<=? AND date>=? ORDER BY date DESC LIMIT 1",
        (symbol, target.isoformat(), (target - timedelta(days=10)).isoformat()),
    ).fetchone()
    if row:
        return round(row["close"], 2), date.fromisoformat(row["date"]), "history"
    row = conn.execute(
        "SELECT q.price, f.year_change_pct FROM quotes q JOIN fundamentals f ON f.symbol = q.symbol WHERE q.symbol=?",
        (symbol,),
    ).fetchone()
    if row and row["price"] and row["year_change_pct"] is not None and row["year_change_pct"] > -100:
        return round(row["price"] / (1 + row["year_change_pct"] / 100), 2), target, "year_change"
    return None


def create_sample(conn: sqlite3.Connection, today: date) -> list[int]:
    """Replace any previous sample lots with a fresh sample. Does not touch the user's own lots."""
    target = today - timedelta(days=365)
    plan = []
    for symbol, shares in SAMPLE_HOLDINGS:
        past = _past_price(conn, symbol, target)
        if past:
            plan.append((symbol, shares, *past))
    if len(plan) < SAMPLE_MIN_SYMBOLS:
        raise SampleUnavailable(
            "Market data hasn't loaded yet, so there are no real prices to build a sample from. "
            "Wait about a minute and try again."
        )
    conn.execute("UPDATE holdings SET deleted_at=? WHERE owner=portfolio_owner() AND is_sample=1 AND deleted_at IS NULL", (utc_now(),))
    ids = [
        add_lot(conn, symbol, shares, price, when, is_sample=True, price_basis=basis, commit=False)
        for symbol, shares, price, when, basis in plan
    ]
    conn.commit()
    return ids


def remove_sample(conn: sqlite3.Connection) -> int:
    cur = conn.execute("UPDATE holdings SET deleted_at=? WHERE owner=portfolio_owner() AND is_sample=1 AND deleted_at IS NULL", (utc_now(),))
    conn.commit()
    return cur.rowcount
