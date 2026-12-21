"""The audio briefing (PLAN 4b, 5d, phase 6): three sections of short sentences read out loud.

Rules that keep it honest:
- Every sentence comes from the insight engine or a fixed template in insights.py. This file only
  CHOOSES which sentences to include and in what order. It never writes numbers or opinions.
- Two forms of each sentence: `text` (shown on screen) and `speech` (what the voice reads, e.g.
  "up 0.35 percent", "minus 3,200 rupees", "K S E 100"). `speech` is derived from `text` by pure
  string rules (speechify), so both always carry exactly the same numbers.
- Length is controlled by a word budget (config/insights.yaml). Sentences have a priority; when the
  budget runs out the least important ones are dropped. Nothing is ever added to fill time.
- It states how old the prices are, and says so when they may be stale.
- It never claims "nothing else needs attention" while the checks that compare today with the past
  are switched off. It says only what the running checks found.
- It reads SQLite only (the scheduler is what fetches data).
"""

from __future__ import annotations

import hashlib
import json
import re
import sqlite3
from dataclasses import dataclass
from datetime import date, datetime, timezone

from ..market_hours import MarketCalendar
from . import analytics
from . import insights as engine

LENGTHS = ("short", "standard", "detailed")
DISCLAIMER = engine.TEMPLATES["disclaimer"]
BRIEFING_VERSION = 3  # bump when wording or selection rules change, so stored briefings are rebuilt

SECTIONS = (("market", "The market"), ("portfolio", "Your portfolio"), ("attention", "Needs attention"))


# ------------------------------------------------------------------ spoken form
_MONTHS = {"Jan": "January", "Feb": "February", "Mar": "March", "Apr": "April", "May": "May", "Jun": "June",
           "Jul": "July", "Aug": "August", "Sep": "September", "Oct": "October", "Nov": "November", "Dec": "December"}
_SIGN = {"+": "plus ", "−": "minus "}
_NUM = r"\d[\d,]*(?:\.\d+)?"


def speechify(text: str) -> str:
    """Screen text -> what a voice should say. Only wording changes, never a number.

    "+Rs 12,400 (+0.9%)" -> "plus 12,400 rupees, plus 0.9 percent";  "KSE-100" -> "K S E 100".
    """
    if engine.current_language() == "ur":
        from .i18n_ur import speechify_ur
        return speechify_ur(text)
    t = re.sub(rf"([+−])?Rs\s({_NUM})", lambda m: f"{_SIGN.get(m.group(1), '')}{m.group(2)} rupees", text)
    t = re.sub(r"([+−])(?=\d)", lambda m: _SIGN[m.group(1)], t)
    t = re.sub(rf"({_NUM})%", r"\1 percent", t)
    t = t.replace("KSE-100", "K S E 100").replace("P/E", "P E").replace("PSX", "P S X").replace("PKT", "P K T")
    t = re.sub(r"\b(\d{1,2}) (" + "|".join(_MONTHS) + r")\b", lambda m: f"{m.group(1)} {_MONTHS[m.group(2)]}", t)
    t = re.sub(r"(?<=\d)-(?=[A-Za-z])", " ", t)  # "52-week" -> "52 week"
    t = re.sub(r"\s*\(([^)]*)\)", r", \1", t)  # parentheses are not spoken; use a pause instead
    return t


def words(text: str) -> int:
    return len(text.split())


# ------------------------------------------------------------------ the freshness of the data
def _parse_utc(ts: str | None) -> datetime | None:
    return datetime.strptime(ts, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc) if ts else None


