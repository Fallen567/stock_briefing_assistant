"""Phase 3: screener parser, valuation, search, CSV import, sample portfolio and the API."""

from datetime import date
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import storage
from app.data.psx_parsers import ParseError, parse_company_page, parse_screener_page
from app.db import connect, init_db
from app.market_hours import MarketCalendar
from app.services import portfolio as svc
from app.settings import get_settings, load_market_config

FX = Path(__file__).parent / "fixtures"
TODAY = date(2026, 11, 28)


@pytest.fixture(scope="module")
def rows():
    return parse_screener_page((FX / "screener.html").read_bytes())


@pytest.fixture
def conn(rows):
    c = connect(":memory:")
    init_db(c)
    storage.upsert_screener(c, rows)
    return c


# ------------------------------------------------------------------ screener parser
def test_screener_has_every_listing_once(rows):
    assert len(rows) > 700
    assert len({r.symbol for r in rows}) == len(rows)
    assert all(r.price > 0 and r.symbol == r.symbol.upper() and " " not in r.symbol for r in rows)


def test_screener_row_values(rows):
    ogdc = next(r for r in rows if r.symbol == "OGDC")
    assert ogdc.name == "Oil & Gas Development Company Limited"
    assert ogdc.sector == "Oil & Gas Exploration Companies"
    assert {"KSE100", "KMI30"} <= set(ogdc.listed_in)
    assert ogdc.price == 310.02
    assert ogdc.change_pct == pytest.approx(-0.106)
    assert ogdc.pe_ttm == pytest.approx(5.079, abs=0.001)
    assert ogdc.dividend_yield == pytest.approx(4.499, abs=0.001)
    assert ogdc.free_float_shares == 645_139_260
    assert ogdc.market_cap == pytest.approx(1_333_373_822_568)  # exact value, not the rounded "1.3T"


def test_screener_shariah_flag_comes_from_kmi30(rows):
    by = {r.symbol: r for r in rows}
    assert "KMI30" in by["LUCK"].listed_in
    assert "KMI30" not in by["HBL"].listed_in  # a conventional bank


def test_screener_zero_pe_means_not_available(rows):
    assert all(r.pe_ttm is None or r.pe_ttm != 0 for r in rows)
    assert any(r.pe_ttm is None for r in rows)


def test_sector_names_match_company_page_style(rows):
    page = parse_company_page((FX / "company_OGDC.html").read_bytes(), "OGDC")
    assert next(r for r in rows if r.symbol == "OGDC").sector == page.sector


def test_screener_markup_change_raises():
    with pytest.raises(ParseError):
        parse_screener_page(b"<table><thead><tr><th>X</th></tr></thead></table>")


# ------------------------------------------------------------------ storage
def test_screener_storage_and_derived_change(conn):
    q = storage.get_quote(conn, "OGDC")
    assert q["source"] == "screener"
    assert q["ldcp"] == pytest.approx(310.02 / (1 - 0.00106), abs=0.01)
    assert q["change"] == pytest.approx(q["price"] - q["ldcp"], abs=0.001)
    s = conn.execute("SELECT * FROM symbols WHERE symbol='OGDC'").fetchone()
    assert s["shariah_compliant"] == 1 and s["in_kse100"] == 1


def test_screener_does_not_overwrite_a_fresher_company_quote_but_updates_old_ones(conn, rows):
    page = parse_company_page((FX / "company_OGDC.html").read_bytes(), "OGDC")
    storage.upsert_company_page(conn, page)
    storage.upsert_screener(conn, rows)
    assert storage.get_quote(conn, "OGDC")["price"] == 312.55  # company quote is seconds old
    conn.execute("UPDATE quotes SET fetched_at='2026-01-01T00:00:00Z' WHERE symbol='OGDC'")
    storage.upsert_screener(conn, rows)
    q = storage.get_quote(conn, "OGDC")
    assert q["price"] == 310.02 and q["circuit_low"] == 281.51  # circuit limits are kept


def test_screener_keeps_company_page_only_fields(conn, rows):
    page = parse_company_page((FX / "company_OGDC.html").read_bytes(), "OGDC")
    storage.upsert_company_page(conn, page)
    storage.upsert_screener(conn, rows)
    f = conn.execute("SELECT * FROM fundamentals WHERE symbol='OGDC'").fetchone()
    assert f["eps"] == 56.35 and f["wk52_high"] == 352.0 and f["dividend_yield"] > 4


