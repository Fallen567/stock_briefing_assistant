"""Ask (PLAN 5d, phase 7): one deterministic matcher for typed AND spoken questions.

How it works, in plain words:
- The question is lower-cased and cleaned, then checked against a fixed list of patterns. There is no
  language model and no guessing: the same text always gives the same answer.
- Every sentence in an answer is built from the insight engine's templates and computed facts. This file
  only decides WHICH facts to read out. It never writes a number or an opinion of its own.
- Nothing the user typed is repeated back in the answer (so a question can never make the app say a word
  from the banned list). The UI shows what was heard separately.
- A company name that fits more than one company is never silently resolved: the answer lists the
  candidates and asks. A near-miss (a typo) is only ever offered as a suggestion.
- "Should I buy X?" and "will X go up?" get a clear no-advice reply that offers facts instead.
- It reads SQLite only. The scheduler is what fetches data.

Intents: stock, portfolio, market, unusual, notices, sectors, vs_market, help, advice, navigate,
ambiguous, not_found, unknown.
"""

from __future__ import annotations

import difflib
import re
import sqlite3
import unicodedata
from datetime import datetime

from .. import storage
from ..market_hours import MarketCalendar
from . import briefing as bf
from . import analytics
from . import insights as engine
from . import portfolio as pf_svc

MAX_QUERY = 200
MAX_CANDIDATES = 6

ASK_TEMPLATES: dict[str, str] = {
    "ask_help_1": "I answer questions with facts from saved PSX data. You can ask about a stock by its symbol or company name, your portfolio, the market today, anything unusual, recent notices, your sector exposure, how you compare with the KSE-100, or what a term such as P/E or beta means.",
    "ask_help_2": "To move around, say open portfolio, open holdings, open settings, or go home.",
    "ask_which": "I'm not sure which stock you mean. Open a stock page first, or say its symbol or company name.",
    "ask_unknown": "I'm not sure what you're asking, and I would rather say so than guess.",
    "ask_not_found": "I couldn't find a PSX company that matches that. Try the symbol, such as OGDC, or more of the company name.",
    "ask_ambiguous": "More than one company fits that, so I'm not going to pick one for you. Which did you mean?",
    "ask_suggest": "I couldn't find that exactly. Did you mean one of these?",
    "ask_advice_1": "I can't tell you what to do with a stock, and I can't predict where a price will go. I only report facts from saved PSX data.",
    "ask_advice_offer": "For {symbol}, I can tell you how it moved today, what lay behind the move, how its P/E compares with similar companies, and its recent notices.",
    "ask_advice_offer_generic": "I can tell you how a stock moved today, how it compares with similar companies, and what notices it has published. Name a stock and I will start there.",
    "ask_stock_quote": "{name} ({symbol}) last traded at {price:rsu}, {change_pct:pct} {when}.",
    "ask_stock_quote_nochange": "{name} ({symbol}) last traded at {price:rsu}.",
    "ask_stock_held": "You own {shares:n0} shares of {symbol}, worth {value:rsu}: {weight:share} of your portfolio's value.",
    "ask_stock_not_held": "{symbol} is not one of your holdings.",
    "ask_no_quote": "No price is saved for {symbol} yet, so there is nothing to report on it.",
    "ask_notices_none": "None of your holdings published a results, board meeting or dividend notice in the last {days:n0} days.",
    "ask_sectors_one": "All of your holdings are in the {sector} sector.",
    "ask_sectors_count": "Your holdings are spread over {count:n0} sectors.",
    "ask_sector_line": "{sector}: {weight:share} of your portfolio's value.",
    "ask_vs_both": "Your portfolio changed {pf:pct} {when}, while the KSE-100 changed {index:pct}.",
    "ask_vs_gap": "The gap between them is {gap:pp}.",
    "ask_vs_noindex": "The KSE-100's move for this trading day is not saved, so there is nothing to compare your portfolio with.",
    "ask_vs_noportfolio": "Your portfolio has no priced holdings yet, so there is nothing to compare with the KSE-100.",
    "ask_navigate": "Opening {page}.",
    "ask_news_intro": "Headlines that mention your holdings are listed below with their source and date.",
    "ask_pair_intro": "Here are the latest facts for each, one after the other. Each stock's page has its chart against the KSE-100.",
    "ask_define_more": "The app explains terms like this next to each number. Ask about a stock to see its own figures.",
}