def data_state(conn: sqlite3.Connection, cfg: dict, cal: MarketCalendar, now: datetime) -> dict:
    """How old are the prices, and are they trustworthy for 'now'?  state: none | live | closed."""
    newest = conn.execute("SELECT MAX(fetched_at) FROM quotes WHERE price IS NOT NULL").fetchone()[0]
    is_open = cal.is_open(now)
    if newest is None:
        return {"state": "none", "as_of": None, "age_minutes": None, "market_open": is_open, "stale": False, "stale_reason": None}
    saved = _parse_utc(newest).astimezone(cal.tz)
    age = max(0, int((now - saved).total_seconds() // 60))
    stale = reason = None
    if is_open:
        if age > int(cfg["briefing"]["stale_open_minutes"]):
            stale, reason = True, "open"
    else:
        last_close = cal.last_session_end(now)
        if last_close is not None and saved < last_close:
            stale, reason = True, "close"
            # Older than the session before that close too: the app was off for one or more whole trading days.
            if cal.latest_session_date(saved) and cal.latest_session_date(saved) < last_close.astimezone(cal.tz).date():
                reason = "days"
    return {"state": "live" if is_open else "closed", "as_of": newest, "saved_pkt": saved, "age_minutes": age,
            "market_open": is_open, "stale": bool(stale), "stale_reason": reason, "prices_day": cal.latest_session_date(saved)}


# ------------------------------------------------------------------ choosing sentences
@dataclass
class Cand:
    section: str
    text: str
    priority: int = 5  # lower = more important
    mandatory: bool = False
    key: str = ""
    order: int = 0


class _Plan:
    def __init__(self) -> None:
        self.items: list[Cand] = []

    def add(self, section: str, key: str, facts: dict | None = None, priority: int = 5, mandatory: bool = False,
            text: str | None = None) -> None:
        body = text if text is not None else engine.render(key, facts or {})
        self.items.append(Cand(section, body, priority, mandatory, key, len(self.items)))

    def choose(self, budget: int) -> list[Cand]:
        chosen = [c for c in self.items if c.mandatory]
        used = sum(words(speechify(c.text)) for c in chosen)  # what is SPOKEN counts
        for c in sorted((c for c in self.items if not c.mandatory), key=lambda c: (c.priority, c.order)):
            w = words(speechify(c.text))
            if used + w <= budget:
                chosen.append(c)
                used += w
        return chosen


def _stale_line(ds: dict) -> tuple[str, dict]:
    if ds["stale_reason"] == "days":
        return "briefing_stale_days", {"day": ds["prices_day"]}
    return ("briefing_stale_open" if ds["stale_reason"] == "open" else "briefing_stale_close"), {}


def _market_part(plan: _Plan, report: dict, ds: dict, when: str, detailed: bool) -> None:
    if ds["state"] == "none":
        plan.add("market", "briefing_no_prices", mandatory=True)
        return
    saved = ds["saved_pkt"]
    if ds["market_open"]:
        plan.add("market", "briefing_open", {"age": ds["age_minutes"], "time": saved.strftime("%H:%M")}, mandatory=True)
    else:
        plan.add("market", "briefing_closed", {"time": saved.strftime("%H:%M"), "saved": saved.date()}, mandatory=True)
    if ds["stale"]:
        plan.add("market", *_stale_line(ds), mandatory=True)
    ins = {i["category"]: i for i in report["market"]["insights"]}
    if not ins:
        plan.add("market", "briefing_market_none", mandatory=True)
        return
    for cat, prio in (("market_day", 1), ("market_trend", 3), ("market_breadth", 4), ("market_drivers", 5),
                      ("market_volatility", 6), ("market_peak", 7)):
        if cat in ins:
            plan.add("market", ins[cat]["template_key"], priority=prio, text=ins[cat]["text"])
    if detailed and "insufficient_history" in ins:
        plan.add("market", "history_market", mandatory=True, text=ins["insufficient_history"]["text"])


def _portfolio_part(plan: _Plan, report: dict, when: str, detailed: bool) -> None:
    pf = report["portfolio"]["state"]
    totals = pf.get("totals", {})
    if not totals.get("lots"):
        plan.add("portfolio", "briefing_no_holdings", mandatory=True)
        return
    if not pf.get("available"):
        plan.add("portfolio", "briefing_holdings_unpriced", mandatory=True)
        return
    if totals["missing_quotes"]:
        plan.add("portfolio", "briefing_missing_prices", {"count": totals["missing_quotes"], "total": totals["lots"]}, mandatory=True)
    prio = {"portfolio_day": 1, "sample_note": 2, "vs_market": 3, "total_gain": 3, "concentration_stock": 6,
            "concentration_sector": 6, "portfolio_beta": 7, "moves_together": 7, "effective_holdings": 8}
    for i in report["portfolio"]["insights"]:
        if i["category"] in prio:
            plan.add("portfolio", i["template_key"], priority=prio[i["category"]], text=i["text"])
        elif i["category"] == "insufficient_history" and detailed:
            plan.add("portfolio", "history_portfolio", mandatory=True, text=i["text"])
    movers = [p for p in pf["positions"] if p["change_pct"] is not None]
    if pf["stock_count"] >= 2 and movers:
        up = max(movers, key=lambda p: p["change_pct"])
        down = min(movers, key=lambda p: p["change_pct"])
        if up["change_pct"] >= 0.005:
            plan.add("portfolio", "holding_top_gainer", {"symbol": up["symbol"], "change_pct": up["change_pct"], "when": when}, priority=7)
        if down["change_pct"] <= -0.005:
            plan.add("portfolio", "holding_top_loser", {"symbol": down["symbol"], "change_pct": down["change_pct"], "when": when}, priority=7)


def _attention_part(plan: _Plan, report: dict, cfg: dict, length: str, when: str) -> None:
    bcfg = cfg["briefing"]
    items = report["needs_attention"]["items"]
    shown = int(bcfg["attention_items"][length])
    for n, item in enumerate(items[:shown]):
        # The top item is one of the briefing's headlines: even the 30-second version keeps it.
        plan.add("attention", item["template_key"], priority=1 + 2 * n, text=item["text"])
        if length == "detailed":  # the other findings about that stock (move split, volume, ...)
            for extra in item["also"][:2]:
                plan.add("attention", extra["id"], priority=10, text=extra["text"])
    if not items:
        plan.add("attention", "attention_none", {"when": when}, priority=2)
    elif len(items) > shown:
        left = len(items) - shown
        plan.add("attention", "attention_more_one" if left == 1 else "attention_more_many", {"count": left}, priority=9)
    if length == "detailed":
        for n in report["upcoming"]["items"][: int(bcfg["notices_detailed"])]:
            plan.add("attention", "notice", priority=9, text=n["text"])
    elif _checks_off(report):  # Short / Standard: at most ONE sentence about the switched-off checks
        plan.add("attention", "checks_off_note", priority=8, mandatory=length == "standard")


def _checks_off(report: dict) -> bool:
    """True while any check that compares today with past days cannot run (too little or too old history)."""
    return bool(report["needs_attention"]["coverage"]["checks_waiting_for_history"])


# ------------------------------------------------------------------ the briefing
def build_briefing(conn: sqlite3.Connection, cfg: dict, cal: MarketCalendar, length: str = "standard",
                   now: datetime | None = None, sensitivity: str = "normal") -> dict:
    if length not in LENGTHS:
        raise ValueError(f"length must be one of {LENGTHS}")
    now = (now or cal.now()).astimezone(cal.tz)
    today, session = now.date(), analytics.prices_session(conn, cal, cal.latest_session_date(now))
    report = engine.build_report(conn, cfg, today=today, session=session, sensitivity=sensitivity)
    when = engine._when(session, today)
    ds = data_state(conn, cfg, cal, now)

    plan = _Plan()
    detailed = length == "detailed"
    _market_part(plan, report, ds, when, detailed)
    _portfolio_part(plan, report, when, detailed)
    has_holdings = bool(report["portfolio"]["state"].get("totals", {}).get("lots"))
    if has_holdings and ds["state"] != "none":
        _attention_part(plan, report, cfg, length, when)

    # The ending: a calm closing line, then the disclaimer. Both always present, in the last section.
    last = "attention" if any(c.section == "attention" for c in plan.items) else \
        "portfolio" if any(c.section == "portfolio" for c in plan.items) else "market"
    plan.add(last, "closing_short" if length == "short" else "closing_line", mandatory=True)
    plan.add(last, "disclaimer", mandatory=True)

    chosen = plan.choose(int(cfg["briefing"]["word_budget"][length]))
    chosen.sort(key=lambda c: ([s for s, _ in SECTIONS].index(c.section), c.order))
    sentences, sections = [], []
    for sid, title in SECTIONS:
        group = [c for c in chosen if c.section == sid]
        if not group:
            continue
        if engine.current_language() == "ur":
            from .i18n_ur import SECTIONS_UR
            title = SECTIONS_UR[sid]
        sections.append({"id": sid, "title": title, "first": len(sentences), "count": len(group)})
        for c in group:
            sentences.append({"id": f"{sid[0]}{len(sentences) + 1}", "section": sid, "text": c.text,
                              "speech": speechify(c.text), "key": c.key})
    spoken_words = sum(words(s["speech"]) for s in sentences)
    saved = ds.get("saved_pkt")
    return {
        "date": today.isoformat(),
        "length": length,
        "lang": engine.current_language(),
        "sensitivity": sensitivity,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "session_date": session.isoformat() if session else None,
        "data": {
            "state": ds["state"], "as_of": ds["as_of"], "as_of_pkt": saved.strftime("%Y-%m-%d %H:%M") if saved else None,
            "age_minutes": ds["age_minutes"], "market_open": ds["market_open"], "stale": ds["stale"],
        },
        "checks_off": _checks_off(report),
        "sections": sections,
        "sentences": sentences,
        "word_count": spoken_words,
        "estimated_seconds": round(spoken_words / float(cfg["briefing"]["words_per_minute"]) * 60),
        "disclaimer": DISCLAIMER,
        "fingerprint": fingerprint(conn, cal, now, length, sensitivity),
    }


# ------------------------------------------------------------------ keeping the stored copy fresh
def fingerprint(conn: sqlite3.Connection, cal: MarketCalendar, now: datetime, length: str, sensitivity: str = "normal") -> str:
    """Changes whenever anything the briefing says could change: holdings, prices, market open/closed,
    the day, how old the prices are (rounded the way the briefing words it), or the user's
    needs-attention sensitivity (Low / Normal / High)."""
    q = conn.execute("SELECT COUNT(*), MAX(fetched_at), ROUND(SUM(index_points), 2), ROUND(SUM(price), 4) FROM quotes").fetchone()
    held = conn.execute(
        "SELECT h.id, h.symbol, h.shares, h.buy_price, h.buy_date, h.is_sample, q.price, q.change, q.fetched_at "
        "FROM my_holdings h LEFT JOIN quotes q ON q.symbol = h.symbol WHERE h.deleted_at IS NULL ORDER BY h.id").fetchall()
    hist = conn.execute("SELECT COUNT(*), MAX(date) FROM price_history").fetchone()
    notes = conn.execute("SELECT COUNT(*), MAX(date) FROM announcements").fetchone()
    newest = _parse_utc(q[1])
    age = None if newest is None else engine._age(max(0, int((now - newest).total_seconds() // 60)))
    blob = json.dumps([BRIEFING_VERSION, length, sensitivity, now.date().isoformat(), cal.is_open(now), age, list(q), [list(r) for r in held],
                       list(hist), list(notes), cal.latest_session_date(now) and cal.latest_session_date(now).isoformat()],
                      default=str)
    return hashlib.sha1(blob.encode()).hexdigest()


def store(conn: sqlite3.Connection, brief: dict) -> None:
    """Save the standard briefing for the day (table `briefing`, one row per date)."""
    conn.execute(
        "INSERT OR REPLACE INTO briefing(date, facts_json, text, generated_at) VALUES (?,?,?,?)",
        (brief["date"], json.dumps(brief, ensure_ascii=False), "\n".join(s["text"] for s in brief["sentences"]),
         brief["generated_at"]))
    conn.commit()


def stored(conn: sqlite3.Connection, day: str) -> dict | None:
    row = conn.execute("SELECT facts_json FROM briefing WHERE date=?", (day,)).fetchone()
    if not row:
        return None
    try:
        return json.loads(row["facts_json"])
    except ValueError:
        return None


def build_and_store(conn: sqlite3.Connection, cfg: dict, cal: MarketCalendar, now: datetime | None = None) -> dict:
    brief = build_briefing(conn, cfg, cal, "standard", now)
    store(conn, brief)
    return brief


def get_briefing(conn: sqlite3.Connection, cfg: dict, cal: MarketCalendar, length: str = "standard",
                 now: datetime | None = None, sensitivity: str = "normal") -> tuple[dict, str]:
    """(briefing, source). The standard briefing comes from the stored copy when nothing has changed since
    it was built, else it is rebuilt and stored again. Other lengths are built on the spot (cheap, SQLite only)."""
    now = (now or cal.now()).astimezone(cal.tz)
    # The scheduler's date-only cache belongs exclusively to the local portfolio.
    if conn.execute("SELECT portfolio_owner()").fetchone()[0] != "local":
        return build_briefing(conn, cfg, cal, length, now, sensitivity), "built"
    # the stored copy is the English, Normal-sensitivity one
    if length == "standard" and sensitivity == "normal" and engine.current_language() == "en":
        old = stored(conn, now.date().isoformat())
        if old and old.get("fingerprint") == fingerprint(conn, cal, now, "standard"):
            return old, "stored"
        brief = build_briefing(conn, cfg, cal, "standard", now)
        try:
            store(conn, brief)
        except sqlite3.Error:  # e.g. database busy: still answer, just don't cache
            pass
        return brief, "built"
    return build_briefing(conn, cfg, cal, length, now, sensitivity), "built"
