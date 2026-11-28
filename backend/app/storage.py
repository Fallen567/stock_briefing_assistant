"""Read/write helpers between the Phase 1 data objects and SQLite.

Writers are called by the scheduler jobs. Readers are called by API routes and analytics.
Every writer is an upsert, so re-running a job is always safe.
"""

from __future__ import annotations

import sqlite3

import pandas as pd

from .data.base import Announcement, CompanyPage, IndexSnapshot, ScreenerRow
from .db import utc_now

MIN_HISTORY_DAYS = 60  # z-scores need about 60 trading days (PLAN.md section 4)


# ---------------------------------------------------------------- symbols & quotes
def upsert_index_snapshot(conn: sqlite3.Connection, snap: IndexSnapshot) -> int:
    """Save the KSE-100 table: symbols (flagged in_kse100), quotes, and the market-wide snapshot."""
    now = utc_now()
    for c in snap.constituents:
        conn.execute(
            "INSERT INTO symbols(symbol, name, in_kse100, updated_at) VALUES (?,?,1,?) "
            "ON CONFLICT(symbol) DO UPDATE SET name=excluded.name, in_kse100=1, updated_at=excluded.updated_at",
            (c.symbol, c.name, now),
        )
        # Don't overwrite a richer 'company' quote (has circuit limits) with a thinner index row's
        # missing fields: keep existing circuit limits via COALESCE.
        conn.execute(
            "INSERT INTO quotes(symbol, price, change, change_pct, volume, ldcp, ex_dividend, fetched_at, source) "
            "VALUES (?,?,?,?,?,?,?,?,'index') "
            "ON CONFLICT(symbol) DO UPDATE SET price=excluded.price, change=excluded.change, "
            "change_pct=excluded.change_pct, volume=excluded.volume, ldcp=excluded.ldcp, "
            "ex_dividend=excluded.ex_dividend, fetched_at=excluded.fetched_at, source='index'",
            (c.symbol, c.price, c.change, c.change_pct, c.volume, c.ldcp, int(c.ex_dividend), now),
        )
    conn.execute(
        "INSERT OR REPLACE INTO market_snapshot VALUES (?,?,?,?,?,?)",
        (now, snap.points_change, snap.advancers, snap.decliners, snap.unchanged, snap.breadth_up_pct),
    )
    conn.commit()
    return len(snap.constituents)


def upsert_screener(conn: sqlite3.Connection, rows: list[ScreenerRow]) -> int:
    """Save every listing: symbol list, sectors, KMI-30 flag, quote, P/E, dividend yield.

    The screener gives price and % change only, so yesterday's close and the Rs change are worked
    back from them. A quote read from the KSE-100 table or a company page in the last 10 minutes
    is more precise, so it is not overwritten.
    """
    now = utc_now()
    for r in rows:
        conn.execute(
            "INSERT INTO symbols(symbol, name, sector, in_kse100, shariah_compliant, listed_in, updated_at) "
            "VALUES (?,?,?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET name=excluded.name, "
            "sector=COALESCE(excluded.sector, sector), in_kse100=excluded.in_kse100, "
            "shariah_compliant=excluded.shariah_compliant, listed_in=excluded.listed_in, updated_at=excluded.updated_at",
            (r.symbol, r.name, r.sector, int("KSE100" in r.listed_in), int("KMI30" in r.listed_in),
             ",".join(r.listed_in), now),
        )
        ldcp = change = None
        if r.change_pct is not None and r.change_pct > -100:
            ldcp = round(r.price / (1 + r.change_pct / 100), 2)
            change = round(r.price - ldcp, 2)
        conn.execute(
            "INSERT INTO quotes(symbol, price, change, change_pct, ldcp, ex_dividend, fetched_at, source) "
            "VALUES (?,?,?,?,?,?,?,'screener') ON CONFLICT(symbol) DO UPDATE SET price=excluded.price, "
            "change=excluded.change, change_pct=excluded.change_pct, ldcp=excluded.ldcp, "
            "ex_dividend=excluded.ex_dividend, fetched_at=excluded.fetched_at, source='screener' "
            "WHERE quotes.source = 'screener' OR julianday(excluded.fetched_at) - julianday(quotes.fetched_at) > ?",
            (r.symbol, r.price, change, r.change_pct, ldcp, int(r.ex_dividend), now, 10 / (24 * 60)),
        )
        conn.execute(
            "INSERT INTO fundamentals(symbol, pe, market_cap, dividend_yield, year_change_pct, fetched_at) "
            "VALUES (?,?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET pe=excluded.pe, market_cap=excluded.market_cap, "
            "dividend_yield=excluded.dividend_yield, year_change_pct=excluded.year_change_pct, "
            "fetched_at=excluded.fetched_at",
            (r.symbol, r.pe_ttm, r.market_cap, r.dividend_yield, r.year_change_pct, now),
        )
    conn.commit()
    return len(rows)