# Plain-language meanings for "what is beta?" and similar. Fixed text, checked by the banned-word test.
TERMS: dict[str, tuple[str, str]] = {
    "pe": engine.GLOSSARY["pe"],
    "eps": engine.GLOSSARY["eps"],
    "market_cap": engine.GLOSSARY["market_cap"],
    "free_float": engine.GLOSSARY["free_float_pct"],
    "wk52": engine.GLOSSARY["wk52"],
    "dividend_yield": engine.GLOSSARY["dividend_yield"],
    "volume": engine.GLOSSARY["avg_volume_30d"],
    "beta": ("Beta", "How strongly a stock tends to move with the KSE-100. A beta of 1 means it usually moves about as much as "
                     "the index; above 1 it tends to swing more, below 1 less. It describes the past, not the future."),
    "zscore": ("Z-score", "How unusual today's move is compared with the stock's own recent days. Around 0 is a normal day; "
                          "beyond 2 or below -2 is rare for that stock."),
    "volatility": ("Volatility", "How much a price swings from day to day. More swing means bigger ups and downs, in both directions."),
    "correlation": ("Correlation", "How often two stocks move in the same direction on the same day, from -1 (opposite) to +1 (together)."),
    "dividend": ("Dividend", "Cash a company pays its shareholders out of profit, a fixed amount for each share."),
    "price_limit": ("Price limit", "PSX stops a share's price moving more than a set amount in one day. A stock at its limit "
                                   "cannot trade further in that direction until the next day."),
    "kmi30": ("KMI-30", "An index of 30 PSX companies that meet Shariah screening rules."),
    "sector": ("Sector", "The industry group PSX puts a company in, such as Cement or Commercial Banks."),
}
TERM_ALIASES = {
    "pe": "pe", "p e": "pe", "pe ratio": "pe", "p e ratio": "pe", "price to earnings": "pe", "price earnings": "pe",
    "price to earnings ratio": "pe", "price earnings ratio": "pe",
    "eps": "eps", "earnings per share": "eps", "market cap": "market_cap", "market capitalisation": "market_cap",
    "market capitalization": "market_cap", "market value": "market_cap", "free float": "free_float", "float": "free_float",
    "52 week range": "wk52", "52 week high": "wk52", "52 week low": "wk52", "52w range": "wk52",
    "dividend yield": "dividend_yield", "yield": "dividend_yield", "volume": "volume", "average volume": "volume",
    "beta": "beta", "z score": "zscore", "z-score": "zscore", "zscore": "zscore", "volatility": "volatility", "correlation": "correlation",
    "dividend": "dividend", "dividends": "dividend", "price limit": "price_limit", "circuit breaker": "price_limit",
    "upper lock": "price_limit", "lower lock": "price_limit", "kmi30": "kmi30", "kmi 30": "kmi30", "sector": "sector",
}
RE_DEFINE = re.compile(r"^(?:what(?: is| are| does)?|whats|define|explain|meaning of|what is the meaning of|what do you mean by)"
                       r"\s+(?:a |an |the )?(.+?)(?:\s+mean|\s+means|\s+stand for)?$")


def all_ask_text() -> list[str]:
    """Every fixed sentence of the Ask feature, for the banned-word test."""
    return [*ASK_TEMPLATES.values(), *(label for label, _ in SUGGESTIONS), *(p[1] for p in PAGES.values()),
            *(f"{label}: {meaning}" for label, meaning in TERMS.values())]


SUGGESTIONS = [
    ("How is my portfolio doing?", "how is my portfolio doing"),
    ("How is the market today?", "how is the market today"),
    ("Anything unusual today?", "anything unusual today"),
    ("Recent notices", "recent notices"),
    ("Sector exposure", "what is my sector exposure"),
    ("Compare with the KSE-100", "compare my portfolio with the kse-100"),
]

PAGES = {
    "home": ("/", "the Home page"),
    "portfolio": ("/portfolio", "the Portfolio page"),
    "holdings": ("/holdings", "the Holdings page"),
    "settings": ("/settings", "the Settings page"),
}

# ------------------------------------------------------------------ reading the question
# Words that carry no company name. Removed before looking for a company.
STOPWORDS = frozenset("""
a about all am an and any are as at be been by can could did do does doing for from get give got had has have
how hows i if in into is it its just know let like look looks me more most much my of on one or our please
quick quickly say show some stock stocks share shares price prices tell that the then there these they this to
today tonight update updates us was we what whats when where which who whom why will with would yes you your
hold own owned now currently latest status performance performing going happened happening move moved news about doing
is s it s that s open go goto take navigate switch page screen tab
""".split())
DEICTIC = {"this", "it", "that", "here"}  # "tell me about this one" -> the stock being looked at

# Words that belong to the other intents, so they are not part of a company name.
INTENT_WORDS = frozenset("""
portfolio holdings holding market markets kse kse100 index unusual attention notice notices announcement announcements
sector sectors exposure compare comparison versus vs benchmark help upcoming results
best worst top biggest largest riser risers faller fallers gainer gainers loser losers winner winners performer performers
dividend dividends payout payouts
""".split())

