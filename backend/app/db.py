"""SQLite connection + schema (PLAN.md section 6).

One small file database. The scheduler WRITES to it; API requests only READ from it
(CLAUDE.md rule), so a page load never waits on PSX.

Time conventions:
- `fetched_at` / `started_at` etc. are UTC ISO-8601 strings ("2026-11-21T11:49:00Z"):
  unambiguous and sortable.
- `as_of` is the market's own clock (Asia/Karachi, naive ISO) exactly as PSX shows it.
- Dates (price history, announcements) are plain "YYYY-MM-DD" strings.
"""

from __future__ import annotations

import sqlite3
from datetime import datetime, timezone
from pathlib import Path

SCHEMA = """
-- What the user owns. One row per purchase (a "lot"), so buying twice keeps both prices.
CREATE TABLE IF NOT EXISTS holdings (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol      TEXT    NOT NULL,
    shares      REAL    NOT NULL CHECK (shares > 0),
    buy_price   REAL    NOT NULL CHECK (buy_price > 0),
    buy_date    TEXT    NOT NULL,
    created_at  TEXT    NOT NULL,
    deleted_at  TEXT,                    -- soft delete, so "Undo" can restore it
    is_sample   INTEGER NOT NULL DEFAULT 0,
    price_basis TEXT    NOT NULL DEFAULT 'user'  -- user | history | year_change (sample portfolio)
);
CREATE INDEX IF NOT EXISTS idx_holdings_symbol ON holdings(symbol);

-- Every stock we know about (KSE-100 members + anything the user holds).
CREATE TABLE IF NOT EXISTS symbols (
    symbol            TEXT PRIMARY KEY,
    name              TEXT,
    sector            TEXT,            -- from the company page (the KSE-100 table has no sector)
    in_kse100         INTEGER NOT NULL DEFAULT 0,
    shariah_compliant INTEGER,         -- 1 = member of KMI-30, the Shariah-compliant index
    updated_at        TEXT,
    listed_in         TEXT,            -- comma list of index memberships from the screener
    company_fetched_at TEXT            -- last time the company page was read (weekly TTL)
);

-- Latest price snapshot per stock.
CREATE TABLE IF NOT EXISTS quotes (
    symbol       TEXT PRIMARY KEY,
    price        REAL,
    change       REAL,
    change_pct   REAL,
    volume       INTEGER,
    ldcp         REAL,                 -- yesterday's close; today's change is measured from it
    circuit_low  REAL,                 -- PSX daily price limits (a stock can't trade outside them)
    circuit_high REAL,
    ex_dividend  INTEGER NOT NULL DEFAULT 0,
    as_of        TEXT,                 -- market time as shown by PSX (Asia/Karachi)
    fetched_at   TEXT NOT NULL,
    source       TEXT NOT NULL         -- 'index' (KSE-100 table) or 'company' (company page)
);

-- Daily OHLCV. Includes the index itself under the symbol KSE100.
CREATE TABLE IF NOT EXISTS price_history (
    symbol  TEXT NOT NULL,
    date    TEXT NOT NULL,
    open    REAL, high REAL, low REAL,
    close   REAL NOT NULL,
    volume  INTEGER,
    PRIMARY KEY (symbol, date)
);

CREATE TABLE IF NOT EXISTS fundamentals (
    symbol          TEXT PRIMARY KEY,
    pe              REAL,              -- price / earnings per share over the last 12 months
    eps             REAL,              -- latest full-year earnings per share
    market_cap      REAL,              -- PKR
    free_float_pct  REAL,              -- % of shares actually available to trade
    wk52_low        REAL,
    wk52_high       REAL,
    dividend_yield  REAL,              -- NULL until we find a plain payouts source
    ytd_change_pct  REAL,
    fetched_at      TEXT NOT NULL,
    year_change_pct REAL               -- 1-year price change (not adjusted for payouts)
);

CREATE TABLE IF NOT EXISTS announcements (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol     TEXT NOT NULL,
    date       TEXT NOT NULL,
    title      TEXT NOT NULL,
    url        TEXT,
    kind       TEXT NOT NULL CHECK (kind IN ('results','dividend','board_meeting','other')),
    UNIQUE (symbol, date, title)
);
CREATE INDEX IF NOT EXISTS idx_announcements_symbol_date ON announcements(symbol, date);

CREATE TABLE IF NOT EXISTS news (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol        TEXT,                -- NULL = general market news
    published_at  TEXT NOT NULL,
    title         TEXT NOT NULL,
    source        TEXT NOT NULL,
    url           TEXT NOT NULL UNIQUE
);

-- Which companies a headline was linked to (one headline can name several). news.symbol keeps the first one.
CREATE TABLE IF NOT EXISTS news_tickers (
    news_id  INTEGER NOT NULL REFERENCES news(id) ON DELETE CASCADE,
    symbol   TEXT NOT NULL,
    PRIMARY KEY (news_id, symbol)
);
CREATE INDEX IF NOT EXISTS idx_news_tickers_symbol ON news_tickers(symbol);

-- One analytics row per stock per day (filled by the analytics module in Phase 4).
CREATE TABLE IF NOT EXISTS analytics_snapshot (
    date           TEXT NOT NULL,
    symbol         TEXT NOT NULL,
    ret            REAL,               -- today's return
    sigma          REAL,               -- typical daily move (60-day std dev)
    z              REAL,               -- ret / sigma: how unusual today's move is
    beta           REAL,               -- sensitivity to the KSE-100
    market_part    REAL,
    sector_part    REAL,
    specific_part  REAL,
    PRIMARY KEY (date, symbol)
);

-- Whole-market state per snapshot (breadth, index points) for the briefing.
CREATE TABLE IF NOT EXISTS market_snapshot (
    fetched_at      TEXT PRIMARY KEY,
    points_change   REAL,
    advancers       INTEGER,
    decliners       INTEGER,
    unchanged       INTEGER,
    breadth_up_pct  REAL
);

CREATE TABLE IF NOT EXISTS briefing (
    date          TEXT PRIMARY KEY,
    facts_json    TEXT NOT NULL,
    text          TEXT NOT NULL,
    generated_at  TEXT NOT NULL
);

-- Cached raw responses with a time-to-live (see cache.py).
CREATE TABLE IF NOT EXISTS http_cache (
    key         TEXT PRIMARY KEY,
    body        TEXT NOT NULL,
    fetched_at  TEXT NOT NULL,
    ttl_s       INTEGER NOT NULL
);

-- Usability-study event log (task timing, errors).
CREATE TABLE IF NOT EXISTS events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id  TEXT NOT NULL,
    task_id     TEXT,
    event       TEXT NOT NULL,
    ts          TEXT NOT NULL,
    meta_json   TEXT
);

-- When each scheduled job last ran: this is what /health reports as "data freshness".
CREATE TABLE IF NOT EXISTS job_runs (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    job          TEXT NOT NULL,
    started_at   TEXT NOT NULL,
    finished_at  TEXT,
    ok           INTEGER,
    message      TEXT
);
CREATE INDEX IF NOT EXISTS idx_job_runs_job ON job_runs(job, id);

-- Which days of PSX's daily market summary file were read, so a day is never downloaded twice.
-- status: 'ok' (saved), 'none' (PSX has no file: a holiday), 'bad' (the file could not be read).
CREATE TABLE IF NOT EXISTS history_files (
    date        TEXT PRIMARY KEY,
    status      TEXT NOT NULL,
    rows        INTEGER NOT NULL DEFAULT 0,
    fetched_at  TEXT NOT NULL
);
"""


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def connect(path: str | Path = ":memory:") -> sqlite3.Connection:
    """Open a connection with sane settings. Pass ':memory:' in tests."""
    if str(path) != ":memory:":
        Path(path).parent.mkdir(parents=True, exist_ok=True)
    # check_same_thread=False: FastAPI and the scheduler use it from different threads.
    # Writes are short, and WAL mode lets readers continue while a write happens.
    conn = sqlite3.connect(str(path), check_same_thread=False, timeout=15)
    conn.row_factory = sqlite3.Row
    # Local installations and background tasks never inherit a browser's portfolio.
    conn.create_function("portfolio_owner", 0, lambda: "local")
    conn.execute("PRAGMA foreign_keys = ON")
    if str(path) != ":memory:":
        conn.execute("PRAGMA journal_mode = WAL")
    return conn


