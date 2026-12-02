"""Builds a throw-away database for the browser tests from the saved PSX pages in fixtures/.

The browser tests then run against it with the scheduler off, so they never contact PSX and never
touch your own data/app.db.   Run from backend/:  python -m tests.e2e_seed
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from app import storage
from app.data.base import IndexSnapshot
from app.data.psx_parsers import parse_company_page, parse_kse100_page, parse_screener_page
from app.db import connect, init_db, utc_now
from app.settings import get_settings

FIXTURES = Path(__file__).parent / "fixtures"
SAMPLE_SYMBOLS = ("OGDC", "HBL", "LUCK", "ENGROH", "SYS", "MEBL", "HUBC", "FFC")


def seed_demo_data(conn) -> None:
    """TEST DATA ONLY, so the browser tests can draw trends, a limit-up alert and a notice.

    The app itself never invents data: it builds this history from the pages it reads after each close.
    Here we fake 12 saved days for the sample stocks (a gentle wiggle around today's price), put BAFL at its
    daily upper limit, and add a board-meeting notice dated yesterday for HBL.
    """
    today = datetime.now(ZoneInfo("Asia/Karachi")).date()
    days = []
    d = today
    while len(days) < 12:
        d -= timedelta(days=1)
        if d.weekday() < 5:
            days.append(d)
    for i, sym in enumerate(SAMPLE_SYMBOLS):
        price = conn.execute("SELECT price FROM quotes WHERE symbol=?", (sym,)).fetchone()[0]
        for k, day in enumerate(reversed(days)):
            close = round(price * (1 + 0.012 * math.sin(k / 2 + i) + 0.002 * (k - 6)), 2)
            conn.execute("INSERT OR REPLACE INTO price_history(symbol, date, close, volume, source) VALUES (?,?,?,?,'portal')",
                         (sym, day.isoformat(), close, 100000 + 1000 * k))
    # The KSE-100 level for the same 12 days (so the stock page can draw both lines).
    for k, day in enumerate(reversed(days)):
        level = round(150000 * (1 + 0.006 * math.sin(k / 2.5) + 0.0015 * (k - 6)), 2)
        conn.execute("INSERT OR REPLACE INTO price_history(symbol, date, close, source) VALUES ('KSE100', ?, ?, 'derived')", (day.isoformat(), level))
    # Headlines linked to companies (what the news job would save from the RSS feeds).
    stamp = datetime.now(ZoneInfo("UTC")).strftime("%Y-%m-%dT%H:%M:%SZ")
    for symbol, source, title, slug in (
        ("HBL", "Business Recorder", "Habib Bank Limited announces board meeting to consider annual results", "hbl-board-meeting"),
        ("HBL", "Dawn Business", "HBL widens its branch network across Punjab", "hbl-branches"),
        ("OGDC", "ProPakistani", "OGDC discovers new gas reserves in Sindh", "ogdc-gas-find"),
    ):
        cur = conn.execute("INSERT OR IGNORE INTO news(symbol, published_at, title, source, url) VALUES (?,?,?,?,?)",
                           (symbol, stamp, title, source, f"https://news.example.test/{slug}"))
        conn.execute("INSERT OR IGNORE INTO news_tickers(news_id, symbol) VALUES (?,?)", (cur.lastrowid, symbol))
    # A listed company with no saved price (to see the "no price yet" page).
    conn.execute("INSERT OR IGNORE INTO symbols(symbol, name, sector) VALUES ('NOPRICE', 'No Price Test Limited', 'Cement')")
    ldcp = 60.0  # BAFL: yesterday's close 60.00, band +/-7.5%, trading at the upper limit
    conn.execute("UPDATE quotes SET ldcp=?, price=?, change=?, change_pct=7.5, circuit_low=?, circuit_high=? WHERE symbol='BAFL'",
                 (ldcp, 64.5, 4.5, 55.5, 64.5))
    conn.execute("INSERT OR IGNORE INTO announcements(symbol, date, title, url, kind) VALUES ('HBL', ?, "
                 "'Board Meeting Other Than Financial Results', 'https://dps.psx.com.pk/download/document/0.pdf', 'board_meeting')",
                 ((today - timedelta(days=1)).isoformat(),))
    conn.commit()


def main() -> None:
    path = get_settings().resolved_db_path()
    if "e2e" not in path.name:
        raise SystemExit(f"Refusing to overwrite {path}: set DATABASE_PATH to a file with 'e2e' in its name.")
    for suffix in ("", "-wal", "-shm"):
        Path(f"{path}{suffix}").unlink(missing_ok=True)
    path.parent.mkdir(parents=True, exist_ok=True)

    conn = connect(path)
    init_db(conn)
    screener = storage.upsert_screener(conn, parse_screener_page((FIXTURES / "screener.html").read_bytes()))
    index = storage.upsert_index_snapshot(
        conn, IndexSnapshot(parse_kse100_page((FIXTURES / "indices_KSE100.html").read_bytes()))
    )
    for symbol in ("OGDC", "HBL"):
        page = parse_company_page((FIXTURES / f"company_{symbol}.html").read_bytes(), symbol)
        storage.upsert_company_page(conn, page)
    seed_demo_data(conn)
    storage.record_job_run(conn, "refresh_screener", utc_now(), True, f"{screener} listings (saved test pages)")
    storage.record_job_run(conn, "refresh_quotes", utc_now(), True, f"{index} index stocks (saved test pages)")
    conn.close()
    print(f"seeded {path}")


if __name__ == "__main__":
    main()
