"""Insight engine (PLAN 4b): rules -> Insight objects -> ranking -> plain-language text.

The app never gives buy / sell / hold advice. It states facts, each backed by a number, a comparison
and a plain explanation of how we know ("how_we_know").

How a sentence is made: a rule computes FACTS (numbers, names) from analytics.py; a TEMPLATE below only
slots those facts in. Templates never produce numbers. The formatter adds the unit and sign to every
number, so "+0.35%" and "−Rs 3,200" always say what they are. A test scans every template and every
generated sentence for banned words (config/insights.yaml, section 4b-E).

Phase 4a covers the rules that need no price history. Phase 4b adds the rules that compare today with the
past (unusual move, streak, own-history volume, beta, market strength / trend / jumpiness / distance from the
52-week high, unusual portfolio day, holdings that move together); the numbers come from history_metrics.py.
When the saved history cannot support a rule, it returns an honest "insufficient history" note instead.
"""

from __future__ import annotations

import contextvars
import sqlite3
import string
from contextlib import contextmanager
from dataclasses import asdict, dataclass, field
from datetime import date

from . import analytics
from . import history_metrics as hm

MINUS = "−"  # a real minus sign (easier to see and hear than a hyphen)
DAY_DECIMALS_FROM = 1000  # Rs amounts of at least this size are shown without decimals

SENSITIVITY_LEVELS = ("low", "normal", "high")


# ------------------------------------------------------------------ number formatting
def _sign(v: float) -> str:
    return "+" if v > 0 else MINUS if v < 0 else ""


def _pct(v: float) -> str:  # signed percent: "+1.80%" / "−0.40%"
    return "0.00%" if abs(v) < 0.005 else f"{_sign(v)}{abs(v):.2f}%"


def _rs(v: float, signed: bool = True) -> str:  # "+Rs 12,400" / "−Rs 3.50" / "Rs 312.55"
    digits = 0 if abs(v) >= DAY_DECIMALS_FROM else 2
    body = f"Rs {abs(v):,.{digits}f}"
    return f"{_sign(v)}{body}" if signed else body


def _date(v: date | str) -> str:
    d = date.fromisoformat(v) if isinstance(v, str) else v
    return f"{d.day} {d:%b}"


def _drivers(items: list[dict]) -> str:
    parts = [f"{i['symbol']} ({_pts(i['points'])})" for i in items]
    return ", ".join(parts[:-1]) + (" and " if len(parts) > 1 else "") + parts[-1] if parts else ""


def _age(minutes: float) -> str:  # "1 minute", "12 minutes", "3 hours", "2 days"
    m = max(int(minutes), 1)
    if m < 60:
        return f"{m} minute{'s' if m != 1 else ''}"
    if m < 48 * 60:
        h = round(m / 60)
        return f"{h} hour{'s' if h != 1 else ''}"
    d = round(m / 1440)
    return f"{d} days"


def _pts(v: float) -> str:
    return f"{_sign(v)}{abs(v):,.1f} points"


FORMATS = {
    "pct": _pct,
    "pcta": lambda v: f"{abs(v):.2f}%",  # unsigned: the sentence already says "up" / "down" / "below"
    "share": lambda v: f"{v:.0f}%",  # share of the portfolio: "38%"
    "yld": lambda v: f"{v:.2f}%",  # dividend yield
    "pp": lambda v: f"{abs(v):.1f} percentage points",
    "rs": _rs,
    "rsu": lambda v: _rs(v, signed=False),
    "pts": _pts,
    "n0": lambda v: f"{v:,.0f}",
    "n1": lambda v: f"{v:.1f}",
    "n2": lambda v: f"{MINUS if v < 0 else ''}{abs(v):.2f}",  # beta, correlation: "1.35", "−0.20"
    "x": lambda v: f"{v:.1f} times",
    "pe": lambda v: f"{v:.1f}",
    "date": _date,
    "drivers": _drivers,
    "age": lambda m: _age(m),
    "time": lambda v: str(v),
}


# ------------------------------------------------------------------ language (PLAN phase D)
# The language for everything rendered in this request: set by the API with `with language("ur"):`. A context
# variable keeps two requests in different languages apart, even when they run at the same time.
_LANG: contextvars.ContextVar[str] = contextvars.ContextVar("briefing_language", default="en")
LANGUAGES = ("en", "ur")


@contextmanager
def language(lang: str):
    token = _LANG.set(lang if lang in LANGUAGES else "en")
    try:
        yield
    finally:
        _LANG.reset(token)


def current_language() -> str:
    return _LANG.get()


class _Formatter(string.Formatter):
    def format_field(self, value, format_spec):
        fn = None
        if _LANG.get() == "ur":
            from .i18n_ur import FORMATS_UR
            fn = FORMATS_UR.get(format_spec)
        fn = fn or FORMATS.get(format_spec)
        return fn(value) if fn else super().format_field(value, format_spec)


_fmt = _Formatter()


