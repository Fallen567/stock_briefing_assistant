"""Phase 7: Ask (intent matcher + API), news feeds (parsing, safety, matching, job), stock chart endpoint."""

import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import httpx
import pytest
from fastapi.testclient import TestClient

from app import storage
from app.data import news_rss
from app.data.base import IndexSnapshot
from app.data.news_rss import FeedError, NewsClient, TickerMatcher, parse_feed
from app.data.psx_parsers import parse_company_page, parse_kse100_page, parse_screener_page
from app.db import connect, init_db
from app.jobs import Jobs
from app.market_hours import MarketCalendar
from app.services import briefing as bf
from app.services import history as hist
from app.services import insights, intents
from app.services import portfolio as pf_svc
from app.settings import get_settings, load_insights_config, load_market_config

FX = Path(__file__).parent / "fixtures"
PKT = ZoneInfo("Asia/Karachi")
CFG = load_insights_config()
MARKET_CFG = load_market_config()
CAL = MarketCalendar(MARKET_CFG)
FRI_EVENING = datetime(2026, 11, 27, 17, 0, tzinfo=PKT)  # the market closed at 16:30
FETCHED = "2026-11-27T11:45:00Z"  # 16:45 Karachi
BANNED = [w.lower() for w in CFG["banned_words"]]
NEWS_NOW = datetime(2026, 12, 3, 6, 0, tzinfo=timezone.utc)


def banned_in(text: str) -> list[str]:
    return [w for w in BANNED if re.search(rf"(?<![A-Za-z]){re.escape(w)}(?![A-Za-z])", text, re.IGNORECASE)]


@pytest.fixture(scope="module")
def pages():
    return (parse_screener_page((FX / "screener.html").read_bytes()),
            IndexSnapshot(parse_kse100_page((FX / "indices_KSE100.html").read_bytes())))


@pytest.fixture
def conn(pages):
    c = connect(":memory:")
    init_db(c)
    storage.upsert_screener(c, pages[0])
    storage.upsert_index_snapshot(c, pages[1])
    for sym in ("OGDC", "HBL"):
        storage.upsert_company_page(c, parse_company_page((FX / f"company_{sym}.html").read_bytes(), sym))
    c.execute("UPDATE quotes SET fetched_at=?", (FETCHED,))
    c.commit()
    return c


@pytest.fixture
def empty():
    c = connect(":memory:")
    init_db(c)
    return c


def rich(conn):
    for sym, shares in (("OGDC", 500), ("HBL", 300), ("LUCK", 100), ("ENGROH", 400), ("SYS", 150), ("BAFL", 1000), ("MEBL", 200)):
        pf_svc.add_lot(conn, sym, shares, 100.0, date(2026, 6, 1))
    conn.execute("UPDATE quotes SET ldcp=60, price=64.5, change=4.5, change_pct=7.5, circuit_low=55.5, circuit_high=64.5 WHERE symbol='BAFL'")
    conn.execute("INSERT INTO announcements(symbol, date, title, kind) VALUES ('HBL','2026-11-26','Board Meeting','board_meeting')")
    conn.commit()


def ask(c, q, **kw):
    return intents.answer(c, CFG, CAL, q, now=kw.pop("now", FRI_EVENING), **kw)


def text_of(reply) -> str:
    return " ".join(s["text"] for s in reply["sentences"])


# ================================================================== Ask: matching
def test_stock_by_symbol_and_company_name(conn):
    rich(conn)
    for q, symbol in (("tell me about ogdc", "OGDC"), ("How's Lucky Cement doing?", "LUCK"), ("hbl", "HBL"),
                      ("what about Habib Bank", "HBL"), ("meezan bank please", "MEBL")):
        r = ask(conn, q)
        assert (r["intent"], r["symbol"]) == ("stock", symbol), q
        assert r["link"]["to"] == f"/stock/{symbol}"
        assert r["candidates"] == []


