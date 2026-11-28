from datetime import date, datetime
from pathlib import Path

import pytest

from app.data.psx_parsers import ParseError, parse_company_page, parse_kse100_page, to_number

FX = Path(__file__).parent / "fixtures"


@pytest.mark.parametrize(
    "text,expected",
    [
        ("Rs.312.55", 312.55),  # currency prefix must not be read as a decimal point
        ("-0.24 (-0.08%)", -0.24),
        ("(18.71)", -18.71),  # brackets = negative
        ("1,245,401", 1245401),
        ("22.38%", 22.38),
        ("0.00", 0.0),
        ("n/a", None),
        ("", None),
        (None, None),
    ],
)
def test_to_number(text, expected):
    assert to_number(text) == expected


@pytest.fixture(scope="module")
def ogdc():
    return parse_company_page((FX / "company_OGDC.html").read_bytes(), "ogdc")


@pytest.fixture(scope="module")
def hbl():
    return parse_company_page((FX / "company_HBL.html").read_bytes(), "HBL")


def test_company_quote(ogdc):
    assert ogdc.symbol == "OGDC"
    assert ogdc.name == "Oil & Gas Development Company Limited"  # the "XD" tag is not part of the name
    assert ogdc.tags == ["XD"]
    assert ogdc.sector == "Oil & Gas Exploration Companies"
    assert ogdc.price == 312.55
    assert ogdc.change == -0.24 and ogdc.change_pct == -0.08
    assert ogdc.as_of == datetime(2026, 11, 20, 16, 49)
    assert (ogdc.open, ogdc.high, ogdc.low) == (313.60, 315.48, 311.91)
    assert ogdc.volume == 1_245_401
    assert ogdc.ldcp == 312.79


def test_company_ranges_and_ratios(ogdc):
    assert (ogdc.circuit_low, ogdc.circuit_high) == (281.51, 344.07)
    assert (ogdc.week52_low, ogdc.week52_high) == (246.00, 352.00)
    assert ogdc.pe_ttm == 5.12
    assert ogdc.ytd_change_pct == 11.19 and ogdc.one_year_change_pct == 22.38


def test_company_equity_profile(ogdc):
    assert ogdc.market_cap == pytest.approx(1_344_255_171_420)  # page shows thousands of Rs
    assert ogdc.shares == 4_300_928_400
    assert ogdc.free_float_shares == 645_139_260
    assert ogdc.free_float_pct == 15.0


def test_company_first_stats_block_wins(ogdc):
    # The page repeats Open/High/Low blocks further down (futures); we must read the first.
    assert ogdc.open == 313.60


def test_company_announcements(ogdc):
    kinds = {a.kind for a in ogdc.announcements}
    assert kinds == {"results", "board_meeting", "other"}
    first = ogdc.announcements[0]
    assert first.kind == "results" and first.published == date(2026, 10, 30)
    assert first.url.startswith("https://dps.psx.com.pk/download/document/")
    board = [a for a in ogdc.announcements if a.kind == "board_meeting"]
    assert any("BOARD MEETING" in a.title.upper() for a in board)


def test_company_financials(ogdc):
    assert ogdc.annual["EPS"]["2026"] == 56.35
    assert ogdc.quarterly["EPS"]["Q1 2027"] == 13.60


def test_second_company_has_no_tags_and_different_sector(hbl):
    assert hbl.tags == []
    assert hbl.sector == "Commercial Banks"
    assert hbl.price == 303.47
    assert hbl.pe_ttm == 6.67


def _as_up_day(html: bytes, value: bytes, pct: bytes) -> bytes:
    """Turn the saved down-day page into an up day using PSX's real markup."""
    return (
        html.replace(b"change__text--neg", b"change__text--pos")
        .replace(b"icon-down-dir", b"icon-up-dir")
        .replace(b'<div class="change__value">-0.24</div>', b'<div class="change__value">' + value + b"</div>")
        .replace(b"  (-0.08%)", b"  " + pct)
    )


@pytest.mark.parametrize("pct", [b"(0.08%)", b"(+0.08%)", b"0.08%"])
def test_up_day_percent_is_positive(pct):
    # Regression: brackets around the percent were read as an accounting negative,
    # so every rising stock showed a negative % change.
    html = _as_up_day((FX / "company_OGDC.html").read_bytes(), b"0.24", pct)
    page = parse_company_page(html, "OGDC")
    assert page.change == 0.24
    assert page.change_pct == 0.08


def test_unknown_page_raises():
    with pytest.raises(ParseError):
        parse_company_page(b"<html><body><h1>Not Found</h1></body></html>", "ZZZZ")


@pytest.fixture(scope="module")
def kse():
    return parse_kse100_page((FX / "indices_KSE100.html").read_bytes())


def test_kse100_rows(kse):
    assert len(kse) == 100
    first = kse[0]
    assert (first.symbol, first.name) == ("ABL", "Allied Bank Limited")
    assert first.ldcp == 172.00 and first.price == 171.62
    assert first.change == -0.38 and first.change_pct == -0.22
    assert first.index_weight_pct == 0.40 and first.index_points == -1.57
    assert first.volume == 14_930


def test_kse100_is_internally_consistent(kse):
    # Sanity: weights sum to roughly 100%, and today's change equals price - LDCP (rounding aside).
    assert 95 < sum(c.index_weight_pct for c in kse) < 105
    for c in kse:
        assert c.change == pytest.approx(c.price - c.ldcp, abs=0.02)


def test_kse100_markup_change_raises():
    with pytest.raises(ParseError):
        parse_kse100_page(b"<html><table><thead><tr><th>FOO</th></tr></thead></table></html>")


def test_kse100_symbols_are_clean_and_xd_is_a_flag(kse):
    # Regression: the "XD" badge text was glued onto the symbol ("OGDC XD"), so holdings never matched.
    assert all(c.symbol.isalnum() and c.symbol == c.symbol.upper() for c in kse)
    by_symbol = {c.symbol: c for c in kse}
    assert by_symbol["OGDC"].ex_dividend and by_symbol["HUBC"].ex_dividend
    assert not by_symbol["ABL"].ex_dividend
    assert len(by_symbol) == 100  # no duplicates