# Columns added after the first version of the schema: CREATE TABLE IF NOT EXISTS won't add them
# to an existing database, so add any that are missing.
_ADDED_COLUMNS = {
    "symbols": {"listed_in": "TEXT", "company_fetched_at": "TEXT"},
    "holdings": {
        "owner": "TEXT NOT NULL DEFAULT 'local'",
        "deleted_at": "TEXT",
        "is_sample": "INTEGER NOT NULL DEFAULT 0",
        "price_basis": "TEXT NOT NULL DEFAULT 'user'",
    },
    "fundamentals": {
        "year_change_pct": "REAL",
        "avg_volume_30d": "INTEGER",  # PSX's own 30-day average daily volume (screener)
    },
    "quotes": {
        "index_points": "REAL",       # points this stock added to / removed from the KSE-100 today
        "index_weight_pct": "REAL",   # its share of the KSE-100 (%)
        "volume_fetched_at": "TEXT",  # when `volume` was read: volume goes stale, price is refreshed more often
    },
    # Where a stored close came from: 'history' (a history provider, full OHLC), 'portal' (our own
    # after-close snapshot of the portal pages: close only), 'derived' / 'estimated' (KSE-100 level
    # worked out from index points, see storage.save_daily_closes), 'psx_file' (PSX's daily market summary
    # file: the official open/high/low/close/volume, see storage.save_closing_file).
    "price_history": {"source": "TEXT NOT NULL DEFAULT 'history'"},
}