def test_a_name_that_fits_several_companies_is_never_guessed(conn):
    for q, must_include in (("engro", {"ENGRO", "EFERT"}), ("lucky", {"LUCK", "LCI"}), ("habib", {"HBL", "HMB"})):
        r = ask(conn, q)
        assert r["intent"] == "ambiguous" and r["symbol"] is None, q
        assert must_include <= {c["symbol"] for c in r["candidates"]}, q
        assert len(r["candidates"]) <= intents.MAX_CANDIDATES
        assert "which did you mean" in text_of(r).lower()


def test_choosing_a_candidate_resolves_it_without_matching_the_name_again(conn):
    r = ask(conn, "how is engro doing", symbol="EFERT")
    assert r["intent"] == "stock" and r["symbol"] == "EFERT"
    assert ask(conn, "how is engro doing", symbol="NOPE")["intent"] == "ambiguous"  # an unknown pick is ignored


def test_a_typo_is_only_ever_a_suggestion(conn):
    r = ask(conn, "luckey cement")
    assert r["intent"] == "suggest" and r["symbol"] is None
    assert "LUCK" in [c["symbol"] for c in r["candidates"]]


def test_unknown_company_and_unknown_question(conn):
    assert ask(conn, "tell me about banana split")["intent"] == "not_found"
    r = ask(conn, "xyzzy plugh")
    assert r["intent"] == "not_found" and "OGDC" in text_of(r)
    r = ask(conn, "!!!")
    assert r["intent"] == "unknown" and "portfolio" in text_of(r)  # says what it CAN answer
    assert ask(conn, "this one")["intent"] == "unknown"
    assert "not sure which stock" in text_of(ask(conn, "this one"))


def test_this_one_means_the_stock_being_looked_at(conn):
    r = ask(conn, "tell me about this one", context_symbol="ogdc")
    assert r["intent"] == "stock" and r["symbol"] == "OGDC"
    assert ask(conn, "tell me about this one", context_symbol="NOPE")["intent"] == "unknown"


def test_portfolio_market_unusual_notices_sectors_and_comparison(conn):
    rich(conn)
    expect = {
        "how is my portfolio doing": "portfolio", "what's my portfolio up to": "portfolio", "How is the market today?": "market",
        "kse-100 today": "market", "anything unusual today": "unusual", "what needs my attention": "unusual",
        "any recent notices": "notices", "upcoming announcements": "notices", "what is my sector exposure": "sectors",
        "am I diversified": "sectors", "compare my portfolio with the kse-100": "vs_market", "portfolio vs market": "vs_market",
        "help": "help", "what can you do": "help",
    }
    for q, intent in expect.items():
        assert ask(conn, q)["intent"] == intent, q
    portfolio = ask(conn, "how is my portfolio doing")
    assert "Your portfolio is up" in text_of(portfolio) and portfolio["link"]["to"] == "/portfolio"
    assert "BAFL reached its daily upper price limit" in text_of(ask(conn, "anything unusual"))
    assert "HBL published a board meeting notice" in text_of(ask(conn, "recent notices"))
    vs = ask(conn, "compare with the market")
    assert "KSE-100 changed" in text_of(vs) and "The gap between them" in text_of(vs)


def test_navigation_phrases_are_recognised(conn):
    for q, to in (("open portfolio", "/portfolio"), ("go to holdings", "/holdings"), ("open settings page", "/settings"),
                  ("go home", "/"), ("take me to my portfolio", "/portfolio")):
        r = ask(conn, q)
        assert r["intent"] == "navigate" and r["link"]["to"] == to, q
    r = ask(conn, "open lucky cement")
    assert r["intent"] == "navigate" and r["link"]["to"] == "/stock/LUCK"
    assert ask(conn, "how is my portfolio doing")["intent"] == "portfolio"  # a question, not a command


def test_loose_word_match_loses_to_a_clear_keyword(conn):
    rich(conn)
    assert ask(conn, "oil and gas sector exposure")["intent"] == "sectors"


# ================================================================== Ask: advice and honesty
ADVICE = ["should I buy OGDC", "is lucky cement a good buy", "sell HBL?", "hold or sell engro", "will OGDC go up tomorrow",
          "recommend a stock", "is hbl overvalued", "give me a tip", "what is the price target for ogdc",
          "should i invest in meezan bank", "Is it cheap?"]