# ------------------------------------------------------------------ templates (words only, no numbers)
TEMPLATES: dict[str, str] = {
    # market
    "market_up": "The KSE-100 rose {when}, up {change_pct:pcta} ({points:pts}).",
    "market_down": "The KSE-100 fell {when}, down {change_pct:pcta} ({points:pts}).",
    "market_flat": "The KSE-100 was little changed {when}: {change_pct:pct} ({points:pts}).",
    "market_up_points": "The KSE-100 rose {when} by {points:pts}.",
    "market_down_points": "The KSE-100 fell {when} by {points:pts}.",
    "market_flat_points": "The KSE-100 was little changed {when} ({points:pts}).",
    # (4b) the same day, with its size judged against the index's own typical daily move
    "market_up_modest": "The KSE-100 rose modestly {when}, up {change_pct:pcta} ({points:pts}).",
    "market_up_strong": "The KSE-100 rose strongly {when}, up {change_pct:pcta} ({points:pts}).",
    "market_up_sharp": "The KSE-100 rose sharply {when}, up {change_pct:pcta} ({points:pts}): an unusually large move for it.",
    "market_down_modest": "The KSE-100 fell modestly {when}, down {change_pct:pcta} ({points:pts}).",
    "market_down_strong": "The KSE-100 fell strongly {when}, down {change_pct:pcta} ({points:pts}).",
    "market_down_sharp": "The KSE-100 fell sharply {when}, down {change_pct:pcta} ({points:pts}): an unusually large move for it.",
    "market_trend_rising": "The KSE-100 has been rising over recent weeks: it is above its {short_days:n0}-day and {long_days:n0}-day averages, and changed {month_pct:pct} over the past month.",
    "market_trend_falling": "The KSE-100 has been falling over recent weeks: it is below its {short_days:n0}-day and {long_days:n0}-day averages, and changed {month_pct:pct} over the past month.",
    "market_trend_sideways": "The KSE-100 has moved sideways over recent weeks, without a clear rise or fall: it changed {month_pct:pct} over the past month.",
    "market_volatility_jumpy": "The market has been jumpier than usual lately: the KSE-100's typical daily move over the last {recent_days:n0} trading days is {ratio:x} its usual size over the past year.",
    "market_volatility_calm": "The market has been unusually calm lately: the KSE-100's typical daily move over the last {recent_days:n0} trading days is {ratio:x} its usual size over the past year.",
    "market_peak": "The KSE-100 is {below_pct:pcta} below its 52-week high of {high:n0} points, reached on {high_date:date}.",
    "breadth_broad_gains": "Gains were broad: {advancers:n0} of {count:n0} KSE-100 stocks rose.",
    "breadth_broad_losses": "Losses were broad: {decliners:n0} of {count:n0} KSE-100 stocks fell.",
    "breadth_narrow_up": "The index rose, but only {advancers:n0} of {count:n0} stocks did: the gains came from a few big stocks.",
    "breadth_narrow_down": "The index fell even though {advancers:n0} of {count:n0} stocks rose: a few big stocks pulled it down.",
    "breadth_mixed": "{advancers:n0} of {count:n0} KSE-100 stocks rose and {decliners:n0} fell.",
    "drivers_up": "The biggest contributors to the rise were {drivers:drivers}.",
    "drivers_down": "The biggest contributors to the fall were {drivers:drivers}.",
    "drivers_flat": "The stocks that moved the index most were {drivers:drivers}.",
    # the whole market (Market page)
    "market_all_breadth": "Across all listed shares with a price, {up:n0} rose and {down:n0} fell, out of {count:n0}.",
    "sector_best": "The sector that rose most was {sector}, up {change_pct:pcta} on average, weighted by company size.",
    "sector_worst": "The sector that fell most was {sector}, down {change_pct:pcta} on average, weighted by company size.",
    "breadth_history": "Over the last {days:n0} saved trading days, at least two in three shares that moved rose on {broad_up:n0} days, and at least two in three fell on {broad_down:n0} days.",
    # the portfolio's year (calendar)
    "calendar_updown": "Of {count:n0} saved trading days, your holdings rose on {up:n0} and fell on {down:n0}.",
    "calendar_best": "The best day was {date:date}: {change_pct:pct} ({change:rs}).",
    "calendar_worst": "The worst day was {date:date}: {change_pct:pct} ({change:rs}).",
    "calendar_streak": "The longest run of rising days was {run:n0} trading days in a row, ending on {end:date}.",
    # portfolio
    "portfolio_day_up": "Your portfolio is up {day_abs:rsu} ({day_change_pct:pct}) {when}.",
    "portfolio_day_down": "Your portfolio is down {day_abs:rsu} ({day_change_pct:pct}) {when}.",
    "portfolio_day_flat": "Your portfolio is little changed {when}: {day_change:rs} ({day_change_pct:pct}).",
    "portfolio_vs_market_better": "Your portfolio did better than the KSE-100 by {gap:pp} {when}.",
    "portfolio_vs_market_worse": "Your portfolio did worse than the KSE-100 by {gap:pp} {when}.",
    "portfolio_gain_up": "Compared with what you paid, your holdings are up {pl_abs:rsu} ({pl_pct:pct}).",
    "portfolio_gain_down": "Compared with what you paid, your holdings are down {pl_abs:rsu} ({pl_pct:pct}).",
    "portfolio_sample_note": "Part of this portfolio is a sample, so its figures are for illustration only.",
    "concentration_stock": "{symbol} is {weight:share} of your portfolio's value.",
    "concentration_sector": "{sector} companies make up {weight:share} of your portfolio's value.",
    "effective_holdings": "Your {count:n0} stocks are weighted like about {effective:n1} equal-sized holdings.",
    "portfolio_unusual_up": "Your portfolio's rise {when} ({change_pct:pct}) is about {ratio:x} its typical daily move of {sigma:pcta}, which is unusual for it.",
    "portfolio_unusual_down": "Your portfolio's fall {when} ({change_pct:pct}) is about {ratio:x} its typical daily move of {sigma:pcta}, which is unusual for it.",
    "portfolio_beta_more": "Your portfolio has tended to swing more than the KSE-100: its beta, the money-weighted average of your stocks' betas, is {beta:n2}.",
    "portfolio_beta_less": "Your portfolio has tended to swing less than the KSE-100: its beta, the money-weighted average of your stocks' betas, is {beta:n2}.",
    "moves_together": "Your stocks have tended to rise and fall together: their average correlation over the last {n:n0} shared trading days is {average:n2}.",
    "moves_together_pair": "{a} and {b} moved most closely together, with a correlation of {r:n2}.",
    # holdings
    "limit_upper": "{symbol} reached its daily upper price limit of {limit:rsu} {when}. PSX does not let a stock trade above this level in one day.",
    "limit_lower": "{symbol} reached its daily lower price limit of {limit:rsu} {when}. PSX does not let a stock trade below this level in one day.",
    "week52_high_new": "{symbol} is trading at or above its 52-week high of {high:rsu}.",
    "week52_high_near": "{symbol} is {gap:pcta} below its 52-week high of {high:rsu}.",
    "week52_low_new": "{symbol} is trading at or below its 52-week low of {low:rsu}.",
    "week52_low_near": "{symbol} is {gap:pcta} above its 52-week low of {low:rsu}.",
    "volume_spike": "{symbol} has traded {volume:n0} shares {when}, {ratio:x} PSX's 30-day average of {average:n0} shares a day.",
    "volume_spike_own": "{symbol} has traded {volume:n0} shares {when}, {ratio:x} its average of {average:n0} shares a day over the last {days:n0} trading days.",
    "unusual_up": "{symbol} rose {abs_pct:pcta} {when}, about {ratio:x} its typical daily move of {sigma:pcta}. That is unusual for this stock.",
    "unusual_down": "{symbol} fell {abs_pct:pcta} {when}, about {ratio:x} its typical daily move of {sigma:pcta}. That is unusual for this stock.",
    "move_in_range": "{symbol}'s move {when} ({change_pct:pct}) is within its usual range: about {ratio:x} its typical daily move of {sigma:pcta}.",
    "streak_up": "{symbol} has closed higher {days:n0} trading days in a row, since {since:date}.",
    "streak_down": "{symbol} has closed lower {days:n0} trading days in a row, since {since:date}.",
    "beta_more": "Over the last {n:n0} trading days, {symbol} tended to swing more than the KSE-100: its beta is {beta:n2}, so when the index moved, {symbol} moved about {beta:n2} times as much on average.",
    "beta_less": "Over the last {n:n0} trading days, {symbol} tended to swing less than the KSE-100: its beta is {beta:n2}, so when the index moved, {symbol} moved about {beta:n2} times as much on average.",
    "beta_same": "Over the last {n:n0} trading days, {symbol} tended to move about as much as the KSE-100: its beta is {beta:n2}.",
    "beta_against": "Over the last {n:n0} trading days, {symbol} tended to move against the KSE-100: its beta is {beta:n2}.",
    "notice_results": "{symbol} published a financial results announcement on {date:date}.",
    "notice_board_meeting": "{symbol} published a board meeting notice on {date:date}.",
    "notice_dividend": "{symbol} published a dividend notice on {date:date}.",
    "valuation_high": "{symbol} is priced high relative to similar companies: its P/E is {pe:pe}, compared with a median of {median:pe} for {peers:n0} other companies in the {sector} sector.",
    "valuation_low": "{symbol} is priced low relative to similar companies: its P/E is {pe:pe}, compared with a median of {median:pe} for {peers:n0} other companies in the {sector} sector.",
    "valuation_inline": "{symbol}'s P/E is {pe:pe}, compared with a median of {median:pe} for {peers:n0} other companies in the {sector} sector: neither high nor low enough to stand out.",
    "valuation_loss": "{symbol} lost {loss:rsu} per share in its latest full year, so a P/E comparison does not apply.",
    "valuation_none": "PSX shows no P/E for {symbol} right now (this can happen when earnings were negative), so no comparison is made.",
    "dividend_high": "{symbol}'s dividend yield of {yield:yld} a year is higher than the {median:yld} median of {peers:n0} other dividend-paying companies in the {sector} sector.",
    "dividend_low": "{symbol}'s dividend yield of {yield:yld} a year is lower than the {median:yld} median of {peers:n0} other dividend-paying companies in the {sector} sector.",
    "dividend_inline": "{symbol}'s dividend yield of {yield:yld} a year, against a median of {median:yld} for {peers:n0} other dividend-paying companies in the {sector} sector, is not far enough from it to stand out.",
    "attribution_sector": "{symbol} moved {stock_pct:pct} {when}. About {market_pct:pct} of that matches the market's move, {sector_pct:pct} comes from its sector ({sector}), and {specific_pct:pct} is specific to the company.",
    "attribution_market": "{symbol} moved {stock_pct:pct} {when}. About {market_pct:pct} of that matches the market's move and {specific_pct:pct} is specific to the company. There are too few other companies in its sector ({sector}) to estimate a sector effect.",
    # briefing (Phase 6): data age, honest "not available" lines, closing
    "briefing_open": "The market is open. Prices were last updated {age:age} ago, at {time:time} PKT.",
    "briefing_closed": "The market is closed. Prices were last checked at {time:time} PKT on {saved:date}.",
    "briefing_stale_open": "These prices are older than expected while the market is open, so they may have changed since.",
    "briefing_stale_days": "These prices are from the trading day of {day:date}. The app has not read prices since then, so they are out of date.",
    "briefing_stale_close": "These prices were saved before the last close, so they may differ from the final closing prices.",
    "briefing_no_prices": "No prices have been saved yet, so there is little to report.",
    "briefing_market_none": "The KSE-100's move for this trading day is not saved, so there is no market summary.",
    "briefing_no_holdings": "You have not added any holdings yet, so there is no portfolio to report. You can add some on the Holdings page.",
    "briefing_holdings_unpriced": "None of your holdings has a saved price yet, so there are no portfolio figures.",
    "briefing_missing_prices": "{count:n0} of your {total:n0} holding entries have no saved price yet, and are left out of these figures.",
    "holding_top_gainer": "{symbol} was the biggest riser among your stocks {when}: {change_pct:pct}.",
    "holding_top_loser": "{symbol} was the biggest faller among your stocks {when}: {change_pct:pct}.",
    "attention_none": "The checks that are running found nothing unusual in your holdings {when}.",
    "attention_more_one": "One more item is listed on the Home screen.",
    "attention_more_many": "{count:n0} more items are listed on the Home screen.",
    "checks_off_note": "Some checks that compare today with past days are switched off, so a quiet day here does not rule those out.",
    "closing_line": "That is everything in this briefing. The details are on the Portfolio page whenever you want them.",
    "closing_short": "That is everything in this briefing.",
    "disclaimer": "Information only, not investment advice.",
    # honest "not yet" notes (checks that compare today with the past)
    "history_market": "How big today's index move is, its recent trend and how jumpy the market has been all compare today with past days, so they stay switched off. {reason}",
    "history_portfolio": "Unusual-day checks, how your holdings move together and how strongly your portfolio follows the market all compare today with past days, so they stay switched off. {reason}",
    "history_holding": "Checks for an unusual move in {symbol}, such as comparing it with its own recent swings, stay switched off. {reason}",
}

