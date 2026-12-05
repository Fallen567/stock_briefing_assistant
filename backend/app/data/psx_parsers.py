"""Pure HTML -> dataclass parsers for the PSX Data Portal pages.

No network here, so these are easy to test against saved pages in tests/fixtures/.
If PSX changes its markup, these are the only functions that need fixing; the
tests will fail loudly first.

Pass raw BYTES (not decoded text) so the page's UTF-8 dashes decode correctly.
"""

from __future__ import annotations

import io
import re
import zipfile
from datetime import date, datetime

from bs4 import BeautifulSoup, Tag

from .base import Announcement, CompanyPage, DailyClose, IndexConstituent, ScreenerRow

BASE_URL = "https://dps.psx.com.pk"
_NUM = re.compile(r"\(?-?(?:\d[\d,]*(?:\.\d+)?|\.\d+)\)?")


class ParseError(ValueError):
    """The page did not look like what we expected (markup changed, or an error page)."""


def to_number(text: str | None) -> float | None:
    """'1,245,401' -> 1245401.0, '(18.71)' -> -18.71, '-0.08%' -> -0.08, 'Rs.312.55' -> 312.55.

    Accounting style brackets mean negative. Returns None if there is no number.
    """
    if not text:
        return None
    # Drop the "Rs." currency prefix first, or its dot looks like a decimal point.
    m = _NUM.search(text.replace("\xa0", " ").replace("Rs.", " "))
    if not m:
        return None
    raw = m.group(0)
    negative = raw.startswith("(") or raw.startswith("-")
    value = float(raw.strip("()-").replace(",", ""))
    return -value if negative else value


def _int(text: str | None) -> int | None:
    n = to_number(text)
    return None if n is None else int(n)


def _numbers(text: str) -> list[float]:
    return [v for v in (to_number(m.group(0)) for m in _NUM.finditer(text)) if v is not None]


def _norm_label(label: str) -> str:
    return re.sub(r"[\*\^]+", "", label).strip().lower()


def _stat_pairs(container: Tag | None) -> list[tuple[str, str]]:
    """All (label, value) pairs inside a section, in page order."""
    pairs: list[tuple[str, str]] = []
    if container is None:
        return pairs
    for item in container.select(".stats_item"):
        label = item.select_one(".stats_label")
        value = item.select_one(".stats_value")
        if label and value:
            pairs.append((_norm_label(label.get_text(" ", strip=True)), value.get_text(" ", strip=True)))
    return pairs


def _first(pairs: list[tuple[str, str]], label: str) -> str | None:
    """First value for a label. The page repeats blocks (e.g. futures); the first is the real quote."""
    for lab, val in pairs:
        if lab == label:
            return val
    return None


def _range(text: str | None) -> tuple[float | None, float | None]:
    nums = _numbers(text or "")
    return (nums[0], nums[1]) if len(nums) >= 2 else (None, None)


def _parse_as_of(text: str) -> datetime | None:
    m = re.search(r"As of\s+(.+)$", text.strip())
    if not m:
        return None
    try:
        return datetime.strptime(m.group(1).strip(), "%a, %b %d, %Y %I:%M %p")
    except ValueError:
        return None


def _parse_date(text: str) -> date | None:
    try:
        return datetime.strptime(text.strip(), "%b %d, %Y").date()
    except ValueError:
        return None


def _fin_table(table: Tag) -> tuple[list[str], dict[str, dict[str, float | None]]]:
    """Financial table: header ['', '2026', '2025'...] and rows like ['EPS', '56.35', ...]
    -> (periods, {'EPS': {'2026': 56.35, ...}})."""
    periods = [th.get_text(strip=True) for th in table.select("thead th")][1:]
    rows: dict[str, dict[str, float | None]] = {}
    for tr in table.select("tbody tr"):
        cells = [td.get_text(" ", strip=True) for td in tr.select("td")]
        if len(cells) < 2:
            continue
        rows[cells[0]] = {p: to_number(v) for p, v in zip(periods, cells[1:])}
    return periods, rows