QUESTION_WORDS = frozenset("which what why how when who where is are do does can could will would any".split())

RE_ADVICE = re.compile(
    r"\b(buy|buying|sell|selling|hold or|or hold|to hold|hold on to|keep holding|recommend\w*|should i|invest in|investing in|worth (?:it|buying|investing)|"
    r"good (?:buy|investment|stock|time)|bad (?:buy|investment)|undervalued|overvalued|cheap|bargain|"
    r"predict\w*|forecast\w*|price target|target price|tips?|advice|advise|"
    r"(?:go|going|will go|gonna go) (?:up|down)|(?:will|going to|gonna) (?:rise|fall|drop|crash|double|jump))\b")
RE_HELP = re.compile(r"\b(help|what can (?:you|i)|what do you do|how do (?:i|you) use|commands|abilities)\b")
RE_NAV = re.compile(r"^(?:please )?(?:open|go to|goto|show|take me to|navigate to|switch to)(?: me)?(?: the| my)? ?(.*?)(?: page| screen| tab)?$")
RE_GO_HOME = re.compile(r"^(?:please )?(?:go|take me|back)(?: back)? (?:to )?(?:home|the start)$")
RE_VS = re.compile(r"\b(vs|versus|compare\w*|comparison|benchmark|beat\w* the market|outperform\w*|underperform\w*|"
                   r"against the (?:market|kse|index)|relative to)\b")
RE_SECTOR = re.compile(r"\b(sector|sectors|exposure|diversif\w*|concentrat\w*|spread|allocation|breakdown)\b")
RE_NOTICES = re.compile(r"\b(notice|notices|announcement\w*|upcoming|results|board meeting|disclosure\w*|filings?|headlines?|news|"
                        r"dividends?|payouts?|book closure)\b")
# "best stock", "biggest loser": the day's risers and fallers, which the portfolio answer names.
RE_MOVERS = re.compile(r"\b(?:best|worst|top|biggest|largest)\b.*\b(?:stocks?|shares?|holdings?|performers?|risers?|fallers?|"
                       r"gainers?|losers?|winners?|movers?)\b|\b(?:risers?|fallers?|gainers?|losers?|winners?|movers?)\b")
RE_UNUSUAL = re.compile(r"\b(unusual|abnormal|odd|strange|attention|notable|wrong|alerts?|worr\w+|problems?|surpris\w*|"
                        r"anything (?:happening|going on|new|important)|what is going on)\b")
RE_PORTFOLIO = re.compile(r"\b(portfolio|holdings|my (?:stocks|shares|money|investments?|positions?)|(?:do|stocks|shares) i (?:hold|own)|how am i doing|am i (?:up|down))\b")
RE_MARKET = re.compile(r"\b(market|markets|kse|kse100|kse 100|index|psx|bourse|exchange)\b")


def normalise(text: str) -> str:
    """Lower case, no accents, simple punctuation, one space between words. Hyphens inside words stay
    (kse-100) but are also accepted as spaces."""
    t = unicodedata.normalize("NFKC", text or "").lower().replace("’", "'").replace("‘", "'")
    t = t.replace("kse-100", "kse100").replace("kse 100", "kse100")
    t = re.sub(r"[^a-z0-9&' -]+", " ", t)
    t = t.replace("&", " and ")
    t = re.sub(r"(?<!\w)-|-(?!\w)", " ", t)
    t = t.replace("'s", "").replace("'", "")
    return " ".join(t.split())


def _phrase_tokens(q: str) -> list[str]:
    return [t for t in q.replace("-", " ").split() if t not in STOPWORDS and t not in INTENT_WORDS]


# ------------------------------------------------------------------ finding the company
_SUFFIX = {"limited", "ltd", "company", "co", "pvt", "private"}


def _short_name(name: str | None) -> str:
    words = normalise(name or "").replace("-", " ").split()
    return " ".join(w for w in words if w not in _SUFFIX)