HISTORY_REASONS = {
    "none": "No prices have been saved yet, and about {needed:n0} trading days are needed.",
    "few": "Only {days:n0} days of recent prices are saved so far, and about {needed:n0} are needed.",
    "stale": "The latest saved price is from {last_date:date}, which is too old to compare with.",
}

# "How we know": the plain explanation shown behind the (i) button.
HOW: dict[str, str] = {
    "market": "The portal shows no row for the index itself, so its move is rebuilt from the 100 stocks in it: each stock's price change, weighted by its share of the index. Wording such as strong or sharp needs history to judge, so none is used.",
    "breadth": "Counted how many of the 100 KSE-100 stocks are above or below yesterday's closing price. At least {up_threshold:n0}% rising is called broad gains, at most {down_threshold:n0}% broad losses.",
    "drivers": "Each KSE-100 stock adds or removes index points in proportion to its size and its price change. These are the stocks that added or removed the most.",
    "portfolio_day": "Added up each holding's shares times its price change since the previous close. Only holdings that have a price are counted.",
    "vs_market": "Compared your portfolio's percentage change with the KSE-100's. Shown only when the gap is at least {min_gap:pp}.",
    "gain": "Your holdings' current value minus what you paid (shares times your purchase price). It changes as prices change, and it is only a paper figure until the shares are sold.",
    "concentration_stock": "Each stock's current value divided by the portfolio's total value. Mentioned when one stock is more than {limit:n0}%.",
    "concentration_sector": "Added up the value of holdings in each sector. Mentioned when one sector is more than {limit:n0}%.",
    "effective_holdings": "1 divided by the sum of each holding's squared share of the portfolio. Equal-sized holdings give their own count; one dominant holding gives a lower number. Shown when it is under half of your stock count.",
    "limit": "PSX sets a daily price band around yesterday's close. The stock's price is at the edge of today's band.",
    "week52": "Compared the latest price with the highest and lowest price of the past 52 weeks, as shown on PSX's company page. Mentioned when within {pct:n1}% of either.",
    "volume": "Compared the shares traded in the latest session with the average daily volume over the past 30 days, which PSX publishes. Shown when it is at least {multiple:x} the average. While the market is open today's volume is only partial.",
    "notice": "PSX notices show the day they were published, not the date of the event they announce, so this is a recent notice, not a countdown to an event.",
    "valuation": "P/E is the price divided by the last 12 months of earnings per share. Compared with the median P/E of the other companies in the same sector. At least {high:x} the median is called priced high, at most {low:x} priced low.",
    "valuation_loss": "P/E divides the price by earnings. With negative earnings it has no meaning, so it is not compared.",
    "dividend": "Dividend yield is the yearly dividend as a share of the price. Compared with the median of dividend-paying companies in the same sector.",
    "attribution_assumed": "The market part assumes this stock moves one-for-one with the KSE-100 (beta = 1), because there is not yet enough saved price history to measure how closely it really follows the market. ",
    "attribution_sector": "The sector part is the average move of the {peers:n0} other {sector} companies (weighted by size) minus the market's move. What is left is specific to the company.",
    "attribution_nosector": "There are fewer than {min_peers:n0} other companies in this sector, so no sector effect is estimated and everything beyond the market's move is shown as specific to the company.",
    "history": "Comparing today with the past needs about {needed:n0} trading days of saved prices. Better to say nothing than to guess.",
    # 4b
    "market_z": "The index's move is rebuilt from its 100 stocks, then compared with its typical daily move over the last {n:n0} trading days ({sigma:pcta}). Under {flat:n1} times that is called little changed, under {modest:n1} modest, under {strong:n1} strong, and more sharp.",
    "trend": "Compared the latest KSE-100 level with its average over the last {short_days:n0} and {long_days:n0} saved trading days. Above both, with the shorter average above the longer, is called rising; below both, falling; anything else, sideways. It describes the past, not the future.",
    "volatility_market": "The typical daily move of the last {recent_days:n0} trading days, compared with its usual (median) size over the past {baseline_n:n0} daily changes. {jumpy:n1} times or more is called jumpier than usual, {calm:n1} times or less unusually calm.",
    "peak": "The highest saved KSE-100 closing level of the past 52 weeks, compared with the latest level. Mentioned when the gap is more than {min:n0}%.",
    "unusual": "Compared today's change with this stock's typical daily move: the standard deviation of its last {n:n0} daily changes between back-to-back trading days. Today does not count towards its own typical move. {threshold:n1} times or more is called unusual (sensitivity setting: {level}).",
    "streak": "Counted the trading days in a row on which the closing price rose (or fell). A missing day or an unchanged close ends the count.",
    "volume_own": "Compared the shares traded in the latest session with the average of the last {days:n0} saved trading days. Shown when it is at least {multiple:x} the average. While the market is open today's volume is only partial.",
    "beta": "Beta is the slope of this stock's daily changes against the KSE-100's on the same days (their covariance divided by the index's variance). Above {high:n1} is called swinging more than the market, below {low:n1} less. It describes the past, not the future.",
    "attribution_measured": "The market part uses this stock's beta of {beta:n2}, measured over the last {n:n0} trading days it shares with the KSE-100. ",
    "portfolio_unusual": "Your current holdings were valued on each past day that has a saved close for all of them, which gives the portfolio's typical daily move over the last {n:n0} trading days. {threshold:n1} times or more is called unusual (sensitivity setting: {level}).",
    "portfolio_beta": "The average of your stocks' betas, weighted by how much money is in each. Above {high:n1} is called swinging more than the market, below {low:n1} less.",
    "together": "The average of the correlations between every pair of your stocks over their last {n:n0} or more shared daily changes. Above {high:n1} is called tending to rise and fall together. Correlation describes the past, not the future.",
}


