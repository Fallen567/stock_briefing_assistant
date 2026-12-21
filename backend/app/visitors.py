"""Account-free portfolios. Only a digest of the browser credential reaches SQLite."""
import hashlib
import secrets
import sqlite3
from threading import Lock
from time import monotonic

from fastapi import Request, Response

COOKIE = "__Host-psx-portfolio"
LIFETIME = 90 * 86400


def purge_expired(conn: sqlite3.Connection):
    with conn:
        conn.execute("DELETE FROM holdings WHERE owner IN (SELECT owner FROM visitors WHERE expires<=unixepoch())")
        conn.execute("DELETE FROM visitors WHERE expires<=unixepoch()")


def bind_visitor(conn: sqlite3.Connection, request: Request, response: Response):
    token = request.cookies.get(COOKIE, "")
    owner = hashlib.sha256(token.encode()).hexdigest()
    exists = token and conn.execute(
        "SELECT 1 FROM visitors WHERE owner=? AND expires>unixepoch()", (owner,)
    ).fetchone()
    if not exists:
        # Unknown cookies never become valid credentials. Reads create no database rows.
        token = secrets.token_urlsafe(32)
        owner = hashlib.sha256(token.encode()).hexdigest()
        if request.method == "POST" and request.url.path in {
            "/api/holdings", "/api/holdings/import", "/api/sample-portfolio"
        }:
            response.set_cookie(COOKIE, token, max_age=LIFETIME, secure=True, httponly=True, samesite="strict")
    conn.create_function("portfolio_owner", 0, lambda: owner)


class RefreshQueue:
    """Coalesce duplicate requests before the scheduler visits any PSX page."""
    def __init__(self, sync):
        self.sync = sync
        self.pending = {}
        self.recent = {}
        self.lock = Lock()

    def add(self, symbols):
        with self.lock:
            now = monotonic()
            for symbol in symbols:
                if self.recent.get(symbol, 0) <= now:
                    self.pending[symbol] = None

    def flush(self):
        with self.lock:
            batch = list(self.pending)[:10]
            for symbol in batch:
                del self.pending[symbol]
                self.recent[symbol] = monotonic() + 600
        if batch:
            self.sync(batch)


class WriteLimit:
    """Bound public writes per client IP on the single-worker deployment."""
    def __init__(self):
        self.windows = {}

    def allow(self, client):
        now = monotonic()
        if len(self.windows) >= 4096:
            self.windows = {k: v for k, v in self.windows.items() if v[0] > now}
            if client not in self.windows and len(self.windows) >= 4096:
                return False
        end, count = self.windows.get(client, (0, 0))
        if end <= now:
            end, count = now + 60, 0
        self.windows[client] = (end, count + 1)
        return count < 60