def _parse_change(soup: BeautifulSoup) -> tuple[float | None, float | None]:
    """Today's change in Rs and in %.

    PSX shows the percent in brackets, e.g. "-0.24 (-0.08%)" or "0.24 (0.08%)". Those brackets
    are decoration, NOT accounting-style negatives, so they are removed before parsing.
    The sign always follows the Rs change, so a rising stock can never show a negative %.
    """
    box = soup.select_one(".quote__change")
    if box is None:
        return None, None
    value_el = box.select_one(".change__value")
    pct_el = box.select_one(".change__percent")
    if value_el is not None and pct_el is not None:
        change = to_number(value_el.get_text())
        pct = to_number(pct_el.get_text().replace("(", " ").replace(")", " "))
    else:  # fallback if the inner markup changes: "<change> (<pct>%)"
        nums = _numbers(box.get_text(" ", strip=True).replace("(", " ").replace(")", " "))
        change = nums[0] if nums else None
        pct = nums[1] if len(nums) > 1 else None
    if change is not None and pct is not None and change != 0:
        pct = abs(pct) if change > 0 else -abs(pct)
    return change, pct


def parse_company_page(html: bytes, symbol: str) -> CompanyPage:
    soup = BeautifulSoup(html, "lxml")
    quote = soup.select_one("#quote")
    close_el = soup.select_one(".quote__close")
    name_el = soup.select_one(".quote__name")
    if quote is None or close_el is None or name_el is None:
        raise ParseError(f"{symbol}: company page has no quote section (unknown symbol or markup changed)")

    tags = [t.get_text(strip=True) for t in name_el.select(".tag")]
    for t in name_el.select(".tag"):
        t.extract()  # leave only the company name
    change, change_pct = _parse_change(soup)
    sector_el = soup.select_one(".quote__sector")
    date_el = soup.select_one(".quote__date")

    stats = _stat_pairs(soup.select_one("#statsTab"))
    circuit = _range(_first(stats, "circuit breaker"))
    week52 = _range(_first(stats, "52-week range"))

    equity = _stat_pairs(soup.select_one("#equity"))
    free_float = [v for lab, v in equity if lab == "free float"]
    cap_thousands = to_number(next((v for lab, v in equity if lab.startswith("market cap")), None))

    page = CompanyPage(
        symbol=symbol.upper(),
        name=name_el.get_text(" ", strip=True),
        sector=sector_el.get_text(" ", strip=True).title() if sector_el else None,
        price=to_number(close_el.get_text()),
        change=change,
        change_pct=change_pct,
        as_of=_parse_as_of(date_el.get_text(" ", strip=True)) if date_el else None,
        open=to_number(_first(stats, "open")),
        high=to_number(_first(stats, "high")),
        low=to_number(_first(stats, "low")),
        volume=_int(_first(stats, "volume")),
        ldcp=to_number(_first(stats, "ldcp")),
        circuit_low=circuit[0],
        circuit_high=circuit[1],
        week52_low=week52[0],
        week52_high=week52[1],
        pe_ttm=to_number(_first(stats, "p/e ratio (ttm)")),
        ytd_change_pct=to_number(_first(stats, "ytd change")),
        one_year_change_pct=to_number(_first(stats, "1-year change")),
        market_cap=cap_thousands * 1000 if cap_thousands is not None else None,
        shares=_int(next((v for lab, v in equity if lab == "shares"), None)),
        free_float_shares=_int(free_float[0]) if len(free_float) >= 1 else None,
        free_float_pct=to_number(free_float[1]) if len(free_float) >= 2 else None,
        tags=tags,
    )

    # Announcements: three tables in the order of the tabs Financial Results | Board Meetings | Others.
    kinds = ["results", "board_meeting", "other"]
    tables = soup.select("#announcementsTab table")
    for kind, table in zip(kinds, tables):
        for tr in table.select("tbody tr"):
            cells = tr.select("td")
            published = _parse_date(cells[0].get_text()) if cells else None
            if published is None or len(cells) < 2:
                continue
            doc = next(
                (a["href"] for a in tr.select("a[href]") if a["href"].startswith("/download")), None
            )
            page.announcements.append(
                Announcement(published, cells[1].get_text(" ", strip=True), kind, BASE_URL + doc if doc else None)
            )

    # Financials: annual table has year headers ('2026'), quarterly has 'Q1 2027'.
    for table in soup.select("#financialTab table"):
        periods, rows = _fin_table(table)
        if periods and periods[0].startswith("Q"):
            page.quarterly = rows
        elif periods:
            page.annual = rows
    return page