@pytest.mark.parametrize("q", ADVICE)
def test_advice_questions_get_a_clear_no_advice_reply(conn, q):
    r = ask(conn, q)
    assert r["intent"] == "advice"
    text = text_of(r)
    assert "can't tell you what to do" in text and "Information only, not investment advice." in text
    assert banned_in(text) == [] and banned_in(" ".join(s["speech"] for s in r["sentences"])) == []
    # nothing the user typed is echoed back
    for word in re.findall(r"[a-z]+", q.lower()):
        if word in ("buy", "sell", "hold", "should", "recommend", "cheap", "overvalued", "tip"):
            assert not re.search(rf"\b{word}\b", text.lower()), (q, word)


def test_advice_offers_facts_about_the_named_stock(conn):
    r = ask(conn, "should I buy OGDC")
    assert r["symbol"] == "OGDC" and r["link"]["to"] == "/stock/OGDC"
    assert "For OGDC, I can tell you how it moved today" in text_of(r)
    assert r["follow_ups"][0] == {"label": "How is OGDC doing?", "q": "how is ogdc doing", "symbol": "OGDC"}
    assert ask(conn, "will ogdc go up")["symbol"] == "OGDC"  # found even with extra words around the symbol
    assert ask(conn, "should I buy engro")["candidates"], "an ambiguous name still lists the candidates"


def test_no_banned_word_in_any_answer(conn, empty):
    rich(conn)
    queries = ADVICE + ["help", "how is my portfolio doing", "market", "unusual", "notices", "sector exposure", "vs market",
                        "engro", "lucky", "habib", "luckey cement", "banana", "ogdc", "hbl", "lucky cement", "open portfolio",
                        "bank", "cement", "oil", "ask me anything", "", "this one"]
    for c in (conn, empty):
        for q in queries:
            r = ask(c, q)
            blobs = [s["text"] for s in r["sentences"]] + [s["speech"] for s in r["sentences"]]
            blobs += [f["label"] for f in r["follow_ups"]] + [(r["link"] or {}).get("label", "")]
            blobs += [f"{x['name']} {x['symbol']}" for x in r["candidates"]]
            assert banned_in(" ".join(blobs)) == [], (q, blobs)
    for t in intents.all_ask_text():
        assert banned_in(t) == [], t
    for t in intents.ASK_TEMPLATES.values():  # templates hold no digits (numbers come from computed facts)
        assert not re.search(r"(?<![-\w])\d+(?![-\w])", re.sub(r"\{[^}]*\}", "", t)), t


def test_speech_carries_the_same_numbers_as_the_text(conn):
    rich(conn)
    for q in ("ogdc", "how is my portfolio doing", "market today", "anything unusual", "sector exposure", "compare with market"):
        for s in ask(conn, q)["sentences"]:
            assert s["speech"] == bf.speechify(s["text"])
            nums = lambda t: re.findall(r"\d[\d,]*(?:\.\d+)?", t)  # noqa: E731
            assert nums(s["text"]) == nums(s["speech"]), s


def test_the_same_question_always_gives_the_same_answer(conn):
    rich(conn)
    assert ask(conn, "How's the Market today?") == ask(conn, "how s the market today")
    assert ask(conn, "ogdc") == ask(conn, "  OGDC  ")


# ================================================================== Ask: states
def test_no_holdings_says_so_and_points_to_holdings(conn):
    r = ask(conn, "how is my portfolio doing")
    assert "not added any holdings" in text_of(r) and r["link"]["to"] == "/holdings"
    assert "not added any holdings" in text_of(ask(conn, "anything unusual"))
    assert ask(conn, "ogdc")["sentences"][-3]["text"] if False else "OGDC is not one of your holdings." in text_of(ask(conn, "ogdc"))