def render(template_key: str, facts: dict) -> str:
    if _LANG.get() == "ur":
        from .i18n_ur import TEMPLATES_UR, localize_facts
        return _fmt.format(TEMPLATES_UR[template_key], **localize_facts(facts))
    return _fmt.format(TEMPLATES[template_key], **facts)


def render_text(template: str, facts: dict) -> str:
    """Fill any template string with the same number formats (used by the Ask answers)."""
    if _LANG.get() == "ur":
        from .i18n_ur import localize_facts
        facts = localize_facts(facts)
    return _fmt.format(template, **facts)


def _how(key: str, **values) -> str:
    return _fmt.format(HOW[key], **values)


# ------------------------------------------------------------------ the Insight object
@dataclass
class Insight:
    id: str
    scope: str  # 'market' | 'portfolio' | 'holding'
    subject: str | None  # symbol for holdings
    severity: str  # 'attention' | 'info' | 'context'
    score: float
    facts: dict
    template_key: str
    how_we_know: str
    text: str = ""
    category: str = ""  # the rule name, e.g. 'price_limit_hit'

    def to_dict(self) -> dict:
        return asdict(self)


def _make(cfg: dict, rule: str, scope: str, subject: str | None, severity: str, magnitude: float,
          weight: float, key: str, facts: dict, how: str) -> Insight:
    """score = severity weight x magnitude x position weight (PLAN 4b-D). 'context' items never rank."""
    sev_w = cfg["ranking"]["severity_weight"].get(severity, 0)
    score = sev_w * magnitude * (cfg["ranking"]["position_floor"] + weight)
    return Insight(
        id=f"{key}:{subject or scope}", scope=scope, subject=subject, severity=severity, score=round(score, 3),
        facts=facts, template_key=key, how_we_know=how, text=render(key, facts), category=rule,
    )


def _when(session: date | None, today: date) -> str:  # English; render() turns it into Urdu when needed
    if session is None or session == today:
        return "today"
    return f"on {_date(session)}"


def _history_reason(h: dict) -> str:
    if _LANG.get() == "ur":
        from .i18n_ur import HISTORY_REASONS_UR
        return _fmt.format(HISTORY_REASONS_UR[h["reason"]], **h)
    return _fmt.format(HISTORY_REASONS[h["reason"]], **h)


def _history_insight(cfg: dict, scope: str, subject: str | None, h: dict, extra: dict | None = None) -> Insight:
    facts = {**h, **(extra or {})}
    facts["reason"] = _history_reason(h)
    key = f"history_{scope}"
    return _make(cfg, "insufficient_history", scope, subject, "context", 0, 0, key, facts, _how("history", needed=h["needed"]))


# ------------------------------------------------------------------ market rules
def _market_strength(cfg: dict, z: float) -> str:
    """|z| of the index's move -> flat / modest / strong / sharp (thresholds in insights.yaml)."""
    b = cfg["market"]["day_move_z"]
    a = abs(z)
    return "flat" if a < b["flat_below"] else "modest" if a < b["modest_below"] else "strong" if a < b["strong_below"] else "sharp"


def market_insights(cfg: dict, market: dict, session: date | None, today: date, hist: dict,
                    mm: dict | None = None) -> list[Insight]:
    """`mm` = history_metrics.market_metrics (None when the index history cannot be used)."""
    if not market.get("available"):
        return []
    when = _when(session, today)
    m = market
    out: list[Insight] = []
    facts = {"when": when, "change_pct": m["change_pct"], "points": m["points_change"], "direction": m["direction"]}
    z = (mm or {}).get("z") or {}
    if m["change_pct"] is not None and z.get("z") is not None:
        strength = _market_strength(cfg, z["z"])
        direction = "up" if m["change_pct"] > 0 else "down"
        key = "market_flat" if strength == "flat" else f"market_{direction}_{strength}"
        b = cfg["market"]["day_move_z"]
        out.append(_make(cfg, "market_day", "market", None, "info", 1, 0, key,
                         {**facts, "strength": strength, "z": z["z"], "sigma": z["sigma"], "n": z["n"]},
                         _how("market_z", n=z["n"], sigma=z["sigma"], flat=b["flat_below"], modest=b["modest_below"],
                              strong=b["strong_below"])))
    else:
        suffix = "" if m["change_pct"] is not None else "_points"
        out.append(_make(cfg, "market_day", "market", None, "info", 1, 0, f"market_{m['direction']}{suffix}", facts, HOW["market"]))
    if m["breadth"] == "broad_gains":
        bkey = "breadth_broad_gains"
    elif m["breadth"] == "broad_losses":
        bkey = "breadth_broad_losses"
    else:
        bkey = "breadth_mixed"
    if m["narrow"]:
        bkey = "breadth_narrow_up" if m["direction"] == "up" else "breadth_narrow_down"
    out.append(_make(cfg, "market_breadth", "market", None, "info", 1, 0, bkey,
                     {k: m[k] for k in ("advancers", "decliners", "unchanged", "count", "breadth_up_pct")},
                     _how("breadth", up_threshold=cfg["market"]["breadth_broad_gain_pct"],
                          down_threshold=cfg["market"]["breadth_broad_loss_pct"])))
    if m["drivers"]:
        out.append(_make(cfg, "market_drivers", "market", None, "info", 1, 0, f"drivers_{m['direction']}",
                         {"drivers": m["drivers"]}, HOW["drivers"]))
    mcfg = cfg["market"]
    trend = (mm or {}).get("trend")
    if trend and trend["month_pct"] is not None:
        out.append(_make(cfg, "market_trend", "market", None, "info", 1, 0, f"market_trend_{trend['state']}", trend,
                         _how("trend", short_days=trend["short_days"], long_days=trend["long_days"])))
    vol = (mm or {}).get("volatility")
    if vol and vol["state"] != "usual":
        out.append(_make(cfg, "market_volatility", "market", None, "info", 1, 0, f"market_volatility_{vol['state']}", vol,
                         _how("volatility_market", recent_days=vol["recent_days"], baseline_n=vol["baseline_n"],
                              jumpy=mcfg["volatility"]["jumpy_ratio"], calm=mcfg["volatility"]["calm_ratio"])))
    peak = (mm or {}).get("peak")
    if peak and peak["below_pct"] > mcfg["below_52w_high_min_pct"]:
        out.append(_make(cfg, "market_peak", "market", None, "info", 1, 0, "market_peak", peak,
                         _how("peak", min=mcfg["below_52w_high_min_pct"])))
    h = hist["KSE100"]
    if not h["usable"]:
        out.append(_history_insight(cfg, "market", None, h))
    elif z.get("z") is None or not trend:
        out.append(_history_insight(cfg, "market", None, {**h, "reason": "few", "days": z.get("n", 0)}))
    return out