def resolve_company(conn: sqlite3.Connection, tokens: list[str]) -> dict:
    """{'status': 'clear'|'ambiguous'|'suggest'|'none', 'match': row, 'candidates': [rows], 'total': n}.

    clear      the symbol is exactly what was said and no company name starts with it, or the words are exactly
               one company's name, or only one company fits
    ambiguous  more than one company fits (never resolved silently)
    suggest    nothing fits exactly, but something is close (a typo, a partial symbol)
    """
    phrase = " ".join(tokens)
    if not phrase:
        return {"status": "none", "candidates": [], "total": 0}
    ranked = pf_svc.ranked_symbols(conn, phrase)
    has_exact = any(r == 0 for r, _ in ranked)
    # Symbols that merely START with what was said (ENGROH for "engro") only count next to an exact symbol.
    rows = [(r, row) for r, row in ranked if r in (0, 2, 3) or (r == 1 and has_exact) or (r == 4 and len(phrase) >= 4)]
    if rows:
        exact = [row for r, row in rows if r == 0]
        by_name = [row for _, row in rows if _short_name(row["name"]) == phrase]
        if len(by_name) == 1:
            return {"status": "clear", "match": by_name[0], "rank": -1, "candidates": [], "total": 1}
        if len(exact) == 1:
            # A typed ticker is clear, unless it is also the brand every company in a group starts with
            # ("engro": Engro Corporation, Engro Fertilizers, Engro Holdings...). Then it is a close call.
            own_first = (_short_name(exact[0]["name"]).split() or [""])[0]
            others = [row for _, row in rows if row is not exact[0]]
            if not others or own_first != phrase:
                return {"status": "clear", "match": exact[0], "rank": 0, "candidates": [], "total": 1}
        elif len(rows) == 1:
            return {"status": "clear", "match": rows[0][1], "rank": rows[0][0], "candidates": [], "total": 1}
        ordered = [row for _, row in rows]
        return {"status": "ambiguous", "candidates": ordered[:MAX_CANDIDATES], "total": len(ordered)}
    # The whole phrase fits nothing, but one word of it may be a listed symbol ("will ogdc go up").
    if len(tokens) > 1:
        hits = [t for t in tokens if len(t) >= 3 and any(r == 0 for r, _ in pf_svc.ranked_symbols(conn, t))]
        if len(hits) == 1:
            return resolve_company(conn, hits)
    # Nothing fits exactly. A partial symbol or a close spelling is only ever a SUGGESTION.
    close = [row for r, row in ranked if r == 1][:MAX_CANDIDATES] if len(phrase) >= 2 else []
    if not close and len(phrase) >= 4:
        listing = {r["symbol"].lower(): r for r in conn.execute("SELECT symbol, name, sector FROM symbols")}
        names = {_short_name(r["name"]): r for r in listing.values() if r["name"]}
        hits = difflib.get_close_matches(phrase, [*names, *listing], n=MAX_CANDIDATES, cutoff=0.8)
        seen: set[str] = set()
        for h in hits:
            row = names.get(h) or listing.get(h)
            if row and row["symbol"] not in seen:
                seen.add(row["symbol"])
                close.append({"symbol": row["symbol"], "name": row["name"], "sector": row["sector"]})
    if close:
        return {"status": "suggest", "candidates": close[:MAX_CANDIDATES], "total": len(close)}
    return {"status": "none", "candidates": [], "total": 0}


def _candidate(row: dict) -> dict:
    return {"symbol": row["symbol"], "name": row["name"], "sector": row["sector"]}


# ------------------------------------------------------------------ building an answer
class _Reply:
    def __init__(self, intent: str):
        self.intent = intent
        self.sentences: list[dict] = []
        self.link: dict | None = None
        self.follow_ups: list[dict] = []
        self.symbol: str | None = None
        self.candidates: list[dict] = []
        self.items: list[dict] = []
        self.data: dict | None = None

    def say(self, text: str, key: str = "") -> None:
        self.sentences.append({"id": f"s{len(self.sentences) + 1}", "text": text, "speech": bf.speechify(text), "key": key})

    def tpl(self, key: str, facts: dict | None = None) -> None:
        template = ASK_TEMPLATES[key]
        if engine.current_language() == "ur":
            from .i18n_ur import ASK_TEMPLATES_UR
            template = ASK_TEMPLATES_UR[key]
        self.say(engine.render_text(template, facts or {}), key)

    def engine_tpl(self, key: str, facts: dict | None = None) -> None:
        self.say(engine.render(key, facts or {}), key)

    def ask(self, *labels: tuple[str, str], symbol: str | None = None) -> None:
        for label, q in labels:
            self.follow_ups.append({"label": label, "q": q, **({"symbol": symbol} if symbol else {})})

    def to_dict(self) -> dict:
        return {
            "intent": self.intent, "sentences": self.sentences, "link": self.link, "follow_ups": self.follow_ups,
            "symbol": self.symbol, "candidates": self.candidates, "items": self.items, "data": self.data,
            "disclaimer": bf.DISCLAIMER,
        }


def _sugg(*picks: str) -> list[tuple[str, str]]:
    return [s for s in SUGGESTIONS if s[1] in picks]