def test_old_database_gets_new_columns(tmp_path):
    c = connect(tmp_path / "old.db")
    c.execute("CREATE TABLE holdings (id INTEGER PRIMARY KEY, symbol TEXT, shares REAL, buy_price REAL, "
              "buy_date TEXT, created_at TEXT)")
    c.execute("INSERT INTO holdings VALUES (1,'OGDC',10,100,'2025-01-01','x')")
    init_db(c)
    row = c.execute("SELECT * FROM holdings").fetchone()
    assert row["deleted_at"] is None and row["is_sample"] == 0 and row["price_basis"] == "user"


# ------------------------------------------------------------------ validation + valuation
def test_validation_messages(conn):
    ok = svc.validate_lot(conn, "OGDC", 10, 100, TODAY, TODAY)
    assert ok == {}
    bad = svc.validate_lot(conn, "NOPE", 0, -5, date(2027, 1, 1), TODAY)
    assert set(bad) == {"symbol", "shares", "buy_price", "buy_date"}
    assert "whole number" in svc.validate_lot(conn, "OGDC", 1.5, 10, TODAY, TODAY)["shares"]


def test_valuation_math(conn):
    conn.execute("UPDATE quotes SET price=110, change=2 WHERE symbol='OGDC'")
    conn.execute("UPDATE quotes SET price=50, change=-1 WHERE symbol='HBL'")
    svc.add_lot(conn, "OGDC", 10, 100, date(2025, 1, 1))
    svc.add_lot(conn, "OGDC", 5, 130, date(2025, 6, 1))
    svc.add_lot(conn, "HBL", 20, 40, date(2025, 1, 1))
    view = svc.portfolio_view(conn)
    t = view["totals"]
    # value 10*110 + 5*110 + 20*50 = 2650 ; cost 1000 + 650 + 800 = 2450
    assert (t["value"], t["cost"], t["pl"]) == (2650, 2450, 200)
    assert t["pl_pct"] == pytest.approx(8.16, abs=0.01)
    # day change 15*2 - 20*1 = 10 ; yesterday's value 2640
    assert t["day_change"] == 10 and t["day_change_pct"] == pytest.approx(0.38, abs=0.01)
    assert (t["lots"], t["stocks"], t["missing_quotes"]) == (3, 2, 0)
    first = next(x for x in view["holdings"] if x["symbol"] == "OGDC" and x["shares"] == 5)
    assert first["pl"] == -100 and first["pl_pct"] == pytest.approx(-15.38, abs=0.01)


def test_lot_without_quote_is_listed_but_not_invented(conn):
    conn.execute("DELETE FROM quotes WHERE symbol='HBL'")
    svc.add_lot(conn, "HBL", 10, 100, date(2025, 1, 1))
    view = svc.portfolio_view(conn)
    assert view["holdings"][0]["value"] is None
    assert view["totals"]["value"] is None and view["totals"]["missing_quotes"] == 1


def test_empty_portfolio(conn):
    view = svc.portfolio_view(conn)
    assert view["holdings"] == [] and view["totals"]["value"] is None and view["has_sample"] is False


def test_delete_then_restore_and_tracked_symbols(conn):
    lot = svc.add_lot(conn, "OGDC", 10, 100, date(2025, 1, 1))
    assert svc.delete_lot(conn, lot) and not svc.delete_lot(conn, lot)
    assert svc.portfolio_view(conn)["holdings"] == [] and storage.tracked_symbols(conn) == []
    assert svc.restore_lot(conn, lot) and not svc.restore_lot(conn, lot)
    assert storage.tracked_symbols(conn) == ["OGDC"]


# ------------------------------------------------------------------ search
def test_search_by_symbol_and_name(conn):
    assert svc.search_symbols(conn, "ogdc")[0]["symbol"] == "OGDC"
    assert svc.search_symbols(conn, "lucky cem")[0]["symbol"] == "LUCK"
    assert svc.search_symbols(conn, "  Meezan   Bank ")[0]["symbol"] == "MEBL"
    assert svc.search_symbols(conn, "habib bank")[0]["symbol"] == "HBL"
    assert svc.search_symbols(conn, "") == [] and svc.search_symbols(conn, "zzzzqq") == []
    assert len(svc.search_symbols(conn, "a", limit=5)) == 5


def test_search_treats_input_as_text_not_sql(conn):
    assert svc.search_symbols(conn, "'; DROP TABLE symbols; --") == []
    assert conn.execute("SELECT COUNT(*) FROM symbols").fetchone()[0] > 700