# ------------------------------------------------------------------ portfolio rules
def portfolio_insights(cfg: dict, pf: dict, market: dict, session: date | None, today: date, hist: dict,
                       pm: dict | None = None, sensitivity: str = "normal") -> list[Insight]:
    """`pm` = history_metrics.portfolio_metrics (None when the holdings' history cannot be used)."""
    if not pf.get("available"):
        return []
    pcfg = cfg["portfolio"]
    when = _when(session, today)
    t = pf["totals"]
    out: list[Insight] = []

    if t["day_change"] is not None and t["day_change_pct"] is not None:
        d = t["day_change"]
        state = "up" if d > 0 and t["day_change_pct"] >= 0.005 else "down" if d < 0 and t["day_change_pct"] <= -0.005 else "flat"
        out.append(_make(cfg, "portfolio_day", "portfolio", None, "info", 1, 0, f"portfolio_day_{state}",
                         {"when": when, "day_change": d, "day_abs": abs(d), "day_change_pct": t["day_change_pct"]},
                         HOW["portfolio_day"]))
        gap = pf["vs_market_gap_pts"]
        if gap is not None and abs(gap) >= pcfg["vs_market_gap_points"]:
            out.append(_make(cfg, "vs_market", "portfolio", None, "info", 1, 0,
                             "portfolio_vs_market_better" if gap > 0 else "portfolio_vs_market_worse",
                             {"when": when, "gap": gap}, _how("vs_market", min_gap=pcfg["vs_market_gap_points"])))
    if t["pl"] is not None and t["pl_pct"] is not None:
        out.append(_make(cfg, "total_gain", "portfolio", None, "info", 1, 0,
                         "portfolio_gain_up" if t["pl"] >= 0 else "portfolio_gain_down",
                         {"pl": t["pl"], "pl_abs": abs(t["pl"]), "pl_pct": t["pl_pct"]}, HOW["gain"]))
    if pf["has_sample"]:
        out.append(_make(cfg, "sample_note", "portfolio", None, "context", 0, 0, "portfolio_sample_note", {},
                         "You added the sample portfolio. Its purchase prices are estimates and its share counts are invented."))
    if pf["stock_count"] >= 2:
        big = pf["largest_stock"]
        if big["weight_pct"] > pcfg["concentration_stock_pct"]:
            out.append(_make(cfg, "concentration_stock", "portfolio", big["symbol"], "info", 1, 0, "concentration_stock",
                             {"symbol": big["symbol"], "weight": big["weight_pct"]},
                             _how("concentration_stock", limit=pcfg["concentration_stock_pct"])))
        sec = pf["largest_sector"]
        if sec["weight_pct"] > pcfg["concentration_sector_pct"]:
            out.append(_make(cfg, "concentration_sector", "portfolio", None, "info", 1, 0, "concentration_sector",
                             {"sector": sec["sector"], "weight": sec["weight_pct"]},
                             _how("concentration_sector", limit=pcfg["concentration_sector_pct"])))
        if pf["effective_holdings"] < pf["stock_count"] / 2:
            out.append(_make(cfg, "effective_holdings", "portfolio", None, "info", 1, 0, "effective_holdings",
                             {"count": pf["stock_count"], "effective": pf["effective_holdings"]}, HOW["effective_holdings"]))
    # 4b: an unusual day for the whole portfolio, its beta, and how much the holdings move together
    pm = pm or {}
    z = pm.get("z") or {}
    threshold = float(cfg["anomaly"]["z_threshold"][sensitivity])
    # With a single holding this would only repeat that stock's own unusual-move line, so it needs two or more.
    if (z.get("z") is not None and t["day_change_pct"] is not None and abs(z["z"]) >= threshold
            and pf["stock_count"] >= 2):
        mag = min(abs(z["z"]) / threshold, cfg["ranking"]["magnitude"]["unusual_move_cap"])
        out.append(_make(cfg, "unusual_portfolio_day", "portfolio", None, "attention", mag, 1.0,
                         "portfolio_unusual_up" if t["day_change_pct"] > 0 else "portfolio_unusual_down",
                         {"when": when, "change_pct": t["day_change_pct"], "z": z["z"], "ratio": abs(z["z"]),
                          "sigma": z["sigma"], "n": z["n"]},
                         _how("portfolio_unusual", n=z["n"], threshold=threshold, level=sensitivity.title())))
    b = pm.get("beta")
    if b is not None and (b > pcfg["beta_high"] or b < pcfg["beta_low"]):
        out.append(_make(cfg, "portfolio_beta", "portfolio", None, "info", 1, 0,
                         "portfolio_beta_more" if b > pcfg["beta_high"] else "portfolio_beta_less", {"beta": b},
                         _how("portfolio_beta", high=pcfg["beta_high"], low=pcfg["beta_low"])))
    tog = pm.get("together")
    if tog and tog["average"] > pcfg["correlation_high"]:
        how = _how("together", n=tog["n"], high=pcfg["correlation_high"])
        out.append(_make(cfg, "moves_together", "portfolio", None, "info", 1, 0, "moves_together",
                         {"average": tog["average"], "n": tog["n"]}, how))
        if tog["close"]:
            top = tog["close"][0]
            out.append(_make(cfg, "moves_together", "portfolio", f"{top['a']}-{top['b']}", "info", 1, 0,
                             "moves_together_pair", {"a": top["a"], "b": top["b"], "r": top["r"]}, how))
    # Honest note for whatever could not be checked. Use the holding with the least saved history.
    held = [hist[p["symbol"]] for p in pf["positions"] if p["symbol"] in hist]
    if held and not all(h["usable"] for h in held):
        out.append(_history_insight(cfg, "portfolio", None, min(held, key=lambda h: h["days"])))
    elif held and z.get("z") is None:
        out.append(_history_insight(cfg, "portfolio", None, {**held[0], "reason": "few", "days": z.get("n", 0)}))
    return out


# ------------------------------------------------------------------ per-stock rules
NOTICE_KEYS = {"results": "notice_results", "board_meeting": "notice_board_meeting", "dividend": "notice_dividend"}


def notice_label(kind: str, title: str) -> str:
    """results | board_meeting | dividend | other. A dividend notice can sit under any PSX tab."""
    if "dividend" in title.lower():
        return "dividend"
    return kind if kind in ("results", "board_meeting") else "other"


def _recent_notices(conn: sqlite3.Connection, symbol: str, today: date, days: int) -> list[dict]:
    rows = conn.execute(
        "SELECT date, title, url, kind FROM announcements WHERE symbol=? AND date>=? ORDER BY date DESC, id DESC",
        (symbol, date.fromordinal(today.toordinal() - days).isoformat()),
    ).fetchall()
    seen, out = set(), []
    for r in rows:  # newest first; one notice per label
        label = notice_label(r["kind"], r["title"])
        if label in NOTICE_KEYS and label not in seen and r["date"] <= today.isoformat():
            seen.add(label)
            out.append({"label": label, "date": r["date"], "title": r["title"], "url": r["url"]})
    return out