def test_no_prices_at_all(empty):
    for q in ("how is the market today", "compare with the kse-100", "anything unusual"):
        assert "No prices have been saved yet" in text_of(ask(empty, q)), q
    r = ask(empty, "ogdc")
    assert r["intent"] == "not_found"  # nothing is listed yet either
    empty.execute("INSERT INTO symbols(symbol, name) VALUES ('OGDC','Oil & Gas Development Company Limited')")
    r = ask(empty, "ogdc")
    assert r["intent"] == "stock" and "No price is saved for OGDC yet" in text_of(r)


def test_old_prices_are_said_to_be_old(conn):
    rich(conn)
    morning = datetime(2026, 11, 30, 12, 0, tzinfo=PKT)  # Monday midday: the market is open, the saved prices are 3 days old
    r = ask(conn, "how is my portfolio doing", now=morning)
    assert "older than expected" in text_of(r) and r["data"]["stale"] is True
    r = ask(conn, "how is my portfolio doing")
    assert "The market is closed. Prices were last checked at 16:45 PKT on 27 Nov." in text_of(r) and r["data"]["stale"] is False


def test_input_is_capped_and_cleaned():
    assert len(intents.normalise("a" * 5000)) == 5000  # normalise itself keeps all; answer() cuts at MAX_QUERY
    assert intents.normalise("How's  the KSE-100 doing?!") == "how the kse100 doing"
    assert intents.normalise("<script>alert(1)</script>") == "script alert 1 script"


# ================================================================== Ask: HTTP API
@pytest.fixture
def client(tmp_path, monkeypatch, pages):
    db = tmp_path / "ask.db"
    c = connect(db)
    init_db(c)
    storage.upsert_screener(c, pages[0])
    storage.upsert_index_snapshot(c, pages[1])
    pf_svc.add_lot(c, "OGDC", 10, 100.0, date(2026, 6, 1))
    c.close()
    monkeypatch.setenv("RUN_SCHEDULER", "false")
    monkeypatch.setenv("DATABASE_PATH", str(db))
    get_settings.cache_clear()
    from app.main import create_app

    with TestClient(create_app()) as tc:
        yield tc
    get_settings.cache_clear()


def test_ask_endpoint_post_and_get_agree(client):
    a = client.post("/api/ask", json={"q": "how is my portfolio doing"}).json()
    b = client.get("/api/ask", params={"q": "how is my portfolio doing"}).json()
    assert a["intent"] == "portfolio" and a["sentences"] == b["sentences"]
    assert set(a) >= {"intent", "sentences", "link", "follow_ups", "symbol", "candidates", "disclaimer"}
    assert all({"id", "text", "speech"} <= set(s) for s in a["sentences"])


def test_ask_endpoint_rejects_empty_and_long_input_readably(client):
    for body in ({"q": ""}, {"q": "   "}, {"q": "x" * 201}, {}):
        r = client.post("/api/ask", json=body)
        assert r.status_code == 422, body
    assert client.post("/api/ask", json={"q": "   "}).json()["detail"] == "Type or say a question first."
    assert client.get("/api/ask", params={"q": "x" * 201}).status_code == 422
    assert "x" * 50 not in client.post("/api/ask", json={"q": "x" * 300}).text  # a too-long question is not echoed
    ok = client.post("/api/ask", json={"q": "x" * 200})
    assert ok.status_code == 200


def test_ask_endpoint_context_and_symbol(client):
    r = client.post("/api/ask", json={"q": "tell me about this one", "context_symbol": "HBL"}).json()
    assert r["intent"] == "stock" and r["symbol"] == "HBL"
    r = client.post("/api/ask", json={"q": "engro", "symbol": "EFERT"}).json()
    assert r["symbol"] == "EFERT"


# ================================================================== News: parsing
def feed(name):
    return (FX / f"feed_{name}.xml").read_bytes()


@pytest.mark.parametrize("name,source,minimum", [("brecorder", "Business Recorder", 10), ("dawn", "Dawn Business", 10),
                                                  ("propakistani", "ProPakistani", 8)])
def test_saved_real_feeds_parse(name, source, minimum):
    items = parse_feed(feed(name), source, NEWS_NOW)
    assert len(items) >= minimum
    for it in items:
        assert it.source == source and it.url.startswith(("http://", "https://")) and it.title and "<" not in it.title
        assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", it.published_at)
        assert "\u00ad" not in it.title  # hidden soft hyphens are removed