def parse_kse100_page(html: bytes) -> list[IndexConstituent]:
    soup = BeautifulSoup(html, "lxml")
    table = soup.select_one("table")
    if table is None:
        raise ParseError("KSE-100 page has no table (markup changed?)")
    headers = [th.get_text(" ", strip=True).upper() for th in table.select("thead th")]
    want = ["SYMBOL", "NAME", "LDCP", "CURRENT", "CHANGE", "CHANGE (%)", "IDX WTG (%)", "IDX POINT", "VOLUME"]
    if headers[: len(want)] != want:
        raise ParseError(f"KSE-100 table columns changed: {headers}")

    out: list[IndexConstituent] = []
    for tr in table.select("tbody tr"):
        c = [td.get_text(" ", strip=True) for td in tr.select("td")]
        if len(c) < 9:
            continue
        # The symbol cell also holds a separate "XD" badge; read the bare symbol from <strong>/data-order.
        cell = tr.select("td")[0]
        strong = cell.select_one("strong")
        symbol = (strong.get_text(strip=True) if strong else cell.get("data-order") or c[0].split()[0]).upper()
        ex_dividend = any(t.get_text(strip=True) == "XD" for t in cell.select(".tag"))
        values = [to_number(x) for x in c[2:8]]
        if any(v is None for v in values):
            continue  # e.g. a halted stock with no price today
        out.append(
            IndexConstituent(
                symbol=symbol,
                name=c[1],
                ldcp=values[0],
                price=values[1],
                change=values[2],
                change_pct=values[3],
                index_weight_pct=values[4],
                index_points=values[5],
                volume=_int(c[8]) or 0,
                free_float_m=to_number(c[9]) if len(c) > 9 else None,
                market_cap_m=to_number(c[10]) if len(c) > 10 else None,
                ex_dividend=ex_dividend,
            )
        )
    return out


def _cell_value(td: Tag) -> float | None:
    """Screener cells carry the exact number in `data-order` ("1333373822568"); the visible
    text is rounded ("1.3T"), so prefer the attribute."""
    raw = td.get("data-order")
    if raw is None:
        return to_number(td.get_text(" ", strip=True))
    try:
        return float(raw)
    except ValueError:
        return None


def parse_screener_page(html: bytes) -> list[ScreenerRow]:
    soup = BeautifulSoup(html, "lxml")
    table = soup.select_one("table")
    if table is None:
        raise ParseError("screener page has no table (markup changed?)")
    headers = [th.get_text(" ", strip=True).upper() for th in table.select("thead th")]
    want = ["SYMBOL", "SECTOR", "LISTED IN", "MARKET CAP.", "PRICE", "CHANGE (%)"]
    if headers[: len(want)] != want or len(headers) < 11:
        raise ParseError(f"screener table columns changed: {headers}")

    # Sector codes -> names come from the sector dropdown ("0807" -> "Commercial Banks").
    sectors: dict[str, str] = {}
    for option in soup.select("select option"):
        code = (option.get("value") or "").strip()
        if re.fullmatch(r"0\d{3}", code):
            sectors[code] = option.get_text(" ", strip=True).title()
    if not sectors:
        raise ParseError("screener page has no sector list (markup changed?)")

    rows: list[ScreenerRow] = []
    for tr in table.select("tbody tr"):
        td = tr.select("td")
        if len(td) < 11:
            continue
        strong = td[0].select_one("strong")
        link = td[0].select_one("a")
        symbol = (strong.get_text(strip=True) if strong else td[0].get("data-order", "")).upper()
        price = _cell_value(td[4])
        if not symbol or price is None or price <= 0:
            continue  # suspended listings with no price
        pe = _cell_value(td[7])
        cap = _cell_value(td[3])
        free_float = _cell_value(td[9])
        volume = _cell_value(td[10])
        rows.append(
            ScreenerRow(
                symbol=symbol,
                name=(link.get("data-title") if link else None) or symbol,
                sector=sectors.get(td[1].get_text(strip=True)),
                listed_in=tuple(x.strip() for x in td[2].get_text(strip=True).split(",") if x.strip()),
                price=price,
                change_pct=_cell_value(td[5]),
                market_cap=cap or None,
                year_change_pct=_cell_value(td[6]) or None,  # 0.00 means "no figure" here
                pe_ttm=pe or None,  # 0 = loss-making or not available
                dividend_yield=_cell_value(td[8]),
                free_float_shares=int(free_float) if free_float else None,
                avg_volume_30d=int(volume) if volume else None,
                ex_dividend=any(t.get_text(strip=True) == "XD" for t in td[0].select(".tag")),
            )
        )
    return rows