def limits_current(s: dict) -> bool:
    """Circuit limits are read from the company page, which may be days old, but the band is re-centred
    on every day's closing price. The limits are today's only if their midpoint matches today's LDCP."""
    lo, hi, ldcp = s["circuit_low"], s["circuit_high"], s["ldcp"]
    return bool(lo and hi and ldcp and abs((lo + hi) / 2 - ldcp) / ldcp < 0.002)


def volume_is_current(s: dict, session: date | None) -> bool:
    from .. import storage  # local import: storage is a sibling layer

    return (s["volume"] is not None and session is not None
            and storage.pkt_date(s["volume_fetched_at"]) >= session.isoformat())


def stock_insights(conn: sqlite3.Connection, cfg: dict, stocks: dict, symbol: str, *, market: dict, session: date | None,
                   today: date, weight: float, hist: dict, metrics: dict | None = None,
                   sensitivity: str = "normal") -> list[Insight]:
    """Every rule that applies to one stock. `weight` = its share of the portfolio (0..1), 0 if not held.
    `metrics` = history_metrics.stock_metrics (None when its saved history cannot be used)."""
    s = stocks.get(symbol)
    if s is None:
        return []
    hcfg = cfg["holding"]
    rank = cfg["ranking"]["magnitude"]
    when = _when(session, today)
    out: list[Insight] = []
    mk = lambda rule, sev, mag, key, facts, how: out.append(  # noqa: E731
        _make(cfg, rule, "holding", symbol, sev, mag, weight, key, {"symbol": symbol, **facts}, how))

    # 1. price limit (circuit breaker)
    if limits_current(s):
        if s["price"] >= s["circuit_high"] - 0.005:
            mk("price_limit_hit", "attention", rank["price_limit_hit"], "limit_upper",
               {"limit": s["circuit_high"], "when": when}, HOW["limit"])
        elif s["price"] <= s["circuit_low"] + 0.005:
            mk("price_limit_hit", "attention", rank["price_limit_hit"], "limit_lower",
               {"limit": s["circuit_low"], "when": when}, HOW["limit"])

    # 1b. (4b) unusual move: today's change against this stock's own typical daily move
    z = (metrics or {}).get("z") or {}
    threshold = float(cfg["anomaly"]["z_threshold"][sensitivity])
    unusual = False
    if z.get("z") is not None and s["change_pct"] is not None:
        ratio = abs(z["z"])
        facts = {"when": when, "change_pct": s["change_pct"], "abs_pct": abs(s["change_pct"]), "z": z["z"],
                 "ratio": ratio, "sigma": z["sigma"], "n": z["n"], "threshold": threshold}
        how = _how("unusual", n=z["n"], threshold=threshold, level=sensitivity.title())
        if ratio >= threshold:
            unusual = True
            mk("unusual_move", "attention", min(ratio / threshold, rank["unusual_move_cap"]),
               "unusual_up" if s["change_pct"] > 0 else "unusual_down", facts, how)
        elif abs(s["change_pct"]) >= 0.005:
            mk("move_in_range", "context", 0, "move_in_range", facts, how)

    # 2. near a 52-week extreme
    near = hcfg["near_52w_extreme_pct"]
    hi, lo = s["wk52_high"], s["wk52_low"]
    if hi and s["price"] >= hi * (1 - near / 100):
        new = s["price"] >= hi
        mk("near_52w_extreme", "info", rank["near_52w_extreme"], "week52_high_new" if new else "week52_high_near",
           {"high": hi, "price": s["price"], "gap": 100 * (hi - s["price"]) / hi}, _how("week52", pct=near))
    elif lo and s["price"] <= lo * (1 + near / 100):
        new = s["price"] <= lo
        mk("near_52w_extreme", "info", rank["near_52w_extreme"], "week52_low_new" if new else "week52_low_near",
           {"low": lo, "price": s["price"], "gap": 100 * (s["price"] - lo) / lo}, _how("week52", pct=near))

    # 3. volume spike: against our own saved 20-day average when we have it, else PSX's 30-day average.
    #    Paired with an unusual move it needs attention (PLAN 4b-B); on its own it is information.
    own = (metrics or {}).get("volume_avg")
    avg = own or s["avg_volume_30d"]
    if avg and volume_is_current(s, session):
        ratio = s["volume"] / avg
        if ratio >= hcfg["volume_spike_multiple"]:
            mag = min(ratio / hcfg["volume_spike_multiple"], rank["volume_spike_cap"])
            facts = {"volume": s["volume"], "average": avg, "ratio": ratio, "when": when}
            if own:
                mk("volume_spike", "attention" if unusual else "info", mag, "volume_spike_own",
                   {**facts, "days": metrics["volume_days"]},
                   _how("volume_own", days=metrics["volume_days"], multiple=hcfg["volume_spike_multiple"]))
            else:
                mk("volume_spike", "attention" if unusual else "info", mag, "volume_spike", facts,
                   _how("volume", multiple=hcfg["volume_spike_multiple"]))

    # 3b. (4b) a streak of rises or falls
    st = (metrics or {}).get("streak") or {}
    if st.get("days", 0) >= int(hcfg["streak_days"]):
        mk("streak", "info", rank["streak"], f"streak_{st['direction']}", {"days": st["days"], "since": st["since"]}, HOW["streak"])

    # 4. recent notices (stand-in for 'upcoming event': PSX gives publication dates only)
    for n in _recent_notices(conn, symbol, today, int(hcfg["recent_notice_days"])):
        mk("recent_notice", "info", rank["recent_notice"], NOTICE_KEYS[n["label"]],
           {"date": n["date"], "title": n["title"], "url": n["url"], "label": n["label"]}, HOW["notice"])

    # 5. valuation and dividend compared with the sector
    peers = analytics.peer_stats(stocks, symbol, int(cfg["sector"]["min_peers"]))
    vcfg = hcfg["valuation"]
    if s["eps"] is not None and s["eps"] < 0:
        mk("valuation_context", "context", 0, "valuation_loss", {"loss": abs(s["eps"])}, HOW["valuation_loss"])
    elif s["pe"] and s["pe"] > 0:
        if peers["pe_median"]:
            ratio = s["pe"] / peers["pe_median"]
            key = "valuation_high" if ratio >= vcfg["expensive_ratio"] else "valuation_low" if ratio <= vcfg["cheap_ratio"] else "valuation_inline"
            mk("valuation_context", "context", 0, key,
               {"pe": s["pe"], "median": peers["pe_median"], "peers": peers["pe_n"], "sector": peers["sector"], "ratio": ratio},
               _how("valuation", high=vcfg["expensive_ratio"], low=vcfg["cheap_ratio"]))
    else:
        mk("valuation_context", "context", 0, "valuation_none", {}, HOW["valuation_loss"])
    dcfg = hcfg["dividend"]
    if s["dividend_yield"] and s["dividend_yield"] > 0 and peers["yield_median"]:
        ratio = s["dividend_yield"] / peers["yield_median"]
        key = "dividend_high" if ratio >= dcfg["high_ratio"] else "dividend_low" if ratio <= dcfg["low_ratio"] else "dividend_inline"
        mk("dividend_context", "context", 0, key,
           {"yield": s["dividend_yield"], "median": peers["yield_median"], "peers": peers["yield_n"],
            "sector": peers["sector"], "ratio": ratio}, HOW["dividend"])

    # 6. why it moved: market part / sector part / stock-specific part
    att = _attribution(cfg, s, market, peers, metrics)
    if att and abs(att["stock_pct"]) >= 0.005:
        how = _attribution_how(att, metrics) + (
            _how("attribution_sector", peers=peers["avg_n"], sector=peers["sector"]) if att["sector_pct"] is not None
            else _how("attribution_nosector", min_peers=cfg["sector"]["min_peers"]))
        facts = {**att, "when": when, "sector": peers["sector"] or "its sector"}
        mk("move_attribution", "info", 0.5, "attribution_market" if att["sector_pct"] is None else "attribution_sector",
           facts, how)

    # 6b. (4b) beta: how strongly it has followed the market (stock page context)
    b = (metrics or {}).get("beta")
    if b is not None:
        pcfg = cfg["portfolio"]
        key = ("beta_against" if b < 0 else "beta_more" if b > pcfg["beta_high"] else "beta_less" if b < pcfg["beta_low"]
               else "beta_same")
        mk("beta", "context", 0, key, {"beta": b, "n": metrics["beta_n"]}, _how("beta", high=pcfg["beta_high"], low=pcfg["beta_low"]))

    # 7. checks that need history: say so honestly
    if symbol in hist and not hist[symbol]["usable"]:
        out.append(_history_insight(cfg, "holding", symbol, hist[symbol], {"symbol": symbol}))
    elif symbol in hist and z.get("z") is None:
        out.append(_history_insight(cfg, "holding", symbol, {**hist[symbol], "reason": "few", "days": z.get("n", 0)},
                                    {"symbol": symbol}))
    return out