def _data_note(reply: _Reply, ds: dict) -> None:
    """The last sentence of a facts answer: how old the prices are (Nielsen: visibility of system status)."""
    saved = ds.get("saved_pkt")
    reply.data = {"state": ds["state"], "stale": ds["stale"], "market_open": ds["market_open"],
                  "as_of_pkt": saved.strftime("%Y-%m-%d %H:%M") if saved else None}
    if ds["state"] == "none":
        return
    if ds["market_open"]:
        reply.engine_tpl("briefing_open", {"age": ds["age_minutes"], "time": saved.strftime("%H:%M")})
    else:
        reply.engine_tpl("briefing_closed", {"time": saved.strftime("%H:%M"), "saved": saved.date()})
    if ds["stale"]:
        reply.engine_tpl(*bf._stale_line(ds))


def _help(reply: _Reply, first: str = "ask_help_1") -> None:
    reply.tpl(first)
    reply.tpl("ask_help_2")
    reply.ask(*SUGGESTIONS[:4])


# ---- one stock
STOCK_ORDER = ("price_limit_hit", "unusual_move", "move_in_range", "move_attribution", "volume_spike", "streak",
               "near_52w_extreme", "recent_notice", "valuation_context", "beta")


def _stock_reply(conn, cfg, cal, symbol: str, ctx: dict) -> _Reply:
    reply = _Reply("stock")
    reply.symbol = symbol
    view = engine.stock_view(conn, cfg, symbol, today=ctx["today"], session=ctx["session"],
                             sensitivity=ctx.get("sensitivity", "normal"))
    row = conn.execute("SELECT symbol, name FROM symbols WHERE symbol=?", (symbol,)).fetchone()
    reply.link = {"to": f"/stock/{symbol}", "label": f"Open {symbol} details"}
    if view is None:
        reply.tpl("ask_no_quote", {"symbol": symbol})
        reply.ask(*_sugg("how is my portfolio doing", "anything unusual today"))
        if ctx["ds"]["state"] != "none":
            _data_note(reply, ctx["ds"])
        return reply
    q = view["quote"]
    facts = {"name": view["name"] or (row["name"] if row else symbol), "symbol": symbol, "price": q["price"],
             "change_pct": q["change_pct"], "when": engine._when(ctx["session"], ctx["today"])}
    reply.tpl("ask_stock_quote" if q["change_pct"] is not None else "ask_stock_quote_nochange", facts)
    by_cat: dict[str, list[dict]] = {}
    for ins in view["insights"]:
        by_cat.setdefault(ins["category"], []).append(ins)
    said = 0
    for cat in STOCK_ORDER:  # at most four more facts, most important first: a spoken answer must stay short
        for ins in by_cat.get(cat, [])[:1]:
            if said < 4:
                reply.say(ins["text"], ins["template_key"])
                said += 1
    pos = view["position"]
    if pos:
        reply.tpl("ask_stock_held", {"symbol": symbol, "shares": pos["shares"], "value": pos["value"], "weight": pos["weight_pct"]})
    else:
        reply.tpl("ask_stock_not_held", {"symbol": symbol})
    news = storage.news_for_symbols(conn, [symbol], 3)
    reply.items = [{"kind": "news", **n} for n in news] + [
        {"kind": "notice", "symbol": symbol, **a} for a in view["announcements"][:2]]
    _data_note(reply, ctx["ds"])
    reply.ask(*_sugg("how is my portfolio doing", "anything unusual today", "how is the market today"))
    return reply


# ---- portfolio-wide answers
def _no_portfolio(reply: _Reply, report: dict) -> bool:
    """Say why there is nothing to report. True if the portfolio is missing or has no prices."""
    pf = report["portfolio"]["state"]
    totals = pf.get("totals", {})
    if not totals.get("lots"):
        reply.engine_tpl("briefing_no_holdings")
        reply.link = {"to": "/holdings", "label": "Add holdings"}
        return True
    if not pf.get("available"):
        reply.engine_tpl("briefing_holdings_unpriced")
        return True
    return False


def _portfolio_reply(report: dict, ctx: dict) -> _Reply:
    reply = _Reply("portfolio")
    reply.link = {"to": "/portfolio", "label": "Open portfolio"}
    if _no_portfolio(reply, report):
        _data_note(reply, ctx["ds"])
        return reply
    pf = report["portfolio"]["state"]
    if pf["totals"]["missing_quotes"]:
        reply.engine_tpl("briefing_missing_prices", {"count": pf["totals"]["missing_quotes"], "total": pf["totals"]["lots"]})
    want = ("portfolio_day", "vs_market", "total_gain", "sample_note", "concentration_stock", "concentration_sector",
            "portfolio_beta", "moves_together")
    for ins in report["portfolio"]["insights"]:
        if ins["category"] in want:
            reply.say(ins["text"], ins["template_key"])
    movers = [p for p in pf["positions"] if p["change_pct"] is not None]
    when = engine._when(ctx["session"], ctx["today"])
    if pf["stock_count"] >= 2 and movers:
        up, down = max(movers, key=lambda p: p["change_pct"]), min(movers, key=lambda p: p["change_pct"])
        if up["change_pct"] >= 0.005:
            reply.engine_tpl("holding_top_gainer", {"symbol": up["symbol"], "change_pct": up["change_pct"], "when": when})
        if down["change_pct"] <= -0.005:
            reply.engine_tpl("holding_top_loser", {"symbol": down["symbol"], "change_pct": down["change_pct"], "when": when})
    _data_note(reply, ctx["ds"])
    reply.ask(*_sugg("anything unusual today", "compare my portfolio with the kse-100", "what is my sector exposure"))
    return reply


