"""News headlines from public RSS feeds (PLAN 1, phase 7).

Rules (CLAUDE.md):
- Only the scheduler's `refresh_news` job uses `NewsClient`. A user request reads SQLite and never gets here.
- Polite: a descriptive User-Agent, at least `min_interval` seconds between requests, a timeout, a size
  cap, no retry after a refusal, and the saved copy of a feed is reused until it is `cache_minutes` old.
- If a feed answers 403/404/429 or anything but 200, it is left out and the job says so. We never try to
  get around a block.
- We keep only: source, date, headline and link. Article text is never stored or shown.

Safe parsing: a feed is untrusted input. Document type declarations and entities are refused outright
(that closes the "billion laughs" and external-entity tricks), the size is capped, and only http(s) links
are kept (a `javascript:` link in a headline list would otherwise become a clickable script).

Matching a headline to a company is deliberately conservative. A missed match only means one headline is
not shown on a stock page; a wrong match would put an unrelated story under a company. So:
  1. an exact listed ticker written in capitals as its own word (3+ letters, not a common acronym), or
  2. the company's own name (2+ words, e.g. "Lucky Cement", "Habib Bank") appearing as a phrase.
A headline that matches more than three companies is a round-up, so it is linked to none.
"""

from __future__ import annotations

import html
import re
import threading
import time
import unicodedata
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Callable
from urllib.parse import urlsplit

import httpx

USER_AGENT = "PSX-Briefing-Student-Project/0.1 (university coursework; low request rate)"
_HEADERS = {"User-Agent": USER_AGENT, "Accept": "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8"}
MAX_TITLE = 240
MAX_URL = 500
MAX_TICKERS = 3


class FeedError(RuntimeError):
    """A feed could not be fetched or understood. The message is safe to show to the student."""


@dataclass(frozen=True)
class NewsItem:
    title: str
    url: str
    source: str
    published_at: str  # UTC, "2026-12-02T18:20:01Z"


# ------------------------------------------------------------------ fetching
class NewsClient:
    """Polite downloader for RSS feeds. One request at a time, spaced out."""

    def __init__(
        self,
        min_interval: float = 2.0,
        timeout: float = 15.0,
        max_bytes: int = 2_000_000,
        client: httpx.Client | None = None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ):
        self._min_interval = min_interval
        self._max_bytes = max_bytes
        self._sleep = sleep
        self._clock = clock
        self._http = client or httpx.Client(timeout=timeout, follow_redirects=True)
        self._lock = threading.Lock()
        self._last = float("-inf")

    def fetch(self, url: str) -> bytes:
        if not _is_http_url(url):
            raise FeedError("The feed address is not an http(s) link.")
        with self._lock:
            wait = self._min_interval - (self._clock() - self._last)
            if wait > 0:
                self._sleep(wait)
            try:
                with self._http.stream("GET", url, headers=_HEADERS) as resp:
                    self._last = self._clock()
                    if resp.status_code != 200:  # a refusal is final: no retry, no workaround
                        raise FeedError(f"the site answered HTTP {resp.status_code}")
                    if not _is_http_url(str(resp.url)):
                        raise FeedError("the feed redirected to a non-http address")
                    body = bytearray()
                    for chunk in resp.iter_bytes():
                        body.extend(chunk)
                        if len(body) > self._max_bytes:
                            raise FeedError("the feed is larger than the safety limit")
                    return bytes(body)
            except httpx.HTTPError as exc:
                self._last = self._clock()
                raise FeedError(f"could not reach the site ({type(exc).__name__})") from exc

    def close(self) -> None:
        self._http.close()


# ------------------------------------------------------------------ parsing
def _is_http_url(url: str | None) -> bool:
    if not url or len(url) > MAX_URL or any(c.isspace() or ord(c) < 32 for c in url):
        return False
    try:
        parts = urlsplit(url)
    except ValueError:
        return False
    return parts.scheme in ("http", "https") and bool(parts.netloc)


_TAGS = re.compile(r"<[^>]+>")
_ZERO_WIDTH = dict.fromkeys(map(ord, "­​‌‍⁠﻿"), None)


def clean_title(text: str | None) -> str:
    """Plain one-line text: no tags, no hidden characters, no HTML entities left over."""
    t = html.unescape(text or "")
    t = _TAGS.sub(" ", t).translate(_ZERO_WIDTH)
    t = unicodedata.normalize("NFKC", t)
    t = "".join(c if c.isprintable() else " " for c in t)
    t = " ".join(t.split())
    return t if len(t) <= MAX_TITLE else t[: MAX_TITLE - 1].rstrip() + "…"


def _parse_date(text: str | None) -> datetime | None:
    if not text:
        return None
    text = text.strip()
    try:
        dt = parsedate_to_datetime(text)  # RSS: "Wed, 02 Dec 2026 18:20:01 +0000"
    except (TypeError, ValueError):
        try:
            dt = datetime.fromisoformat(text.replace("Z", "+00:00"))  # Atom
        except ValueError:
            return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


_PROLOG_ITEM = re.compile(r"\s*(?:<\?.*?\?>|<!--.*?-->)", re.S)


def _safe_xml(body: bytes) -> ET.Element:
    """Parse XML but refuse any DOCTYPE (entities can only be declared inside one).

    A document type declaration is only legal before the root element, so it is enough to look at what comes
    after the XML declaration and any comments. Undefined entities such as &x; then make the parser fail.
    Only UTF-8 is accepted, so the check cannot be sidestepped by an encoding the check does not read.
    """
    try:
        text = body.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise FeedError("the feed is not UTF-8 text") from exc
    pos = 0
    while True:
        m = _PROLOG_ITEM.match(text, pos)
        if not m:
            break
        pos = m.end()
    if text[pos:].lstrip().startswith("<!"):
        raise FeedError("the feed uses XML features that are not allowed (DOCTYPE or entities)")
    try:
        return ET.fromstring(text.encode("utf-8"))
    except ET.ParseError as exc:
        raise FeedError("the feed is not valid XML") from exc


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1] if isinstance(tag, str) else ""