def upsert_company_page(conn: sqlite3.Connection, page: CompanyPage) -> None:
    """Save one company page: symbol profile, quote (with circuit limits), fundamentals, announcements."""
    now = utc_now()
    conn.execute(
        "INSERT INTO symbols(symbol, name, sector, updated_at) VALUES (?,?,?,?) "
        "ON CONFLICT(symbol) DO UPDATE SET name=excluded.name, sector=COALESCE(excluded.sector, sector), "
        "updated_at=excluded.updated_at",
        (page.symbol, page.name, page.sector, now),
    )
    conn.execute(
        "INSERT INTO quotes(symbol, price, change, change_pct, volume, ldcp, circuit_low, circuit_high, "
        "ex_dividend, as_of, fetched_at, source) VALUES (?,?,?,?,?,?,?,?,?,?,?,'company') "
        "ON CONFLICT(symbol) DO UPDATE SET price=excluded.price, change=excluded.change, "
        "change_pct=excluded.change_pct, volume=excluded.volume, ldcp=excluded.ldcp, "
        "circuit_low=excluded.circuit_low, circuit_high=excluded.circuit_high, "
        "ex_dividend=excluded.ex_dividend, as_of=excluded.as_of, fetched_at=excluded.fetched_at, source='company'",
        (
            page.symbol, page.price, page.change, page.change_pct, page.volume, page.ldcp,
            page.circuit_low, page.circuit_high, int("XD" in page.tags),
            page.as_of.isoformat(timespec="minutes") if page.as_of else None, now,
        ),
    )
    eps = None
    eps_row = page.annual.get("EPS") or {}
    if eps_row:
        eps = next(iter(eps_row.values()))  # first column = most recent full year
    conn.execute(
        "INSERT INTO fundamentals(symbol, pe, eps, market_cap, free_float_pct, wk52_low, wk52_high, "
        "ytd_change_pct, fetched_at) VALUES (?,?,?,?,?,?,?,?,?) "
        "ON CONFLICT(symbol) DO UPDATE SET pe=excluded.pe, eps=excluded.eps, market_cap=excluded.market_cap, "
        "free_float_pct=excluded.free_float_pct, wk52_low=excluded.wk52_low, wk52_high=excluded.wk52_high, "
        "ytd_change_pct=excluded.ytd_change_pct, fetched_at=excluded.fetched_at",
        (page.symbol, page.pe_ttm, eps, page.market_cap, page.free_float_pct, page.week52_low,
         page.week52_high, page.ytd_change_pct, now),
    )
    conn.execute("UPDATE symbols SET company_fetched_at = ? WHERE symbol = ?", (now, page.symbol))
    save_announcements(conn, page.symbol, page.announcements, commit=False)
    conn.commit()


def save_announcements(conn: sqlite3.Connection, symbol: str, items: list[Announcement], commit: bool = True) -> None:
    conn.executemany(
        "INSERT OR IGNORE INTO announcements(symbol, date, title, url, kind) VALUES (?,?,?,?,?)",
        [(symbol, a.published.isoformat(), a.title, a.url, a.kind) for a in items],
    )
    if commit:
        conn.commit()


