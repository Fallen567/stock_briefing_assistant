"""Two independent cookie jars against the same saved PSX data."""
from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import storage
from app.data.psx_parsers import parse_screener_page
from app.db import connect, init_db
from app.main import create_app
from app.services.portfolio import add_lot, csv_template
from app.settings import get_settings
from app.visitors import COOKIE, purge_expired

ORIGIN = "https://example.test"
LOT = dict(symbol="HBL", shares=10, buy_price=123, buy_date="2025-01-15")


@pytest.fixture
def visitors(tmp_path, monkeypatch):
    path = tmp_path / "visitors.db"
    for name, value in dict(PUBLIC_PORTFOLIOS="true", RUN_SCHEDULER="false",
                            FRONTEND_ORIGIN=ORIGIN, DATABASE_PATH=str(path)).items():
        monkeypatch.setenv(name, value)
    get_settings.cache_clear()
    db = connect(path)
    init_db(db)
    storage.upsert_screener(db, parse_screener_page((Path(__file__).parent / "fixtures/screener.html").read_bytes()))
    add_lot(db, "LUCK", 15, 100, date(2025, 1, 1))
    app = create_app()
    try:
        with TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN}) as a:
            b = TestClient(app, base_url=ORIGIN, headers={"origin": ORIGIN})
            yield a, b, db
            b.close()
    finally:
        db.close()
        get_settings.cache_clear()


def symbols(client):
    return [row["symbol"] for row in client.get("/api/holdings").json()["holdings"]]


def test_browser_ownership(visitors):
    a, b, db = visitors
    assert symbols(a) == symbols(b) == []
    assert a.post("/api/holdings", json=LOT, headers={"origin": "https://other.test"}).status_code == 403
    created = a.post("/api/holdings", json=LOT)
    assert created.status_code == 201
    assert all(s in created.headers["set-cookie"].lower() for s in ("httponly", "secure", "samesite=strict"))
    url = "/api/holdings/" + str(created.json()["id"])
    assert symbols(a) == ["HBL"] and not symbols(b)
    assert b.get("/health").json()["holdings"] == 0
    assert b.get("/api/overview").json()["has_holdings"] is False
    assert b.put(url, json=LOT).status_code == b.delete(url).status_code == 404
    assert a.delete(url).status_code == 200
    assert b.post(url + "/restore").status_code == 404
    assert a.post(url + "/restore").status_code == 200
    assert b.post("/api/holdings/import", json={"csv": csv_template(), "dry_run": False}).json()["imported"] == 1
    assert symbols(b) == ["OGDC"] and symbols(a) == ["HBL"]
    for client, symbol in [(a, "HBL"), (b, "OGDC")]:
        response = client.get("/api/insights")
        assert set(response.json()["holdings"]) == {symbol}
        assert "no-store" in response.headers["cache-control"]
        assert client.get("/api/briefing/today").json()["source"] == "built"
        assert client.post("/api/ask", json={"q": "how is my portfolio doing"}).status_code == 200
    assert db.execute("SELECT COUNT(*) FROM briefing").fetchone()[0] == 0
    assert a.delete("/api/visitor-portfolio").status_code == 200
    assert COOKIE not in a.cookies and not symbols(a) and symbols(b) == ["OGDC"]
    assert db.execute("SELECT symbol FROM my_holdings").fetchone()[0] == "LUCK"


def test_expiry_samples_and_cookie_replacement(visitors):
    a, b, db = visitors
    a.cookies.set(COOKIE, "unknown", domain="example.test", path="/")
    assert a.post("/api/sample-portfolio").status_code == 201
    assert a.cookies.get(COOKIE) != "unknown"
    assert b.delete("/api/sample-portfolio").json()["removed"] == 0
    assert symbols(a)
    db.execute("UPDATE visitors SET expires=0")
    db.commit()
    assert not symbols(a)
    purge_expired(db)
    assert db.execute("SELECT COUNT(*) FROM holdings").fetchone()[0] == 1


def test_public_limits_are_atomic(visitors):
    a, b, _ = visitors
    lines = csv_template().splitlines()
    csv = "\n".join([lines[0]] + [lines[1]] * 101)
    response = a.post("/api/holdings/import", json={"csv": csv, "dry_run": False})
    assert response.status_code == 422
    assert not symbols(a)
    assert b.post("/api/holdings", json=LOT).status_code == 201


def test_refresh_queue_and_rate_limit():
    from app.visitors import RefreshQueue, WriteLimit
    calls = []
    queue = RefreshQueue(calls.append)
    queue.add(["HBL", "HBL"])
    queue.add(["OGDC", "HBL"])
    queue.flush()
    queue.add(["HBL"])
    queue.flush()
    assert calls == [["HBL", "OGDC"]]
    limit = WriteLimit()
    assert all(limit.allow("one") for _ in range(60))
    assert not limit.allow("one")
    assert limit.allow("two")
