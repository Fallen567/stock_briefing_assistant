"""Account-free portfolios. Only a digest of the browser credential reaches SQLite."""
import hashlib
import secrets
import sqlite3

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
