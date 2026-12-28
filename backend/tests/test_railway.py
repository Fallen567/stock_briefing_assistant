import pytest
from fastapi.testclient import TestClient

from app.settings import Settings, get_settings
from railway_start import hosted_app, check_host


ORIGIN = "https://psx-demo.vercel.app"


def test_railway_requires_persistent_public_mode(tmp_path):
    config = Settings(_env_file=None, database_path=tmp_path / "app.db", public_portfolios=True,
                      frontend_origin=ORIGIN, history_source="psx_file")
    check_host(config, str(tmp_path))
    with pytest.raises(RuntimeError):
        check_host(config, "")
    for change in (dict(public_portfolios=False), dict(frontend_origin="*"),
                   dict(frontend_origin=ORIGIN + "/"), dict(history_source="psxdata"),
                   dict(database_path=tmp_path / "wrong.db")):
        with pytest.raises(RuntimeError):
            check_host(config.model_copy(update=change), str(tmp_path))


def test_railway_boot_and_cross_origin_browser(tmp_path, monkeypatch):
    for name, value in dict(RAILWAY_VOLUME_MOUNT_PATH=str(tmp_path), DATABASE_PATH=str(tmp_path / "app.db"),
                            FRONTEND_ORIGIN=ORIGIN, PUBLIC_PORTFOLIOS="true", RUN_SCHEDULER="false",
                            HISTORY_SOURCE="psx_file").items():
        monkeypatch.setenv(name, value)
    get_settings.cache_clear()
    try:
        with TestClient(hosted_app(), base_url="https://api.up.railway.app") as client:
            assert client.get("/health").status_code == 200
            url = "/api/holdings"
            headers = {"origin": ORIGIN, "access-control-request-method": "POST",
                       "access-control-request-headers": "content-type,x-portfolio-method"}
            assert client.options(url, headers=headers).headers["access-control-allow-origin"] == ORIGIN
            assert client.options(url, headers={**headers, "origin": "https://other.test"}).status_code == 400
            reply = client.post(url, headers={"origin": ORIGIN, "x-portfolio-method": "GET"},
                                json={"deviceLots": []})
            assert reply.json()["public_portfolios"] and reply.json()["holdings"] == []
            assert "no-store" in reply.headers["cache-control"]
            assert reply.headers["access-control-allow-origin"] == ORIGIN
            assert client.post(url, content=b"x" * 1_048_577).status_code == 413
        assert (tmp_path / "app.db").exists()
    finally:
        get_settings.cache_clear()