# ------------------------------------------------------------------ CSV
def test_csv_preview_reports_each_problem(conn):
    text = (
        "﻿Symbol,Shares,Buy_Price,Buy_Date\n"
        'ogdc,"1,000",150.5,2025-01-15\n'
        "HBL,10,200,31/01/2025\n"
        "NOPE,10,100,2025-01-01\n"
        "LUCK,abc,-3,tomorrow\n"
        "\n"
        "SYS,5,100,2030-01-01\n"
    )
    rows_ = svc.parse_csv(conn, text, TODAY)
    assert [r.line for r in rows_] == [2, 3, 4, 5, 7]
    assert rows_[0].errors == [] and rows_[0].shares == 1000 and rows_[0].symbol == "OGDC"
    assert rows_[1].errors == [] and rows_[1].buy_date == "2025-01-31"
    assert "isn't a listed PSX symbol" in rows_[2].errors[0]
    assert len(rows_[3].errors) >= 3
    assert any("future" in e for e in rows_[4].errors)


@pytest.mark.parametrize("text,needle", [
    ("", "empty"),
    ("symbol,shares\nOGDC,1", "Missing column"),
    ("symbol,shares,buy_price,buy_date\n", "no holdings"),
])
def test_csv_file_level_errors(conn, text, needle):
    with pytest.raises(svc.CsvError, match=needle):
        svc.parse_csv(conn, text, TODAY)


def test_csv_limits(conn):
    with pytest.raises(svc.CsvError, match="large"):
        svc.parse_csv(conn, "x" * 300_000, TODAY)
    big = "symbol,shares,buy_price,buy_date\n" + "OGDC,1,1,2025-01-01\n" * 501
    with pytest.raises(svc.CsvError, match="Too many"):
        svc.parse_csv(conn, big, TODAY)


def test_csv_template_imports_cleanly(conn):
    assert svc.parse_csv(conn, svc.csv_template(), TODAY)[0].errors == []


# ------------------------------------------------------------------ sample portfolio
def test_sample_prices_are_worked_back_from_the_published_one_year_change(conn, rows):
    ids = svc.create_sample(conn, TODAY)
    assert len(ids) == 8
    view = svc.portfolio_view(conn)
    assert view["has_sample"] and all(x["is_sample"] and x["price_basis"] == "year_change" for x in view["holdings"])
    ogdc_row = next(r for r in rows if r.symbol == "OGDC")
    ogdc = next(x for x in view["holdings"] if x["symbol"] == "OGDC")
    assert ogdc["buy_price"] == pytest.approx(ogdc_row.price / (1 + ogdc_row.year_change_pct / 100), abs=0.01)
    assert ogdc["buy_date"] == "2025-11-28"
    assert ogdc["pl_pct"] == pytest.approx(ogdc_row.year_change_pct, abs=0.05)


def test_sample_prefers_stored_history(conn):
    conn.execute("INSERT INTO price_history(symbol, date, close) VALUES ('OGDC','2025-11-27', 222.5)")
    svc.create_sample(conn, TODAY)
    ogdc = next(x for x in svc.portfolio_view(conn)["holdings"] if x["symbol"] == "OGDC")
    assert (ogdc["buy_price"], ogdc["buy_date"], ogdc["price_basis"]) == (222.5, "2025-11-27", "history")


def test_sample_replaces_itself_and_removal_keeps_user_lots(conn):
    svc.create_sample(conn, TODAY)
    svc.create_sample(conn, TODAY)
    assert svc.portfolio_view(conn)["totals"]["lots"] == 8
    mine = svc.add_lot(conn, "OGDC", 1, 1, date(2025, 1, 1))
    assert svc.remove_sample(conn) == 8
    assert [x["id"] for x in svc.portfolio_view(conn)["holdings"]] == [mine]


def test_sample_without_market_data_explains_itself():
    c = connect(":memory:")
    init_db(c)
    with pytest.raises(svc.SampleUnavailable, match="hasn't loaded"):
        svc.create_sample(c, TODAY)


def test_editing_a_sample_lot_makes_it_yours(conn):
    lot = svc.create_sample(conn, TODAY)[0]
    svc.update_lot(conn, lot, "OGDC", 5, 100, date(2025, 1, 1))
    item = next(x for x in svc.portfolio_view(conn)["holdings"] if x["id"] == lot)
    assert item["is_sample"] is False and item["price_basis"] == "user"


# ------------------------------------------------------------------ calendar
def test_last_session_end():
    from datetime import datetime
    from zoneinfo import ZoneInfo

    cal = MarketCalendar(load_market_config())
    saturday = datetime(2026, 11, 28, 12, 0, tzinfo=ZoneInfo("Asia/Karachi"))
    end = cal.last_session_end(saturday)
    assert (end.date(), end.hour, end.minute) == (date(2026, 11, 27), 16, 30)  # Friday's close