def _market_reply(report: dict, ctx: dict) -> _Reply:
    reply = _Reply("market")
    reply.link = {"to": "/portfolio", "label": "Open portfolio"}
    if ctx["ds"]["state"] == "none":
        reply.engine_tpl("briefing_no_prices")
        return reply
    insights = {i["category"]: i for i in report["market"]["insights"]}
    if not insights:
        reply.engine_tpl("briefing_market_none")
    for cat in ("market_day", "market_trend", "market_breadth", "market_drivers", "market_volatility", "market_peak"):
        if cat in insights:
            reply.say(insights[cat]["text"], insights[cat]["template_key"])
    _data_note(reply, ctx["ds"])
    reply.ask(*_sugg("how is my portfolio doing", "anything unusual today", "compare my portfolio with the kse-100"))
    return reply


def _unusual_reply(report: dict, ctx: dict) -> _Reply:
    reply = _Reply("unusual")
    reply.link = {"to": "/", "label": "See what needs attention"}
    if _no_portfolio(reply, report):
        return reply
    items = report["needs_attention"]["items"]
    when = engine._when(ctx["session"], ctx["today"])
    for item in items:
        reply.say(item["text"], item["template_key"])
    if not items:
        reply.engine_tpl("attention_none", {"when": when})
    if bf._checks_off(report):  # never claim a quiet day rules out the checks that are switched off
        reply.engine_tpl("checks_off_note")
    _data_note(reply, ctx["ds"])
    reply.ask(*_sugg("recent notices", "how is my portfolio doing"))
    return reply


def _notices_reply(conn, report: dict, cfg: dict, ctx: dict) -> _Reply:
    reply = _Reply("notices")
    reply.link = {"to": "/", "label": "Open Home"}
    if _no_portfolio(reply, report):
        return reply
    notes = report["upcoming"]["items"]
    for n in notes[:5]:
        reply.say(n["text"], f"notice_{n['label']}")
        reply.items.append({"kind": "notice", "symbol": n["symbol"], "date": n["date"], "title": n["title"], "url": n["url"]})
    if not notes:
        reply.tpl("ask_notices_none", {"days": cfg["holding"]["recent_notice_days"]})
    held = [p["symbol"] for p in report["portfolio"]["state"]["positions"]]
    news = storage.news_for_symbols(conn, held, 3)
    if news:
        reply.tpl("ask_news_intro")
        reply.items += [{"kind": "news", **n} for n in news]
    _data_note(reply, ctx["ds"])
    reply.ask(*_sugg("anything unusual today", "how is my portfolio doing"))
    return reply


def _sectors_reply(report: dict, ctx: dict) -> _Reply:
    reply = _Reply("sectors")
    reply.link = {"to": "/portfolio", "label": "Open portfolio"}
    if _no_portfolio(reply, report):
        return reply
    sectors = report["portfolio"]["state"]["sectors"]
    if len(sectors) == 1:
        reply.tpl("ask_sectors_one", {"sector": sectors[0]["sector"]})
    else:
        reply.tpl("ask_sectors_count", {"count": len(sectors)})
        for s in sectors[:4]:
            reply.tpl("ask_sector_line", {"sector": s["sector"], "weight": s["weight_pct"]})
    _data_note(reply, ctx["ds"])
    reply.ask(*_sugg("how is my portfolio doing", "compare my portfolio with the kse-100"))
    return reply


def _vs_reply(report: dict, ctx: dict) -> _Reply:
    reply = _Reply("vs_market")
    reply.link = {"to": "/", "label": "Open Home"}
    if _no_portfolio(reply, report):
        return reply
    pf = report["portfolio"]["state"]
    day, index = pf["totals"].get("day_change_pct"), report["market"]["state"].get("change_pct")
    if day is None:
        reply.tpl("ask_vs_noportfolio")
    elif index is None:
        reply.tpl("ask_vs_noindex")
    else:
        reply.tpl("ask_vs_both", {"pf": day, "index": index, "when": engine._when(ctx["session"], ctx["today"])})
        reply.tpl("ask_vs_gap", {"gap": day - index})
    _data_note(reply, ctx["ds"])
    reply.ask(*_sugg("how is my portfolio doing", "how is the market today"))
    return reply


