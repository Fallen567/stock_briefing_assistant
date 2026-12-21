"""Windows desktop host. Keep the built frontend and API on one loopback origin."""
import os
from pathlib import Path
import sys
from threading import Thread

import uvicorn
from fastapi import Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException
from starlette.middleware.trustedhost import TrustedHostMiddleware


class Shell(StaticFiles):
    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except HTTPException as error:
            # Only browser navigation can fall back to the single-page shell.
            if error.status_code != 404 or path.startswith("api/") or "." in path:
                raise
            return await super().get_response("index.html", scope)


def desktop_app(root: Path, origin: str):
    from app.main import create_app
    app = create_app()
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1"])

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        source = request.headers.get("origin")
        if source and source != origin:
            return JSONResponse({"detail": "Use the desktop window."}, status_code=403)
        if request.method not in ("GET", "HEAD", "OPTIONS") and source != origin:
            return JSONResponse({"detail": "Local window required."}, status_code=403)
        return await call_next(request)

    app.mount("/", Shell(directory=root / "web", html=True))
    return app


if __name__ == "__main__":
    base = Path(__file__).resolve().parent
    sys.path.insert(0, str(base / "backend"))
    origin = "http://127.0.0.1:8796"
    os.environ.update(FRONTEND_ORIGIN=origin, PUBLIC_PORTFOLIOS="false", HISTORY_SOURCE="psx_file")
    if "--check" in sys.argv:
        import tempfile
        sandbox = tempfile.TemporaryDirectory()
        os.environ.update(RUN_SCHEDULER="false", DATABASE_PATH=str(Path(sandbox.name) / "check.db"))
    else:
        os.environ["DATABASE_PATH"] = str(Path(os.environ["LOCALAPPDATA"]) / "PSX Briefing" / "portfolio.db")
    server = uvicorn.Server(uvicorn.Config(desktop_app(base, origin), host="127.0.0.1", port=8796,
                                          access_log=False, log_level="warning"))

    def wait_for_close():
        sys.stdin.readline()
        server.should_exit = True

    Thread(target=wait_for_close, daemon=True).start()
    server.run()
