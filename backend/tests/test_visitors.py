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


def send(client, method, path, lots, **body):
    return client.post(path, json={"deviceLots": lots, **body}, headers={"X-Portfolio-Method": method})


def test_device_processing(visitors):
    a, b, db = visitors
    assert symbols(a) == symbols(b) == []
    assert a.post("/api/holdings", json=LOT, headers={"origin":"https://other.test"}).status_code == 403
    response = send(a, "POST", "/api/holdings", [], **LOT)
    assert response.status_code == 201 and "set-cookie" not in response.headers
    lots = response.json()["deviceLots"]
    assert not symbols(a) and not symbols(b)
    assert send(a, "GET", "/health", lots).json()["holdings"] == 1
    assert send(a, "GET", "/api/overview", lots).json()["has_holdings"]
    assert send(a, "POST", "/api/overview/since", lots, previous_value=1100, previous_cost=1230).is_success
    assert set(send(a, "GET", "/api/insights", lots).json()["holdings"]) == {"HBL"}
    assert send(a, "GET", "/api/briefing/today", lots).json()["source"] == "built"
    assert send(a, "POST", "/api/ask", lots, q="how is my portfolio doing").is_success
    assert db.execute("SELECT COUNT(*) FROM briefing").fetchone()[0] == 0
    assert db.execute("SELECT COUNT(*) FROM visitors").fetchone()[0] == 0
    assert db.execute("SELECT symbol FROM holdings").fetchall()[0][0] == "LUCK"
    assert db.execute("SELECT COUNT(*) FROM holdings").fetchone()[0] == 1


def test_device_edits_and_validation(visitors):
    a, b, _ = visitors
    lots = send(a, "POST", "/api/holdings/import", [], csv=csv_template(), dry_run=False).json()["deviceLots"]
    assert lots[0]["symbol"] == "OGDC"
    assert send(a, "GET", "/api/holdings", lots * 2).status_code == 422
    assert send(a, "GET", "/api/holdings", [{"id":1}]).status_code == 422
    url = "/api/holdings/" + str(lots[0]["id"])
    assert send(b, "DELETE", url, []).status_code == 404
    edited = send(a, "PUT", url, lots, **LOT).json()["deviceLots"]
    assert edited[0]["symbol"] == "HBL"
    deleted = send(a, "DELETE", url, edited).json()["deviceLots"]
    assert deleted[0]["deleted"]
    assert send(a, "POST", url + "/restore", deleted).json()["deviceLots"] == edited


def test_device_sample(visitors):
    a, _, _ = visitors
    lots = send(a, "POST", "/api/sample-portfolio", []).json()["deviceLots"]
    assert lots and all(row["is_sample"] for row in lots)
    assert send(a, "DELETE", "/api/sample-portfolio", lots).json()["removed"] == len(lots)
    assert not symbols(a)


def test_repository_sample_portfolios(visitors):
    client, other, _ = visitors
    directory = Path(__file__).resolve().parents[2] / "sample-portfolios"
    files = sorted(directory.glob("*.csv"))
    assert len(files) == 4
    for path, count, companies in zip(files, (3, 4, 8, 6), (3, 4, 8, 3), strict=True):
        csv_text = path.read_text(encoding="utf-8")
        for preview in (True, False):
            reply = send(client, "POST", "/api/holdings/import", [], csv=csv_text, dry_run=preview)
            assert reply.is_success, (path.name, reply.text)
            result = reply.json()
            assert result["invalid"] == 0 and result["valid"] == count, path.name
            assert result["imported"] == (0 if preview else count)
        lots = result["deviceLots"]
        assert len(lots) == count and len({lot["symbol"] for lot in lots}) == companies
        assert send(client, "GET", "/api/overview", lots).json()["has_holdings"]
        assert not symbols(other)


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