# ------------------------------------------------------------------ the matcher
def answer(conn: sqlite3.Connection, cfg: dict, cal: MarketCalendar, text: str, *, symbol: str | None = None,
           context_symbol: str | None = None, now: datetime | None = None,
           sensitivity: str = "normal") -> dict:
    """Answer one question. `symbol` is a company the user already picked from a candidate list (it skips the
    name matching). `context_symbol` is the stock page being looked at, for "tell me about this one"."""
    now = (now or cal.now()).astimezone(cal.tz)
    today, session = now.date(), analytics.prices_session(conn, cal, cal.latest_session_date(now))
    q = normalise(text)[:MAX_QUERY]
    ds = bf.data_state(conn, cfg, cal, now)
    ctx = {"today": today, "session": session, "ds": ds, "sensitivity": sensitivity}

    def known(sym: str | None) -> str | None:
        if not sym:
            return None
        sym = sym.strip().upper()
        return sym if conn.execute("SELECT 1 FROM symbols WHERE symbol=?", (sym,)).fetchone() else None

    if RE_ADVICE.search(q):
        return _advice_reply(conn, q, known(symbol) or known(context_symbol if _is_deictic(q) else None)).to_dict()
    if RE_HELP.search(q):
        r = _Reply("help")
        _help(r)
        return r.to_dict()

    term = _define_term(q)
    if term:
        r = _Reply("define")
        label, meaning = TERMS[term]
        r.say(f"{label}: {meaning}", f"term_{term}")
        r.tpl("ask_define_more")
        r.ask(*_sugg("how is my portfolio doing", "anything unusual today"))
        r.data = {"term": term}
        return r.to_dict()

    # Moving around ("open portfolio", "go home") never needs data.
    page = _page_command(q)
    if page:
        r = _Reply("navigate")
        r.tpl("ask_navigate", {"page": PAGES[page][1]})
        r.link = {"to": PAGES[page][0], "label": f"Open {page.title()}"}
        return r.to_dict()

    # A company the user picked from the list, or the stock page in view ("tell me about this one").
    picked = known(symbol)
    tokens = _phrase_tokens(q)
    nav_words = RE_NAV.match(q)
    is_open_cmd = bool(nav_words) and q.split()[0] in ("open", "go", "goto", "take", "navigate", "switch")
    if not picked and _is_deictic(q) and not [t for t in tokens if t not in DEICTIC]:
        picked = known(context_symbol)
    keyword = _keyword_intent(q)

    # Two or more tickers said outright ("compare ogdc and ppl"): the facts for each, never a ranking.
    if not picked and not is_open_cmd:
        pair = _exact_symbols(conn, tokens)
        if len(pair) >= 2:
            return _pair_reply(conn, cfg, cal, pair[:3], ctx).to_dict()

    resolved = None
    if not picked:
        resolved = resolve_company(conn, [t for t in tokens if t not in DEICTIC])
        if resolved["status"] == "clear" and keyword and resolved["rank"] >= 3:
            resolved = None  # "oil and gas sector": a loose word match loses to the question's own keyword
        elif resolved["status"] == "clear":
            picked = resolved["match"]["symbol"]
        elif resolved["status"] == "ambiguous" and keyword:
            resolved = None  # likewise: the keyword is the question, not a company
    if picked:
        r = _stock_reply(conn, cfg, cal, picked, ctx)
        if is_open_cmd:  # "open lucky cement": go to its page
            r = _Reply("navigate")
            r.symbol = picked
            r.tpl("ask_navigate", {"page": f"the {picked} page"})
            r.link = {"to": f"/stock/{picked}", "label": f"Open {picked} details"}
        return r.to_dict()
    if resolved and resolved["status"] in ("ambiguous", "suggest"):
        r = _Reply("ambiguous" if resolved["status"] == "ambiguous" else "suggest")
        r.tpl("ask_ambiguous" if resolved["status"] == "ambiguous" else "ask_suggest")
        r.candidates = [_candidate(c) for c in resolved["candidates"]]
        r.data = {"total_candidates": resolved["total"]}
        return r.to_dict()

    # A whole question that names no company is not a failed company search: say so plainly.
    whole_question = bool(tokens) and len(q.split()) >= 3 and q.split()[0] in QUESTION_WORDS
    if keyword is None and whole_question:
        r = _Reply("unknown")
        r.tpl("ask_unknown")
        _help(r, "ask_help_1")
        return r.to_dict()
    if keyword is None:
        r = _Reply("not_found" if tokens else "unknown")
        if not tokens and _is_deictic(q):
            r.tpl("ask_which")
            r.ask(*SUGGESTIONS[:3])
        elif tokens:
            r.tpl("ask_not_found")
            r.ask(*SUGGESTIONS[:3])
        else:
            r.tpl("ask_unknown")
            _help(r, "ask_help_1")
        return r.to_dict()

    if ds["state"] == "none" and keyword in ("market", "unusual", "vs_market"):
        r = _Reply(keyword)
        r.engine_tpl("briefing_no_prices")
        return r.to_dict()
    report = engine.build_report(conn, cfg, today=today, session=session, sensitivity=sensitivity)
    builders = {
        "portfolio": lambda: _portfolio_reply(report, ctx),
        "market": lambda: _market_reply(report, ctx),
        "unusual": lambda: _unusual_reply(report, ctx),
        "notices": lambda: _notices_reply(conn, report, cfg, ctx),
        "sectors": lambda: _sectors_reply(report, ctx),
        "vs_market": lambda: _vs_reply(report, ctx),
    }
    return builders[keyword]().to_dict()