# ------------------------------------------------------------------ daily market summary file
# PSX publishes one file per trading day at /download/mkt_summary/YYYY-MM-DD.Z (a public download on its
# Downloads page). Despite the .Z name it is a ZIP holding one text file ("closing11.lis") with a line per
# security:  04DEC2026|OGDC|0820|Oil & Gas Dev|307.0|308.2|305.95|306.85|1431214|306.34|||
#            day       symbol sector name      open  high  low    close  volume  previous close
MAX_FILE_BYTES = 1_000_000        # the real file is ~23 KB zipped; anything far bigger is not that file
MAX_UNZIPPED_BYTES = 5_000_000    # ~73 KB unzipped in reality; refuses a "zip bomb"


def parse_closing_file(content: bytes, day: date) -> list[DailyClose]:
    """The closing prices of every share in one day's market summary file.

    Raises ParseError if the file is not a small ZIP with one .lis text file, or if its lines are for a
    different day than asked (so a wrong or stale file can never be saved under the wrong date). Lines that
    are not shares (futures contracts) or have no usable close are left out. A share that did not trade that
    day is not in the file, so it gets no row for that day: nothing is filled in.
    """
    if len(content) > MAX_FILE_BYTES:
        raise ParseError(f"market summary file is {len(content)} bytes, far bigger than expected")
    try:
        archive = zipfile.ZipFile(io.BytesIO(content))
    except zipfile.BadZipFile as exc:
        raise ParseError("market summary file is not a ZIP archive (an error page?)") from exc
    with archive:
        names = [i for i in archive.infolist() if not i.is_dir()]
        if len(names) != 1 or not names[0].filename.lower().endswith(".lis"):
            raise ParseError(f"market summary file holds {[i.filename for i in names]}, expected one .lis file")
        if names[0].file_size > MAX_UNZIPPED_BYTES:
            raise ParseError("market summary file unzips to more than 5 MB")
        with archive.open(names[0]) as fh:
            text = fh.read(MAX_UNZIPPED_BYTES + 1).decode("latin-1")
    if len(text) > MAX_UNZIPPED_BYTES:
        raise ParseError("market summary file unzips to more than 5 MB")

    want = day.strftime("%d%b%Y").upper()  # 04DEC2026
    out: list[DailyClose] = []
    seen_days: set[str] = set()
    for line in text.splitlines():
        cells = [c.strip() for c in line.split("|")]
        if len(cells) < 10 or not cells[0]:
            continue
        seen_days.add(cells[0].upper())
        symbol = cells[1].upper()
        if not re.fullmatch(r"[A-Z0-9]{1,12}", symbol):  # OGDC-JAN, KSE30-DEC...: futures contracts, not shares
            continue
        o, h, lo, c, v, prev = (to_number(x) for x in cells[4:10])
        if c is None or c <= 0:
            continue
        traded = all(x is not None and x > 0 for x in (o, h, lo)) and h >= lo and lo <= c <= h
        out.append(DailyClose(
            symbol=symbol, day=day, sector_code=cells[2],
            open=o if traded else None, high=h if traded else None, low=lo if traded else None,
            close=c, volume=int(v) if v is not None and v >= 0 else 0, ldcp=prev if prev and prev > 0 else None,
        ))
    if seen_days and seen_days != {want}:
        raise ParseError(f"market summary file is for {sorted(seen_days)}, not {want}")
    if not out:
        raise ParseError("market summary file had no share prices")
    return out
