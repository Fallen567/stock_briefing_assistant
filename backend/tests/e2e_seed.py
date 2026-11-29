"""Builds a throw-away database for the browser tests from the saved PSX pages in fixtures/.

The browser tests then run against it with the scheduler off, so they never contact PSX and never
touch your own data/app.db.   Run from backend/:  python -m tests.e2e_seed
"""

from __future__ import annotations

from pathlib import Path

from app import storage
from app.data.base import IndexSnapshot
from app.data.psx_parsers import parse_company_page, parse_kse100_page, parse_screener_page
from app.db import connect, init_db, utc_now
from app.settings import get_settings

FIXTURES = Path(__file__).parent / "fixtures"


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
    storage.record_job_run(conn, "refresh_screener", utc_now(), True, f"{screener} listings (saved test pages)")
    storage.record_job_run(conn, "refresh_quotes", utc_now(), True, f"{index} index stocks (saved test pages)")
    conn.close()
    print(f"seeded {path}")


if __name__ == "__main__":
    main()