def _define_term(q: str) -> str | None:
    m = RE_DEFINE.match(q)
    if m:
        return TERM_ALIASES.get(m.group(1).strip())
    return None


def _exact_symbols(conn: sqlite3.Connection, tokens: list[str]) -> list[str]:
    out: list[str] = []
    for t in tokens:
        if len(t) >= 3 and t.upper() not in out and conn.execute("SELECT 1 FROM symbols WHERE symbol=?", (t.upper(),)).fetchone():
            out.append(t.upper())
    return out


def _pair_reply(conn, cfg, cal, symbols: list[str], ctx: dict) -> _Reply:
    reply = _Reply("stocks")
    reply.tpl("ask_pair_intro")
    for sym in symbols:
        one = _stock_reply(conn, cfg, cal, sym, {**ctx, "ds": {**ctx["ds"], "state": "none"}})
        first = one.sentences[0]  # the price line of each; the details are on its page
        reply.say(first["text"], first["key"])
        reply.ask((f"How is {sym} doing?", f"how is {sym.lower()} doing"), symbol=sym)
    reply.data = {"symbols": symbols}
    reply.link = {"to": f"/stock/{symbols[0]}", "label": f"Open {symbols[0]} details"}
    _data_note(reply, ctx["ds"])
    reply.data["symbols"] = symbols
    return reply


def _is_deictic(q: str) -> bool:
    words = set(q.split())
    return bool(words & DEICTIC) and bool(words & {"one", "stock", "company", "share", "it", "this", "that"})


def _keyword_intent(q: str) -> str | None:
    if RE_VS.search(q) or (RE_PORTFOLIO.search(q) and RE_MARKET.search(q)):
        return "vs_market"
    if RE_SECTOR.search(q):
        return "sectors"
    if RE_NOTICES.search(q):
        return "notices"
    if RE_UNUSUAL.search(q):
        return "unusual"
    if RE_PORTFOLIO.search(q) or RE_MOVERS.search(q):
        return "portfolio"
    if RE_MARKET.search(q):
        return "market"
    return None


def _page_command(q: str) -> str | None:
    if RE_GO_HOME.match(q):
        return "home"
    m = RE_NAV.match(q)
    if not m:
        return None
    target = m.group(1).strip()
    target = re.sub(r"^(?:the|my)\s+", "", target)
    aliases = {"home": "home", "today": "home", "start": "home", "portfolio": "portfolio", "holdings": "holdings",
               "holding": "holdings", "settings": "settings", "setting": "settings", "preferences": "settings"}
    return aliases.get(target)


def _advice_reply(conn: sqlite3.Connection, q: str, symbol: str | None) -> _Reply:
    reply = _Reply("advice")
    reply.tpl("ask_advice_1")
    if not symbol:
        found = resolve_company(conn, [t for t in _phrase_tokens(q) if t not in DEICTIC])
        if found["status"] == "clear":
            symbol = found["match"]["symbol"]
        elif found["status"] in ("ambiguous", "suggest"):
            reply.candidates = [_candidate(c) for c in found["candidates"]]
    if symbol:
        reply.symbol = symbol
        reply.tpl("ask_advice_offer", {"symbol": symbol})
        reply.link = {"to": f"/stock/{symbol}", "label": f"Open {symbol} details"}
        reply.ask((f"How is {symbol} doing?", f"how is {symbol.lower()} doing"), symbol=symbol)
    else:
        reply.tpl("ask_advice_offer_generic")
    reply.engine_tpl("disclaimer")
    reply.ask(*_sugg("how is my portfolio doing", "anything unusual today"))
    return reply