def test_old_future_and_undated_items_are_skipped():
    xml = b"""<rss version="2.0"><channel>
    <item><title>fresh</title><link>https://a.example/1</link><pubDate>Wed, 02 Dec 2026 10:00:00 +0000</pubDate></item>
    <item><title>old</title><link>https://a.example/2</link><pubDate>Wed, 01 Jan 2025 10:00:00 +0000</pubDate></item>
    <item><title>future</title><link>https://a.example/3</link><pubDate>Wed, 02 Dec 2030 10:00:00 +0000</pubDate></item>
    <item><title>undated</title><link>https://a.example/4</link></item>
    <item><title>dup</title><link>https://a.example/1</link><pubDate>Wed, 02 Dec 2026 11:00:00 +0000</pubDate></item>
    </channel></rss>"""
    assert [i.title for i in parse_feed(xml, "S", NEWS_NOW)] == ["fresh"]


def test_only_http_links_are_kept():
    xml = b"""<rss version="2.0"><channel>
    <item><title>a</title><link>javascript:alert(1)</link><pubDate>Wed, 02 Dec 2026 10:00:00 +0000</pubDate></item>
    <item><title>b</title><link>data:text/html;base64,AAAA</link><pubDate>Wed, 02 Dec 2026 10:00:00 +0000</pubDate></item>
    <item><title>c</title><link>ftp://x.example/f</link><pubDate>Wed, 02 Dec 2026 10:00:00 +0000</pubDate></item>
    <item><title>d</title><link>https://ok.example/d with space</link><pubDate>Wed, 02 Dec 2026 10:00:00 +0000</pubDate></item>
    <item><title>e</title><link>//no-scheme.example/e</link><pubDate>Wed, 02 Dec 2026 10:00:00 +0000</pubDate></item>
    <item><title>f</title><link>https://ok.example/f</link><pubDate>Wed, 02 Dec 2026 10:00:00 +0000</pubDate></item>
    </channel></rss>"""
    assert [i.title for i in parse_feed(xml, "S", NEWS_NOW)] == ["f"]


def test_hostile_xml_is_refused():
    bomb = b"""<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]>
    <rss version="2.0"><channel><item><title>&b;</title><link>https://x.example/</link></item></channel></rss>"""
    external = b"""<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x SYSTEM "file:///etc/passwd">]><rss version="2.0"><channel>
    <item><title>&x;</title><link>https://x.example/</link></item></channel></rss>"""
    for body in (bomb, external):
        with pytest.raises(FeedError, match="not allowed"):
            parse_feed(body, "S", NEWS_NOW)
    for body in (b"<html><body>Access denied</body></html>", b"not xml at all", b"", b"<rss><channel><item>"):
        with pytest.raises(FeedError):
            parse_feed(body, "S", NEWS_NOW)


def test_titles_are_plain_text():
    assert news_rss.clean_title("<b>Profit</b> rises &amp; falls\n  again\u00ad") == "Profit rises & falls again"
    assert len(news_rss.clean_title("x" * 1000)) <= news_rss.MAX_TITLE
    assert news_rss.clean_title(None) == ""


def test_atom_feeds_parse():
    xml = b"""<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom headline</title>
    <link rel="alternate" href="https://a.example/x"/><updated>2026-12-02T10:00:00Z</updated></entry></feed>"""
    items = parse_feed(xml, "S", NEWS_NOW)
    assert [(i.title, i.url) for i in items] == [("Atom headline", "https://a.example/x")]


# ================================================================== News: matching headlines to companies
@pytest.fixture(scope="module")
def matcher(pages):
    return TickerMatcher({r.symbol: r.name for r in pages[0]})


