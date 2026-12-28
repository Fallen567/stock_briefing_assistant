"""Railway entry point. Keep local development and desktop defaults separate."""
import os
from pathlib import Path
from urllib.parse import urlsplit

import uvicorn
from starlette.responses import JSONResponse

from app.settings import get_settings


def check_host(settings, mount: str) -> None:
    if not settings.public_portfolios or settings.history_source not in {"off", "psx_file"}:
        raise RuntimeError("Set PUBLIC_PORTFOLIOS=true and HISTORY_SOURCE=psx_file or off.")
    origin = urlsplit(settings.frontend_origin)
    if (not origin.hostname or origin.hostname == "localhost" or "," in origin.netloc
            or origin.username is not None or settings.frontend_origin != f"https://{origin.netloc}"
            or "*" in origin.netloc or any(c.isspace() for c in origin.netloc)):
        raise RuntimeError("Set FRONTEND_ORIGIN to one HTTPS origin without a trailing slash.")
    if (not mount or not Path(mount).is_absolute() or not Path(mount).is_dir()
            or settings.resolved_db_path().resolve() != Path(mount).resolve() / "app.db"):
        raise RuntimeError("Attach a Railway volume at /data and set DATABASE_PATH=/data/app.db.")


class BodyLimit:
    """Cap incoming JSON before it is parsed, even with chunked transfer."""
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] not in {"POST", "PUT", "PATCH", "DELETE"}:
            return await self.app(scope, receive, send)
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(body) + len(chunk) > 1024 * 1024:
                return await JSONResponse({"detail": "Request exceeds 1 MiB."}, 413)(scope, receive, send)
            body.extend(chunk)
            if not message.get("more_body"):
                break

        async def replay():
            nonlocal body
            if body is None:
                return await receive()
            data, body = bytes(body), None
            return {"type": "http.request", "body": data, "more_body": False}

        await self.app(scope, replay, send)


def hosted_app():
    check_host(get_settings(), os.getenv("RAILWAY_VOLUME_MOUNT_PATH", ""))
    from app.main import create_app
    app = create_app()
    app.add_middleware(BodyLimit)
    return app


if __name__ == "__main__":
    uvicorn.run(hosted_app(), host="0.0.0.0", port=int(os.environ["PORT"]),
                workers=1, access_log=False, limit_concurrency=32)