def _child_text(el: ET.Element, name: str) -> str | None:
    for c in el:
        if _local(c.tag) == name:
            return c.text
    return None


def _atom_link(el: ET.Element) -> str | None:
    for c in el:
        if _local(c.tag) == "link":
            if c.get("rel") in (None, "alternate") and c.get("href"):
                return c.get("href")
    return None


def parse_feed(body: bytes, source: str, now: datetime, max_age_days: int = 14, max_items: int = 40) -> list[NewsItem]:
    """RSS 2.0 or Atom -> headlines. Items without a usable title, http(s) link or date are skipped, as are
    items older than `max_age_days` or dated in the future."""
    root = _safe_xml(body)
    kind = _local(root.tag)
    if kind == "rss":
        entries = [e for e in root.iter() if _local(e.tag) == "item"]
    elif kind == "feed":
        entries = [e for e in root if _local(e.tag) == "entry"]
    else:
        raise FeedError("the feed is neither RSS nor Atom")
    oldest = now - timedelta(days=max_age_days)
    newest = now + timedelta(days=1)
    out: list[NewsItem] = []
    seen: set[str] = set()
    for e in entries:
        title = clean_title(_child_text(e, "title"))
        link = (_child_text(e, "link") or _atom_link(e) or "").strip()
        when = _parse_date(_child_text(e, "pubDate") or _child_text(e, "published") or _child_text(e, "updated"))
        if not title or not _is_http_url(link) or when is None or not (oldest <= when <= newest) or link in seen:
            continue
        seen.add(link)
        out.append(NewsItem(title, link, source, when.strftime("%Y-%m-%dT%H:%M:%SZ")))
        if len(out) >= max_items:
            break
    return out


# ------------------------------------------------------------------ linking headlines to companies
# Capitalised words that are real acronyms in business news. If one of these is also a listed ticker, it is
# far more likely to mean the acronym than the company, so it is never matched by capitals alone.
COMMON_ACRONYMS = frozenset("""
AI ALL AND ARE BUT CEO CFO COO CPI ECC EPS ETF EU FATF FBR FDI FED FY GDP GST IMF IPO IT LNG LPG MD MOU NAB NBP NEPRA
NEW NOT NOW OGRA OIL ONE OPEC PIA PKR PM PPP PSX PTI RS SBP SECP SME THE UAE UK UN US USA USD VAT WHO WTO YOY
""".split())

_SUFFIXES = {"limited", "ltd", "company", "co", "corporation", "corp", "plc", "pvt", "private", "(pvt)", "inc"}
_NON_WORD = re.compile(r"[^a-z0-9 ]+")
_CAPS_TOKEN = re.compile(r"(?<![A-Za-z0-9])[A-Z][A-Z0-9]{2,11}(?![A-Za-z0-9])")


def _norm(text: str) -> str:
    t = unicodedata.normalize("NFKC", text).lower().replace("&", " ").replace("’", "'")
    return " ".join(_NON_WORD.sub(" ", t.replace("'", "")).split())


def company_phrase(name: str | None) -> str | None:
    """"Lucky Cement Limited" -> "lucky cement". None if the name is too short to be distinctive (one word),
    or is a rights issue / preference line such as "Fauji Foods Ltd(R)"."""
    if not name or re.search(r"\((r|p)\d*\)", name.lower()):
        return None
    words = [w for w in _norm(name).split() if w not in _SUFFIXES]
    return " ".join(words) if len(words) >= 2 else None


class TickerMatcher:
    """Built once per job run from the `symbols` table."""

    def __init__(self, listings: dict[str, str | None]):
        self._symbols = {s for s in listings if len(s) >= 3 and s not in COMMON_ACRONYMS}
        phrases: dict[str, set[str]] = {}
        for sym, name in listings.items():
            p = company_phrase(name)
            if p:
                phrases.setdefault(p, set()).add(sym)
        # A phrase shared by several listings (e.g. an ordinary and a preference line) names no single company.
        self._phrases = {p: next(iter(s)) for p, s in phrases.items() if len(s) == 1}

    def match(self, title: str) -> list[str]:
        found: dict[str, tuple[int, int]] = {}  # symbol -> (words, 1 if by name else 0), for sub-phrase removal
        letters = [c for c in title if c.isalpha()]
        mixed_case = any(c.islower() for c in letters)  # in an ALL-CAPS headline capitals say nothing
        if mixed_case:
            for tok in _CAPS_TOKEN.findall(title):
                if tok in self._symbols:
                    found[tok] = (1, 0)
        padded = f" {_norm(title)} "
        spans: dict[str, str] = {}
        for phrase, sym in self._phrases.items():
            if f" {phrase} " in padded:
                found[sym] = (len(phrase.split()), 1)
                spans[sym] = phrase
        # "Fauji Fertilizer Bin Qasim" also contains "Fauji Fertilizer": keep only the longer company name.
        for sym, phrase in list(spans.items()):
            if any(other != sym and phrase in spans[other] and phrase != spans[other] for other in spans):
                found.pop(sym, None)
        symbols = sorted(found)
        return symbols if len(symbols) <= MAX_TICKERS else []