def test_matching_is_conservative(matcher):
    cases = {
        "US Decides to Block UBL for Allegedly Helping Iran Evade Sanctions": ["UBL"],  # a listed ticker, in capitals
        "Lucky Cement posts record profit": ["LUCK"],  # the company's own name
        "Habib Bank Limited announces dividend": ["HBL"],
        "Fauji Fertilizer Bin Qasim reports a loss": ["FFBL"],  # not also "Fauji Fertilizer" (FFC)
        "PSX bounces back after overnight losses": [],  # an exchange, not a company
        "IMF, industry clash over trade liberalisation": [],  # a common acronym
        "Engro earnings beat estimates": [],  # one word names several companies: not matched
        "hbl shares rise": [],  # lower case: not a ticker
        "HBL PROFIT RISES SHARPLY": [],  # all capitals says nothing about tickers
        "HBL, MEBL, UBL, MCB and BAFL lead gains": [],  # a round-up of more than three companies links to none
        "Govt increases petrol price by Rs2 per litre": [],
    }
    for title, expected in cases.items():
        assert matcher.match(title) == expected, title


def test_real_headlines_link_only_where_the_company_is_named(matcher):
    items = parse_feed(feed("propakistani"), "ProPakistani", NEWS_NOW)
    linked = {i.title: matcher.match(i.title) for i in items if matcher.match(i.title)}
    assert any("UBL" in v for v in linked.values())
    assert not any("PSX Investor Base" in t for t in linked)


# ================================================================== News: storing and reading
def test_news_is_saved_linked_and_found_by_symbol(conn, matcher):
    items = parse_feed(feed("propakistani"), "ProPakistani", NEWS_NOW)
    new, linked = storage.save_news(conn, items, matcher)
    assert new == len(items) and linked >= 1
    again = storage.save_news(conn, items, matcher)
    assert again[0] == 0, "saving the same headlines twice adds nothing"
    found = storage.news_for_symbols(conn, ["UBL"])
    assert found and found[0]["source"] == "ProPakistani" and found[0]["url"].startswith("https://propakistani.pk/")
    assert set(found[0]) >= {"source", "date", "title", "url"}
    assert storage.news_for_symbols(conn, []) == []
    assert storage.prune_news(conn, 0) == len(items)  # everything is older than "now"
    assert storage.news_for_symbols(conn, ["UBL"]) == []


# ================================================================== News: polite fetching
def mock_client(handler):
    return httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=True)


def test_requests_are_spaced_and_identified():
    seen, sleeps, clock = [], [], [100.0]

    def handler(req):
        seen.append(req.headers["user-agent"])
        return httpx.Response(200, content=b"<rss/>")

    c = NewsClient(min_interval=2.0, client=mock_client(handler), sleep=lambda s: (sleeps.append(s), clock.__setitem__(0, clock[0] + s)),
                   clock=lambda: clock[0])
    c.fetch("https://a.example/feed")
    c.fetch("https://b.example/feed")
    assert all("PSX-Briefing-Student-Project" in ua for ua in seen)
    assert len(sleeps) == 1 and sleeps[0] == pytest.approx(2.0)  # the second request waited the full gap


def test_refusals_are_final_and_nothing_unsafe_is_fetched():
    calls = []

    def handler(req):
        calls.append(1)
        return httpx.Response(403)

    c = NewsClient(client=mock_client(handler), sleep=lambda s: None)
    with pytest.raises(FeedError, match="HTTP 403"):
        c.fetch("https://a.example/feed")
    assert len(calls) == 1  # no retry
    for bad in ("file:///etc/passwd", "javascript:alert(1)", "ftp://a.example/x", ""):
        with pytest.raises(FeedError):
            c.fetch(bad)
    assert len(calls) == 1


def test_oversized_and_unreachable_feeds_fail_cleanly():
    big = NewsClient(max_bytes=100, client=mock_client(lambda r: httpx.Response(200, content=b"x" * 1000)), sleep=lambda s: None)
    with pytest.raises(FeedError, match="larger"):
        big.fetch("https://a.example/f")

    def boom(req):
        raise httpx.ConnectTimeout("slow")

    with pytest.raises(FeedError, match="could not reach"):
        NewsClient(client=mock_client(boom), sleep=lambda s: None).fetch("https://a.example/f")