# ------------------------------------------------------------------ API
@pytest.fixture
def client(tmp_path, monkeypatch, rows):
    db = tmp_path / "api.db"
    c = connect(db)
    init_db(c)
    storage.upsert_screener(c, rows)
    c.close()
    monkeypatch.setenv("RUN_SCHEDULER", "false")
    monkeypatch.setenv("DATABASE_PATH", str(db))
    get_settings.cache_clear()
    from app.main import create_app

    app = create_app()
    with TestClient(app) as tc:
        synced: list[list[str]] = []
        app.state.sync_symbols = synced.append  # stands in for "ask the scheduler"
        tc.synced = synced
        yield tc
    get_settings.cache_clear()


LOT = {"symbol": "ogdc", "shares": 100, "buy_price": 250, "buy_date": "2025-01-15"}


def test_api_add_edit_delete_restore(client):
    r = client.post("/api/holdings", json=LOT)
    assert r.status_code == 201 and r.json()["sync_requested"] is True
    lot_id = r.json()["id"]
    assert client.synced == [["OGDC"]]
    view = client.get("/api/holdings").json()
    assert view["holdings"][0]["symbol"] == "OGDC" and view["totals"]["value"] == pytest.approx(31002)

    assert client.put(f"/api/holdings/{lot_id}", json={**LOT, "shares": 50}).status_code == 200
    assert client.get("/api/holdings").json()["totals"]["value"] == pytest.approx(15501)

    assert client.delete(f"/api/holdings/{lot_id}").status_code == 200
    assert client.get("/api/holdings").json()["holdings"] == []
    assert client.delete(f"/api/holdings/{lot_id}").status_code == 404
    assert client.post(f"/api/holdings/{lot_id}/restore").status_code == 200
    assert len(client.get("/api/holdings").json()["holdings"]) == 1


def test_api_validation_errors_are_per_field(client):
    r = client.post("/api/holdings", json={**LOT, "symbol": "NOPE", "shares": -1})
    assert r.status_code == 422
    assert set(r.json()["detail"]["errors"]) == {"symbol", "shares"}
    assert client.synced == []
    assert client.put("/api/holdings/999", json=LOT).status_code == 404


@pytest.mark.parametrize("bad", ["NaN", "Infinity"])
def test_api_rejects_non_finite_numbers(client, bad):
    body = f'{{"symbol":"OGDC","shares":{bad},"buy_price":1,"buy_date":"2025-01-01"}}'
    r = client.post("/api/holdings", content=body, headers={"Content-Type": "application/json"})
    assert r.status_code == 422


def test_api_symbol_search(client):
    r = client.get("/api/symbols", params={"q": "lucky"}).json()["results"]
    assert r[0]["symbol"] == "LUCK" and r[0]["name"].startswith("Lucky")


def test_api_csv_dry_run_then_commit(client):
    text = "symbol,shares,buy_price,buy_date\nOGDC,10,100,2025-01-01\nNOPE,1,1,2025-01-01\n"
    preview = client.post("/api/holdings/import", json={"csv": text}).json()
    assert (preview["valid"], preview["invalid"], preview["imported"]) == (1, 1, 0)
    assert client.get("/api/holdings").json()["holdings"] == [] and client.synced == []
    done = client.post("/api/holdings/import", json={"csv": text, "dry_run": False}).json()
    assert done["imported"] == 1 and client.synced == [["OGDC"]]
    assert client.post("/api/holdings/import", json={"csv": "nope"}).status_code == 422


def test_api_template_download(client):
    r = client.get("/api/holdings/template.csv")
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    assert r.text.startswith("symbol,shares,buy_price,buy_date")


def test_api_sample_portfolio(client):
    assert client.post("/api/sample-portfolio").status_code == 201
    assert client.get("/api/holdings").json()["has_sample"] is True
    assert client.delete("/api/sample-portfolio").json()["removed"] == 8
    client.post("/api/holdings", json=LOT)
    r = client.post("/api/sample-portfolio")
    assert r.status_code == 409 and "own holdings" in r.json()["detail"]


def test_api_never_calls_psx(client, monkeypatch):
    """Holdings routes must only touch SQLite: any network use here would be a bug."""
    import httpx

    def boom(*a, **k):
        raise AssertionError("API route tried to use the network")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", boom)
    client.post("/api/holdings", json=LOT)
    client.get("/api/holdings")
    client.post("/api/sample-portfolio")
    client.get("/api/symbols", params={"q": "hub"})