def _attribution(cfg: dict, s: dict, market: dict, peers: dict, metrics: dict | None) -> dict | None:
    """Why it moved, with the stock's measured beta when there is one (else beta = 1, labelled assumed)."""
    b = (metrics or {}).get("beta")
    if b is not None:
        return analytics.attribution(s["change_pct"], market.get("change_pct"), peers["avg_change_pct"], beta=b, beta_assumed=False)
    return analytics.attribution(s["change_pct"], market.get("change_pct"), peers["avg_change_pct"],
                                 beta=float(cfg["attribution"]["beta_assumed"]))


def _attribution_how(att: dict, metrics: dict | None) -> str:
    if att["beta_assumed"]:
        return HOW["attribution_assumed"]
    return _how("attribution_measured", beta=att["beta"], n=metrics["beta_n"])


# ------------------------------------------------------------------ ranking (PLAN 4b-D)
def rank_attention(cfg: dict, per_stock: dict[str, list[Insight]], portfolio: list[Insight] | None = None) -> list[dict]:
    """The 'Needs attention' list: at most one line per stock (its best finding, with the other findings
    for that stock merged underneath it), plus portfolio-wide attention items, the top few by score."""
    rcfg = cfg["ranking"]
    items = [{**i.to_dict(), "also": []} for i in (portfolio or []) if i.severity == "attention"]
    for symbol, insights in per_stock.items():
        attention = [i for i in insights if i.severity == "attention"]
        if not attention:
            continue
        best = max(attention, key=lambda i: i.score)
        also = [{"id": i.id, "category": i.category, "text": i.text, "facts": i.facts, "how_we_know": i.how_we_know}
                for i in insights if i is not best and i.severity in ("attention", "info")]
        items.append({**best.to_dict(), "also": also})
    items.sort(key=lambda d: -d["score"])
    return items[: int(rcfg["max_attention_items"])]


CHECKS_RUN = ["price_limit_hit", "near_52w_extreme", "volume_spike", "recent_notice", "valuation_context",
              "dividend_context", "move_attribution"]
CHECKS_WAITING = ["unusual_move", "streak", "trend", "volatility", "beta", "correlation", "unusual_portfolio_day"]


def _history_checks(held: list[str], sm: dict[str, dict | None], mm: dict | None, pm: dict | None) -> dict[str, bool]:
    """Which history-based checks could run for this portfolio today (all holdings covered, not just some)."""
    every = lambda f: bool(held) and all(sm.get(s) and f(sm[s]) for s in held)  # noqa: E731
    return {
        "unusual_move": every(lambda m: m["z"]["z"] is not None),
        "streak": every(lambda m: m["z"]["z"] is not None),
        "beta": every(lambda m: m["beta"] is not None),
        "trend": bool(mm and mm["trend"]),
        "volatility": bool(mm and mm["volatility"]),
        "correlation": bool(pm and pm["together"]),
        "unusual_portfolio_day": bool(pm and pm["z"]["z"] is not None),
    }


def history_metrics_for(conn: sqlite3.Connection, cfg: dict, stocks: dict, symbols: list[str], hist: dict,
                        session: date | None) -> tuple[dict, dict | None]:
    """(per-stock metrics, index daily changes) for symbols whose saved history is usable."""
    if session is None:
        return {s: None for s in symbols}, None
    idx = hm.index_changes(conn, session) if hist.get("KSE100", {}).get("usable", True) else None
    out = {}
    for sym in symbols:
        ok = hist.get(sym, {}).get("usable") and sym in stocks
        out[sym] = hm.stock_metrics(conn, cfg, sym, session=session, quote=stocks[sym], index_changes=idx) if ok else None
    return out, idx


def impact_with_history(conn, pf: dict, cfg: dict, session_day: str | None, sensitivity: str) -> dict:
    """Home only. A short comparison can work before the longer anomaly checks are ready."""
    impact = analytics.daily_impact(pf, cfg["portfolio"]["impact_preview"])
    if not session_day:
        return impact
    session = date.fromisoformat(session_day)
    cal = hm.default_calendar()
    window = int(cfg["anomaly"]["window_days"])
    long = int(cfg["holding"]["pattern_long_days"])
    for stock in impact["stocks"]:
        rows = conn.execute(
            "SELECT date, close FROM price_history WHERE symbol=? AND date<? AND close>0 ORDER BY date DESC LIMIT ?",
            (stock["label"], session_day, max(2 * long, long + window) + 1)).fetchall()
        past = [(r[0], r[1]) for r in reversed(rows)]
        pattern = hm.recent_pattern(past, hm.daily_changes(past, cal), session, cfg, cal)
        stock["pattern"] = pattern_summary(pattern, cfg["anomaly"]["z_threshold"][sensitivity], window)
    return impact


def pattern_summary(pattern: dict | None, threshold: float, baseline: int) -> dict | None:
    if not pattern:
        return None
    facts = pattern.copy()
    scores = facts.pop("scores")
    count = sum(score >= threshold for score in scores) if scores is not None else None
    if count is None:
        line = "Counting unusual days needs a complete history with varying daily moves."
    else:
        line = f"{count} of {facts['long']} daily moves reached {threshold:g} times their usual size or more."
    return dict(**facts, unusual=count, baseline=baseline, threshold=threshold, explanation=line)