# ================================================================== News: the scheduled job
class FakeNews:
    def __init__(self, responses):
        self.responses, self.calls = responses, []

    def fetch(self, url):
        self.calls.append(url)
        r = self.responses[url]
        if isinstance(r, Exception):
            raise r
        return r


FEEDS = [{"name": "ProPakistani", "url": "https://p.example/feed"}, {"name": "Dawn Business", "url": "https://d.example/feed"}]


def make_jobs(tmp_path, pages, fake):
    db = tmp_path / "news.db"
    c = connect(db)
    init_db(c)
    storage.upsert_screener(c, pages[0])
    c.close()
    return Jobs(db, None, None, CAL, news=fake, news_cfg={"feeds": FEEDS, "cache_minutes": 25, "max_age_days": 4000, "keep_days": 4000}), db


def latest_run(db, job="refresh_news"):
    c = connect(db)
    row = c.execute("SELECT ok, message FROM job_runs WHERE job=? ORDER BY id DESC", (job,)).fetchone()
    c.close()
    return row


def test_news_job_saves_links_and_leaves_out_a_refusing_feed(tmp_path, pages):
    fake = FakeNews({FEEDS[0]["url"]: feed("propakistani"), FEEDS[1]["url"]: FeedError("the site answered HTTP 403")})
    jobs, db = make_jobs(tmp_path, pages, fake)
    assert jobs.refresh_news() is True  # one feed worked
    row = latest_run(db)
    assert "ProPakistani:" in row["message"] and "Dawn Business: left out, the site answered HTTP 403" in row["message"]
    c = connect(db)
    assert c.execute("SELECT COUNT(*) FROM news").fetchone()[0] >= 8
    assert storage.news_for_symbols(c, ["UBL"])
    c.close()


def test_news_job_reuses_the_saved_copy_and_does_not_knock_again_after_a_refusal(tmp_path, pages):
    fake = FakeNews({FEEDS[0]["url"]: feed("propakistani"), FEEDS[1]["url"]: FeedError("the site answered HTTP 429")})
    jobs, db = make_jobs(tmp_path, pages, fake)
    jobs.refresh_news()
    first = list(fake.calls)
    jobs.refresh_news()
    assert fake.calls == first, "a fresh saved copy and a recent refusal both mean: no new request"
    assert "refused us earlier" in latest_run(db)["message"]


def test_news_job_with_every_feed_down_is_reported_not_raised(tmp_path, pages):
    fake = FakeNews({f["url"]: FeedError("could not reach the site (ConnectTimeout)") for f in FEEDS})
    jobs, db = make_jobs(tmp_path, pages, fake)
    assert jobs.refresh_news() is False
    assert latest_run(db)["ok"] == 0
    junk = FakeNews({f["url"]: b"<html>blocked</html>" for f in FEEDS})
    jobs2, _ = make_jobs(tmp_path / "x" if (tmp_path / "x").mkdir() is None else tmp_path, pages, junk)
    assert jobs2.refresh_news() is False


def test_news_job_without_feeds_is_a_noop(tmp_path, pages):
    db = tmp_path / "n.db"
    Jobs(db, None, None, CAL).refresh_news()
    assert "skipped" in latest_run(db)["message"]


# ================================================================== stock page data
def put(c, symbol, day, close, source="portal"):
    c.execute("INSERT OR REPLACE INTO price_history(symbol, date, close, source) VALUES (?,?,?,?)", (symbol, day, close, source))


def test_chart_rebases_both_lines_to_100_on_the_first_shared_day():
    c = connect(":memory:")
    init_db(c)
    today = date(2026, 12, 2)
    days = ["2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-30", "2026-12-01"]
    for i, d in enumerate(days):
        put(c, "AAA", d, 50 + i * 5)  # 50 .. 75
        put(c, "KSE100", d, 100000 + i * 1000)  # 100000 .. 105000
    put(c, "AAA", "2026-11-23", 40)  # no index close that day: the line starts on the first SHARED day
    out = hist.stock_vs_index(c, "aaa", "1M", today)
    assert out["available"] and out["base_date"] == "2026-11-24" and len(out["points"]) == 6
    first, last = out["points"][0], out["points"][-1]
    assert (first["stock"], first["index"]) == (100.0, 100.0)
    assert last["stock"] == 150.0 and last["index"] == 105.0  # 75/50 and 105000/100000
    assert last["close"] == 75 and last["index_close"] == 105000


