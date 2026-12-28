"""FastAPI entry point.

Start with:   cd backend && python -m uvicorn app.main:app --reload
Docs (auto):  http://localhost:8000/docs

Routes only READ SQLite. The scheduler (started here) is what fetches from PSX.
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .api.analytics import router as analytics_router
from .api.ask import router as ask_router
from .api.briefing import router as briefing_router
from .api.holdings import router as holdings_router
from .data.news_rss import NewsClient
from .data.psx_portal import PsxPortalClient
from .data.psxdata_provider import PsxdataProvider
from .db import connect, init_db
from .deps import get_db
from .device import lots_adapter
from .health import build_health
from .visitors import RefreshQueue, WriteLimit, purge_expired
from .jobs import Jobs
from .market_hours import MarketCalendar
from .scheduler import build_scheduler
from .settings import get_settings, load_market_config

log = logging.getLogger("app")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    db_path = settings.resolved_db_path()
    conn = connect(db_path)
    init_db(conn)
    purge_expired(conn)
    conn.close()

    market_cfg = load_market_config()
    calendar = MarketCalendar(market_cfg)
    app.state.calendar = calendar
    scheduler = None
    if settings.run_scheduler:
        interval = float(market_cfg.get("jobs", {}).get("min_request_interval_seconds", 2))
        news_cfg = market_cfg.get("news", {})
        history = PsxdataProvider() if settings.history_source == "psxdata" else None
        jobs = Jobs(
            db_path, PsxPortalClient(min_interval=interval), history, calendar,
            backfill_days=int(market_cfg.get("jobs", {}).get("history_backfill_days", 400)),
            news=NewsClient(min_interval=interval, max_bytes=int(news_cfg.get("max_bytes", 2_000_000))), news_cfg=news_cfg,
            closing_files=settings.history_source == "psx_file",
        )
        scheduler = build_scheduler(jobs, calendar, market_cfg)
        if settings.public_portfolios:
            def cleanup():
                db = connect(db_path)
                try:
                    purge_expired(db)
                finally:
                    db.close()
            scheduler.add_job(cleanup, "interval", hours=1, max_instances=1)
            queue = RefreshQueue(jobs.sync_symbols)
            scheduler.add_job(queue.flush, "interval", seconds=10, max_instances=1, coalesce=True)
        scheduler.start()
        # Lets API routes ask for fresh data without ever contacting PSX themselves.
        if settings.public_portfolios:
            app.state.sync_symbols = queue.add
        else:
            app.state.sync_symbols = lambda symbols: scheduler.add_job(
                jobs.sync_symbols, args=[symbols], misfire_grace_time=600
            )
        log.info("scheduler started with %d jobs", len(scheduler.get_jobs()))
    else:
        log.info("scheduler disabled (RUN_SCHEDULER=false)")
    try:
        yield
    finally:
        if scheduler:
            scheduler.shutdown(wait=False)


def create_app() -> FastAPI:
    app = FastAPI(title="PSX Portfolio Briefing API", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip() for o in get_settings().frontend_origin.split(",") if o.strip()],  # one or several, comma-separated
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    limit = WriteLimit()

    @app.middleware("http")
    async def privacy(request: Request, call_next):
        device = request.headers.get("x-portfolio-method")
        if device and request.method == "POST":
            if device not in {"GET", "POST", "PUT", "DELETE"}:
                return JSONResponse(status_code=400, content={"detail": "Invalid method."})
            try:
                payload = await request.json()
                if not isinstance(payload, dict) or len(payload["deviceLots"]) > 510:
                    raise ValueError()
                request.state.device_lots = lots_adapter.validate_python(payload["deviceLots"])
            except (TypeError, ValueError, KeyError):
                return JSONResponse(status_code=422, content={"detail": "Invalid browser portfolio."})
            request.scope["method"] = device
        if get_settings().public_portfolios or hasattr(request.state, "device_lots"):
            if request.method not in {"GET", "HEAD", "OPTIONS"}:
                origins = {o.strip() for o in get_settings().frontend_origin.split(",")}
                if request.headers.get("origin") not in origins:
                    return JSONResponse(status_code=403, content={"detail": "Open the app to make changes."})
                if not limit.allow(request.client.host if request.client else "unknown"):
                    return JSONResponse(status_code=429, content={"detail": "Too many requests. Try again in a minute."})
            response = await call_next(request)
            response.headers["Cache-Control"] = "private, no-store"
            return response
        return await call_next(request)

    @app.exception_handler(RequestValidationError)
    async def readable_validation_error(request: Request, exc: RequestValidationError):
        """Same shape as our own errors: {field: message}. Never echoes the submitted value back
        (the default handler does, and crashes on NaN/Infinity)."""
        errors = {str(e["loc"][-1]): e["msg"] for e in exc.errors()}
        return JSONResponse(
            status_code=422, content={"detail": {"message": "Some of the information sent isn't valid.", "errors": errors}}
        )

    @app.get("/health", tags=["system"])
    def health(conn=Depends(get_db)):
        """Data freshness: latest quote age, job results, market open/closed."""
        return build_health(conn, app.state.calendar, history_source=get_settings().history_source)

    app.include_router(holdings_router)
    app.include_router(analytics_router)
    app.include_router(briefing_router)
    app.include_router(ask_router)
    return app


app = create_app()