def get_quote(conn: sqlite3.Connection, symbol: str) -> sqlite3.Row | None:
    return conn.execute("SELECT * FROM quotes WHERE symbol = ?", (symbol.upper(),)).fetchone()


def symbols_needing_profile(conn: sqlite3.Connection, symbols: list[str], max_age_days: int = 7) -> list[str]:
    """Symbols whose company page (circuit limits, EPS, announcements) was never read, or was read
    more than a week ago."""
    out = []
    for s in symbols:
        row = conn.execute(
            "SELECT company_fetched_at IS NULL OR julianday('now') - julianday(company_fetched_at) > ? "
            "FROM symbols WHERE symbol = ?", (max_age_days, s),
        ).fetchone()
        if row is None or row[0]:
            out.append(s)
    return out


# ---------------------------------------------------------------- price history
def save_history(conn: sqlite3.Connection, symbol: str, df: pd.DataFrame) -> int:
    """Upsert a CLEAN history frame (see cleaning.py). Returns number of rows written."""
    rows = [
        (symbol.upper(), r.date.strftime("%Y-%m-%d"), float(r.open), float(r.high), float(r.low), float(r.close), int(r.volume))
        for r in df.itertuples(index=False)
    ]
    conn.executemany(
        "INSERT INTO price_history(symbol, date, open, high, low, close, volume) VALUES (?,?,?,?,?,?,?) "
        "ON CONFLICT(symbol, date) DO UPDATE SET open=excluded.open, high=excluded.high, low=excluded.low, "
        "close=excluded.close, volume=excluded.volume",
        rows,
    )
    conn.commit()
    return len(rows)


def load_history(conn: sqlite3.Connection, symbol: str, limit: int | None = None) -> pd.DataFrame:
    """Oldest-first frame with datetime `date`. `limit` keeps only the most recent N rows."""
    df = pd.read_sql_query(
        "SELECT date, open, high, low, close, volume FROM price_history WHERE symbol = ? ORDER BY date",
        conn, params=(symbol.upper(),),
    )
    df["date"] = pd.to_datetime(df["date"])
    return df.tail(limit).reset_index(drop=True) if limit else df


def history_days(conn: sqlite3.Connection, symbol: str) -> int:
    return conn.execute("SELECT COUNT(*) FROM price_history WHERE symbol = ?", (symbol.upper(),)).fetchone()[0]


def symbols_needing_history(conn: sqlite3.Connection, symbols: list[str], minimum: int = MIN_HISTORY_DAYS) -> list[str]:
    return [s for s in symbols if history_days(conn, s) < minimum]


def tracked_symbols(conn: sqlite3.Connection) -> list[str]:
    """Stocks we must keep fresh: everything the user holds. (KSE100 index is handled separately.)"""
    return [r[0] for r in conn.execute(
        "SELECT DISTINCT symbol FROM holdings WHERE deleted_at IS NULL ORDER BY symbol")]


# ---------------------------------------------------------------- job bookkeeping (/health)
def record_job_run(conn: sqlite3.Connection, job: str, started_at: str, ok: bool, message: str = "") -> None:
    conn.execute(
        "INSERT INTO job_runs(job, started_at, finished_at, ok, message) VALUES (?,?,?,?,?)",
        (job, started_at, utc_now(), int(ok), message[:500]),
    )
    conn.commit()


def last_job_runs(conn: sqlite3.Connection) -> dict[str, dict]:
    """Most recent run per job, plus the most recent SUCCESSFUL finish time."""
    out: dict[str, dict] = {}
    for r in conn.execute(
        "SELECT job, started_at, finished_at, ok, message FROM job_runs WHERE id IN "
        "(SELECT MAX(id) FROM job_runs GROUP BY job)"
    ):
        ok_row = conn.execute(
            "SELECT MAX(finished_at) FROM job_runs WHERE job = ? AND ok = 1", (r["job"],)
        ).fetchone()
        out[r["job"]] = {
            "last_started": r["started_at"], "last_finished": r["finished_at"], "last_ok": bool(r["ok"]),
            "message": r["message"], "last_success": ok_row[0],
        }
    return out