def test_ranges_without_enough_data_are_disabled_with_a_reason():
    c = connect(":memory:")
    init_db(c)
    today = date(2026, 12, 2)
    for i, d in enumerate(["2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-30", "2026-12-01"]):
        put(c, "AAA", d, 50 + i)
        put(c, "KSE100", d, 100000 + i)
    r = hist.stock_vs_index(c, "AAA", "1M", today)["ranges"]
    assert r["1M"]["enabled"] and r["1M"]["why"] is None
    for key in ("3M", "6M", "1Y"):
        assert r[key]["enabled"] is False and "same as the shorter one" in r[key]["why"]
    c.execute("DELETE FROM price_history WHERE symbol='AAA' AND date>'2026-11-25'")
    out = hist.stock_vs_index(c, "AAA", "1M", today)
    assert out["available"] is False and "Only 2 saved days" in out["reason"] and out["points"] == []
    assert hist.stock_vs_index(c, "NONE", "1M", today)["ranges"]["1M"]["why"] == "No saved closing prices yet for this stock."
    # history that really reaches back further unlocks the longer range
    for i in range(10):
        put(c, "AAA", (date(2026, 9, 1) + timedelta(days=i)).isoformat(), 40 + i)
    assert hist.stock_vs_index(c, "AAA", "3M", today)["ranges"]["3M"]["enabled"]


def test_stock_alone_is_drawn_when_the_index_is_missing():
    c = connect(":memory:")
    init_db(c)
    for i, d in enumerate(["2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-30"]):
        put(c, "AAA", d, 10 + i)
    out = hist.stock_vs_index(c, "AAA", "1M", date(2026, 12, 2))
    assert out["index_missing"] and out["available"] and out["points"][-1]["index"] is None and out["points"][-1]["stock"] == 140.0


def test_stock_endpoints_report_states(client):
    ok = client.get("/api/stock/OGDC").json()
    assert ok["symbol"] == "OGDC" and "news" in ok and isinstance(ok["news"], list)
    unknown = client.get("/api/stock/ZZZZZ")
    assert unknown.status_code == 404 and unknown.json()["detail"]["code"] == "unknown_symbol"
    assert client.get("/api/stock/bad%20symbol").status_code == 404
    db = get_settings().resolved_db_path()
    c = connect(db)
    c.execute("INSERT INTO symbols(symbol, name) VALUES ('NOPRICE','No Price Limited')")
    c.commit()
    c.close()
    no_price = client.get("/api/stock/NOPRICE")
    assert no_price.status_code == 404 and no_price.json()["detail"]["code"] == "no_price"
    chart = client.get("/api/stock/OGDC/chart?range=3M").json()
    assert chart["range"] == "3M" and chart["available"] is False and set(chart["ranges"]) == {"1M", "3M", "6M", "1Y"}
    assert client.get("/api/stock/OGDC/chart?range=5Y").status_code == 422
    assert client.get("/api/stock/bad%20symbol/chart").status_code == 404


@pytest.mark.parametrize("q", ["do I hold OGDC", "do I own ogdc"])
def test_asking_what_you_own_is_a_fact_question_not_advice(conn, q):
    rich(conn)
    r = ask(conn, q)
    assert r["intent"] == "stock" and r["symbol"] == "OGDC"


@pytest.mark.parametrize("q", ["what do I hold", "which stocks do I own"])
def test_listing_what_you_own_answers_about_the_portfolio(conn, q):
    rich(conn)
    assert ask(conn, q)["intent"] == "portfolio"


@pytest.mark.parametrize("q", ["should I hold OGDC", "sell or hold ogdc", "is it better to hold ogdc"])
def test_whether_to_hold_is_still_an_advice_question(conn, q):
    assert ask(conn, q)["intent"] == "advice"