def _migrate(conn: sqlite3.Connection) -> None:
    for table, columns in _ADDED_COLUMNS.items():
        have = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
        for name, kind in columns.items():
            if name not in have:
                conn.execute(f"ALTER TABLE {table} ADD COLUMN {name} {kind}")


def init_db(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA)
    _migrate(conn)
    conn.executescript("""
        CREATE INDEX IF NOT EXISTS idx_owner ON holdings(owner, deleted_at);
        CREATE TABLE IF NOT EXISTS visitors(owner TEXT PRIMARY KEY, expires INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS idx_visitor_expiry ON visitors(expires);
        CREATE VIEW IF NOT EXISTS my_holdings AS
            SELECT * FROM holdings WHERE owner = portfolio_owner();
        CREATE TRIGGER IF NOT EXISTS visitor_insert_cap BEFORE INSERT ON holdings
        WHEN NEW.owner <> 'local' AND
             (SELECT count(*) FROM holdings WHERE owner=NEW.owner AND deleted_at IS NULL) >= 100
        BEGIN SELECT RAISE(ABORT, 'visitor_limit'); END;
        CREATE TRIGGER IF NOT EXISTS visitor_restore_cap BEFORE UPDATE OF deleted_at ON holdings
        WHEN NEW.owner <> 'local' AND NEW.deleted_at IS NULL AND OLD.deleted_at IS NOT NULL AND
             (SELECT count(*) FROM holdings WHERE owner=NEW.owner AND deleted_at IS NULL) >= 100
        BEGIN SELECT RAISE(ABORT, 'visitor_limit'); END;
        CREATE TRIGGER IF NOT EXISTS visitor_expiry AFTER INSERT ON holdings
        WHEN NEW.owner <> 'local' BEGIN
            INSERT OR IGNORE INTO visitors VALUES(NEW.owner, unixepoch() + 90 * 86400);
        END;
    """)
    conn.commit()
