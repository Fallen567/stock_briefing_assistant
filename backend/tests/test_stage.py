import sqlite3

import pytest
from fastapi.testclient import TestClient

from app.settings import get_settings
from stage import backup, create_stage, seed_market


def test_stage_and_restore(tmp_path, monkeypatch):
    for name in ["DATABASE_PATH", "HISTORY_SOURCE", "PUBLIC_PORTFOLIOS", "FRONTEND_ORIGIN", "RUN_SCHEDULER"]:
        monkeypatch.setenv(name, "")
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("briefing")
    path = tmp_path / "private.db"
    origin = "https://demo.example"
    password = "test-only-password-" * 2
    try:
        with pytest.raises(ValueError):
            create_stage(origin, "", path, dist)
        with pytest.raises(ValueError):
            create_stage(origin, password, dist / "private.db", dist)
        app = create_stage(origin, password, path, dist)
        with TestClient(app, base_url=origin) as client:
            assert client.get("/health").status_code == 401
            client.auth = ("demo", password)
            assert client.get("/holdings").text == "briefing"
            assert client.get("/api/holdings").json()["public_portfolios"]
            assert client.get("/api/holdings").json()["holdings"] == []
            assert client.get("/docs").status_code == client.get("/private.db").status_code == 404
            assert client.post("/api/sample-portfolio", headers={"origin": "https://other.example"}).status_code == 403
            db = sqlite3.connect(path)
            db.execute("INSERT INTO visitors VALUES('test',unixepoch()+600)")
            db.commit()
            backup(path, tmp_path / "backup.db")
            db.close()
        clone = sqlite3.connect(tmp_path / "backup.db")
        assert clone.execute("SELECT owner FROM visitors").fetchone() == ("test",)
        clone.close()
        seed_market(path, tmp_path / "isolated.db")
        fresh = sqlite3.connect(tmp_path / "isolated.db")
        assert not fresh.execute("SELECT owner FROM visitors").fetchone()
        fresh.close()
    finally:
        get_settings.cache_clear()