def build_report(conn: sqlite3.Connection, cfg: dict, *, today: date, session: date | None, sensitivity: str = "normal") -> dict:
    """Everything the endpoints need, computed from SQLite on request."""
    if sensitivity not in SENSITIVITY_LEVELS:
        raise ValueError(f"sensitivity must be one of {SENSITIVITY_LEVELS}")
    stocks = analytics.load_stocks(conn)
    market = analytics.market_state(stocks, cfg, analytics.index_close_on(conn, session))
    pf = analytics.portfolio_state(conn, market.get("change_pct"))
    held = [p["symbol"] for p in pf.get("positions", [])]
    hist = analytics.history_status(conn, ["KSE100", *held], today, cfg)

    sm, _ = history_metrics_for(conn, cfg, stocks, held, hist, session)
    mm = (hm.market_metrics(conn, cfg, session=session, today_pct=market.get("change_pct"))
          if session and hist["KSE100"]["usable"] and market.get("available") else None)
    pm = None
    if session and held and all(sm.get(s) for s in held):
        pm = hm.portfolio_metrics(conn, cfg, session=session, positions=pf["positions"],
                                  today_pct=pf["totals"]["day_change_pct"], betas={s: sm[s]["beta"] for s in held})
    market_list = market_insights(cfg, market, session, today, hist, mm)
    portfolio_list = portfolio_insights(cfg, pf, market, session, today, hist, pm, sensitivity)
    weights = {p["symbol"]: p["weight_pct"] / 100 for p in pf.get("positions", [])}
    per_stock = {
        sym: stock_insights(conn, cfg, stocks, sym, market=market, session=session, today=today,
                            weight=weights[sym], hist=hist, metrics=sm.get(sym), sensitivity=sensitivity)
        for sym in held
    }
    attention = rank_attention(cfg, per_stock, portfolio_list)
    running = _history_checks(held, sm, mm, pm)
    waiting = [c for c in CHECKS_WAITING if not running[c]]
    notices = sorted(
        ({"symbol": i.subject, "label": i.facts["label"], "date": i.facts["date"], "text": i.text,
          "title": i.facts["title"], "url": i.facts["url"]}
         for ins in per_stock.values() for i in ins if i.category == "recent_notice"),
        key=lambda n: n["date"], reverse=True)
    return {
        "today": today.isoformat(),
        "session_date": session.isoformat() if session else None,
        "sensitivity": {"level": sensitivity, "z_threshold": cfg["anomaly"]["z_threshold"][sensitivity],
                        "note": "Applies to the unusual-move checks for each stock and for the whole portfolio."},
        "market": {"state": market, "insights": [i.to_dict() for i in market_list]},
        "portfolio_history_stats": pm["z"] if pm else None,
        "portfolio": {"state": pf, "insights": [i.to_dict() for i in portfolio_list]},
        "holdings": {sym: [i.to_dict() for i in ins] for sym, ins in per_stock.items()},
        "needs_attention": {
            "items": attention,
            "message": None if attention else f"Nothing unusual {_when(session, today)}.",
            "coverage": {
                "checks_run": CHECKS_RUN + [c for c in CHECKS_WAITING if running[c]],
                "checks_waiting_for_history": waiting,
                "note": ("Every check is running, including those that compare today with past days." if not waiting else
                         "Some checks that compare today with past days are not running yet, because the saved price "
                         "history is too short or too old for them. A quiet list does not rule those out."),
            },
        },
        "upcoming": {
            "items": notices,
            "kind": "recent_notices",
            "note": ("PSX notices show the day they were published, not the date of the event, so this lists "
                     f"notices from the last {cfg['holding']['recent_notice_days']} days."),
        },
        "history": hist,
    }


# ------------------------------------------------------------------ one stock's page
GLOSSARY = {
    "pe": ("P/E ratio", "Price divided by the last 12 months of earnings per share. A higher number means investors pay more for each rupee of profit."),
    "eps": ("Earnings per share", "The company's profit for its latest full year divided by its number of shares."),
    "market_cap": ("Market value", "Share price times the number of shares: what the whole company is worth on the market."),
    "free_float_pct": ("Free float", "The share of the company's shares that the public can actually trade."),
    "wk52": ("52-week range", "The lowest and highest price over the past year."),
    "dividend_yield": ("Dividend yield", "The yearly dividend as a share of today's price."),
    "avg_volume_30d": ("Average daily volume", "How many shares trade on a typical day, over the past 30 days."),
    "year_change_pct": ("1-year change", "How much the price changed over the past year. It does not include dividends paid."),
}


def stock_view(conn: sqlite3.Connection, cfg: dict, symbol: str, *, today: date, session: date | None,
               sensitivity: str = "normal") -> dict | None:
    symbol = symbol.upper()
    stocks = analytics.load_stocks(conn)
    s = stocks.get(symbol)
    if s is None:
        return None
    market = analytics.market_state(stocks, cfg, analytics.index_close_on(conn, session))
    pf = analytics.portfolio_state(conn, market.get("change_pct"))
    position = next((p for p in pf.get("positions", []) if p["symbol"] == symbol), None)
    weight = position["weight_pct"] / 100 if position else 0.0
    hist = analytics.history_status(conn, ["KSE100", symbol], today, cfg)
    sm, _ = history_metrics_for(conn, cfg, stocks, [symbol], hist, session)
    metrics = sm.get(symbol)
    insights = stock_insights(conn, cfg, stocks, symbol, market=market, session=session, today=today, weight=weight,
                              hist=hist, metrics=metrics, sensitivity=sensitivity)
    peers = analytics.peer_stats(stocks, symbol, int(cfg["sector"]["min_peers"]))
    att = _attribution(cfg, s, market, peers, metrics)

    def item(key: str, value, unit: str | None, label_key: str | None = None) -> dict:
        label, explain = GLOSSARY[label_key or key]
        return {"key": key, "label": label, "value": value, "unit": unit, "explain": explain}

    fundamentals = [
        item("pe", s["pe"], "x"),
        item("eps", s["eps"], "Rs per share"),
        item("market_cap", s["market_cap"], "Rs"),
        item("free_float_pct", s["free_float_pct"], "%"),
        item("wk52_low", s["wk52_low"], "Rs", "wk52"),
        item("wk52_high", s["wk52_high"], "Rs", "wk52"),
        item("dividend_yield", s["dividend_yield"], "% a year"),
        item("avg_volume_30d", s["avg_volume_30d"], "shares a day"),
        item("year_change_pct", s["year_change_pct"], "%"),
    ]
    notes = conn.execute(
        "SELECT date, title, url, kind FROM announcements WHERE symbol=? ORDER BY date DESC, id DESC LIMIT 10", (symbol,)
    ).fetchall()
    return {
        "symbol": symbol,
        "name": s["name"],
        "sector": s["sector"],
        "shariah_compliant": bool(s["shariah_compliant"]),
        "in_kse100": bool(s["in_kse100"]),
        "quote": {k: s[k] for k in ("price", "change", "change_pct", "ldcp", "volume", "circuit_low", "circuit_high",
                                    "ex_dividend", "fetched_at", "source", "as_of")},
        "fundamentals": fundamentals,
        "attribution": None if att is None else {
            **att, "sector": peers["sector"], "peers_used": peers["avg_n"],
            "how_we_know": _attribution_how(att, metrics) + (
                _how("attribution_sector", peers=peers["avg_n"], sector=peers["sector"]) if att["sector_pct"] is not None
                else _how("attribution_nosector", min_peers=cfg["sector"]["min_peers"])),
        },
        "announcements": [{"date": n["date"], "title": n["title"], "url": n["url"],
                           "label": notice_label(n["kind"], n["title"])} for n in notes],
        "insights": [i.to_dict() for i in insights],
        "position": position,
        "history": hist[symbol],
        "sensitivity": {"level": sensitivity, "z_threshold": cfg["anomaly"]["z_threshold"][sensitivity]},
    }


def all_template_text() -> list[str]:
    """Every fixed piece of wording, for the banned-word test."""
    return [*TEMPLATES.values(), *HISTORY_REASONS.values(), *HOW.values(),
            *(t for t, _ in GLOSSARY.values()), *(e for _, e in GLOSSARY.values())]
