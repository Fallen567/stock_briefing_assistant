"""One private staging process. Run from backend with python stage.py."""
import argparse
import base64
import os
import secrets
import sqlite3
import subprocess
from pathlib import Path
from urllib.parse import urlsplit

import uvicorn
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.db import init_db

ROOT = Path(__file__).resolve().parent
FRONT = ROOT.parent / "frontend"
DIST = FRONT / "dist-stage"
DATA = ROOT / "data" / "stage"
DB = DATA / "hosted.db"
LOCAL = "http://localhost:8098"


def backup(source, destination):
    """SQLite's online backup API includes committed writes still in the WAL."""
    if not source.is_file():
        raise ValueError("No database to back up.")
    with destination.open("xb"):
        pass
    destination.chmod(0o600)
    src = sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)
    dst = sqlite3.connect(destination)
    try:
        src.backup(dst)
        if dst.execute("PRAGMA integrity_check").fetchone() != ("ok",):
            raise RuntimeError("Backup failed its integrity check.")
    finally:
        dst.close()
        src.close()


def seed_market(source, target):
    """Copy only public market tables, leaving holdings, sessions, jobs and briefings behind."""
    if target.exists() or not source.is_file():
        raise ValueError("Market import requires an existing source and a fresh staging database.")
    target.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(target.as_uri(), uri=True)
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        init_db(conn)
        conn.execute("ATTACH DATABASE ? AS market", (source.as_uri() + "?mode=ro",))
        with conn:
            for table in ("symbols", "quotes", "price_history", "fundamentals", "announcements",
                          "news", "news_tickers", "market_snapshot", "history_files"):
                columns = ",".join(r[1] for r in conn.execute(f"PRAGMA main.table_info({table})"))
                conn.execute(f"INSERT INTO main.{table} ({columns}) SELECT {columns} FROM market.{table}")
    finally:
        conn.close()


def create_stage(origin, password, db_path, dist, live=False):
    url = urlsplit(origin)
    if origin != LOCAL and (url.scheme != "https" or not url.hostname or url.username is not None
                            or origin != "https://" + url.hostname or len(password) < 24):
        raise ValueError("Remote staging requires an exact HTTPS origin and a strong staging password.")
    if db_path.resolve() == (ROOT / "data/app.db").resolve() or db_path.resolve().is_relative_to(dist.resolve()):
        raise ValueError("Use a separate private staging database.")
    if not (dist / "index.html").is_file():
        raise ValueError("Build staging first with --build.")
    os.environ.update(PUBLIC_PORTFOLIOS="true", FRONTEND_ORIGIN=origin, DATABASE_PATH=str(db_path),
                      RUN_SCHEDULER=str(live), HISTORY_SOURCE="psx_file")
    from app.settings import get_settings
    get_settings.cache_clear()
    from app.main import create_app
    app = create_app()
    expected = b"Basic " + base64.b64encode(("demo:" + password).encode())

    @app.middleware("http")
    async def private(request, call_next):
        if origin != LOCAL and not secrets.compare_digest(request.headers.get("authorization", "").encode(), expected):
            return Response(status_code=401, headers={"WWW-Authenticate": 'Basic realm="Private PSX staging"'})
        if request.url.path in {"/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"}:
            return Response(status_code=404)
        if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
            size = request.headers.get("content-length", "")
            if not size.isdecimal() or len(size) > 8 or int(size) > 1048576:
                return Response(status_code=413)
        response = await call_next(request)
        response.headers.update({"X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff",
                                 "Referrer-Policy": "no-referrer"})
        return response

    app.add_middleware(TrustedHostMiddleware, allowed_hosts=[url.hostname], www_redirect=False)

    async def shell():
        return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})

    for path in ("/", "/welcome", "/market", "/portfolio", "/stock/{symbol}", "/holdings", "/settings", "/study"):
        app.add_api_route(path, shell, methods=["GET"], include_in_schema=False)
    app.mount("/", StaticFiles(directory=dist))
    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--build", action="store_true")
    parser.add_argument("--seed-market", action="store_true")
    parser.add_argument("--live", action="store_true", help="Enable the sole scheduler on this host")
    parser.add_argument("--backup", type=Path)
    parser.add_argument("--origin", default=LOCAL)
    args = parser.parse_args()
    if args.backup:
        backup(DB, args.backup.resolve())
        raise SystemExit()
    if args.build:
        subprocess.run(["node", "scripts/copy-mediapipe.mjs"], cwd=FRONT, check=True)
        subprocess.run(["node", "node_modules/vite/bin/vite.js", "build", "--outDir", DIST.name],
                       cwd=FRONT, check=True, env={**os.environ, "VITE_API_URL": ""})
    if args.seed_market:
        seed_market(ROOT / "data/app.db", DB)
    from dotenv import dotenv_values
    password = dotenv_values(ROOT / ".env").get("STAGING_PASSWORD") or ""
    site = create_stage(args.origin, password, DB, DIST, args.live)
    print("Staging at", args.origin, flush=True)
    uvicorn.run(site, host="127.0.0.1", port=8098, access_log=False, proxy_headers=False)
