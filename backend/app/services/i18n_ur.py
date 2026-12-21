"""Urdu wording for the briefing and the Ask answers (PLAN phase D).

The numbers are the same numbers: every Urdu template has exactly the placeholders of its English twin
(tests/test_urdu.py checks this), and the same Python code computes the facts. Only words change.

Notes for the student, who reviews this wording (a native speaker should read it before the demo):
- Numbers, signs and % stay as digits, wrapped in Unicode "isolates" (LRI ... PDI) so a right-to-left line never
  flips "+1.80%" into "%1.80+".
- Company symbols, company names and sector names stay as PSX writes them (English).
- The "how we know" explanations and the app's buttons stay in English for now.
"""

from __future__ import annotations

import re
from datetime import date

LRI, PDI = "⁦", "⁩"  # left-to-right isolate: keeps a number's sign and % in place inside Urdu text
MINUS = "−"

MONTHS_UR = ["جنوری", "فروری", "مارچ", "اپریل", "مئی", "جون", "جولائی", "اگست", "ستمبر", "اکتوبر", "نومبر", "دسمبر"]


def iso(s: str) -> str:
    return f"{LRI}{s}{PDI}"


def _sign(v: float) -> str:
    return "+" if v > 0 else MINUS if v < 0 else ""


def _pct(v: float) -> str:
    return iso("0.00%" if abs(v) < 0.005 else f"{_sign(v)}{abs(v):.2f}%")


def _rs(v: float, signed: bool = True, decimals_from: float = 1000) -> str:
    digits = 0 if abs(v) >= decimals_from else 2
    body = f"{abs(v):,.{digits}f}"
    return f"{iso((_sign(v) if signed else '') + body)} روپے"


def _pts(v: float) -> str:
    return f"{iso(f'{_sign(v)}{abs(v):,.1f}')} پوائنٹس"


def _date(v: date | str) -> str:
    d = date.fromisoformat(v) if isinstance(v, str) else v
    return f"{iso(str(d.day))} {MONTHS_UR[d.month - 1]}"


def _drivers(items: list[dict]) -> str:
    parts = [f"{i['symbol']} ({_pts(i['points'])})" for i in items]
    return "، ".join(parts[:-1]) + (" اور " if len(parts) > 1 else "") + parts[-1] if parts else ""


def _age(minutes: float) -> str:
    m = max(int(minutes), 1)
    if m < 60:
        return f"{iso(str(m))} منٹ"
    if m < 48 * 60:
        h = round(m / 60)
        return f"{iso(str(h))} {'گھنٹہ' if h == 1 else 'گھنٹے'}"
    return f"{iso(str(round(m / 1440)))} دن"


FORMATS_UR = {
    "pct": _pct,
    "pcta": lambda v: iso(f"{abs(v):.2f}%"),
    "share": lambda v: iso(f"{v:.0f}%"),
    "yld": lambda v: iso(f"{v:.2f}%"),
    "pp": lambda v: f"{iso(f'{abs(v):.1f}')} فیصد پوائنٹس",
    "rs": _rs,
    "rsu": lambda v: _rs(v, signed=False),
    "pts": _pts,
    "n0": lambda v: iso(f"{v:,.0f}"),
    "n1": lambda v: iso(f"{v:.1f}"),
    "n2": lambda v: iso(f"{MINUS if v < 0 else ''}{abs(v):.2f}"),
    "x": lambda v: f"{iso(f'{v:.1f}')} گنا",
    "pe": lambda v: iso(f"{v:.1f}"),
    "date": _date,
    "drivers": _drivers,
    "age": _age,
    "time": lambda v: iso(str(v)),
}

_EN_MONTHS = {m: i for i, m in enumerate(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])}

PAGES_UR = {
    "the Home page": "ہوم صفحہ", "the Portfolio page": "پورٹ فولیو کا صفحہ", "the Holdings page": "ہولڈنگز کا صفحہ",
    "the Settings page": "سیٹنگز کا صفحہ", "the Market page": "مارکیٹ کا صفحہ",
}


def when_ur(when: str) -> str:
    """"today" -> "آج"; "on 4 Dec" -> "4 دسمبر کو"."""
    if when == "today":
        return "آج"
    m = re.fullmatch(r"on (\d{1,2}) (\w{3})", when)
    if m and m.group(2) in _EN_MONTHS:
        return f"{iso(m.group(1))} {MONTHS_UR[_EN_MONTHS[m.group(2)]]} کو"
    return when


def localize_facts(facts: dict) -> dict:
    out = dict(facts)
    if isinstance(out.get("when"), str):
        out["when"] = when_ur(out["when"])
    if isinstance(out.get("page"), str):
        out["page"] = PAGES_UR.get(out["page"], out["page"])
    return out


SECTIONS_UR = {"market": "مارکیٹ", "portfolio": "آپ کا پورٹ فولیو", "attention": "توجہ طلب"}

HISTORY_REASONS_UR = {
    "none": "ابھی کوئی قیمت محفوظ نہیں ہوئی، اور تقریباً {needed:n0} کاروباری دن درکار ہیں۔",
    "few": "اب تک صرف {days:n0} دنوں کی حالیہ قیمتیں محفوظ ہیں، اور تقریباً {needed:n0} درکار ہیں۔",
    "stale": "آخری محفوظ قیمت {last_date:date} کی ہے، جو موازنے کے لیے بہت پرانی ہے۔",
}

TEMPLATES_UR: dict[str, str] = {
    # market
    "market_up": "کے ایس ای-100 {when} بڑھا، {change_pct:pcta} اضافہ ({points:pts})۔",
    "market_down": "کے ایس ای-100 {when} گرا، {change_pct:pcta} کمی ({points:pts})۔",
    "market_flat": "کے ایس ای-100 میں {when} معمولی تبدیلی ہوئی: {change_pct:pct} ({points:pts})۔",
    "market_up_points": "کے ایس ای-100 {when} {points:pts} بڑھا۔",
    "market_down_points": "کے ایس ای-100 {when} {points:pts} گرا۔",
    "market_flat_points": "کے ایس ای-100 میں {when} معمولی تبدیلی ہوئی ({points:pts})۔",
    "market_up_modest": "کے ایس ای-100 {when} تھوڑا بڑھا، {change_pct:pcta} اضافہ ({points:pts})۔",
    "market_up_strong": "کے ایس ای-100 {when} نمایاں طور پر بڑھا، {change_pct:pcta} اضافہ ({points:pts})۔",
    "market_up_sharp": "کے ایس ای-100 {when} تیزی سے بڑھا، {change_pct:pcta} اضافہ ({points:pts}): اس کے لیے یہ غیر معمولی طور پر بڑی حرکت ہے۔",
    "market_down_modest": "کے ایس ای-100 {when} تھوڑا گرا، {change_pct:pcta} کمی ({points:pts})۔",
    "market_down_strong": "کے ایس ای-100 {when} نمایاں طور پر گرا، {change_pct:pcta} کمی ({points:pts})۔",
    "market_down_sharp": "کے ایس ای-100 {when} تیزی سے گرا، {change_pct:pcta} کمی ({points:pts}): اس کے لیے یہ غیر معمولی طور پر بڑی حرکت ہے۔",
    "market_trend_rising": "کے ایس ای-100 پچھلے چند ہفتوں سے بڑھ رہا ہے: یہ اپنی {short_days:n0} دن اور {long_days:n0} دن کی اوسط سے اوپر ہے، اور پچھلے ایک مہینے میں {month_pct:pct} بدلا۔",
    "market_trend_falling": "کے ایس ای-100 پچھلے چند ہفتوں سے گر رہا ہے: یہ اپنی {short_days:n0} دن اور {long_days:n0} دن کی اوسط سے نیچے ہے، اور پچھلے ایک مہینے میں {month_pct:pct} بدلا۔",
    "market_trend_sideways": "کے ایس ای-100 پچھلے چند ہفتوں سے کسی واضح اضافے یا کمی کے بغیر ایک ہی دائرے میں رہا: پچھلے ایک مہینے میں یہ {month_pct:pct} بدلا۔",
    "market_volatility_jumpy": "مارکیٹ حال ہی میں معمول سے زیادہ اتار چڑھاؤ میں رہی: پچھلے {recent_days:n0} کاروباری دنوں میں کے ایس ای-100 کی عام روزانہ حرکت پچھلے سال کی معمول کی حرکت کا {ratio:x} ہے۔",
    "market_volatility_calm": "مارکیٹ حال ہی میں غیر معمولی طور پر پرسکون رہی: پچھلے {recent_days:n0} کاروباری دنوں میں کے ایس ای-100 کی عام روزانہ حرکت پچھلے سال کی معمول کی حرکت کا {ratio:x} ہے۔",
    "market_peak": "کے ایس ای-100 اپنی باون ہفتوں کی بلند ترین سطح {high:n0} پوائنٹس سے {below_pct:pcta} نیچے ہے، جو {high_date:date} کو بنی تھی۔",
    "breadth_broad_gains": "اضافہ وسیع تھا: کے ایس ای-100 کے {count:n0} میں سے {advancers:n0} شیئر بڑھے۔",
    "breadth_broad_losses": "کمی وسیع تھی: کے ایس ای-100 کے {count:n0} میں سے {decliners:n0} شیئر گرے۔",
    "breadth_narrow_up": "انڈیکس بڑھا، لیکن {count:n0} میں سے صرف {advancers:n0} شیئر بڑھے: اضافہ چند بڑے شیئرز کی وجہ سے ہوا۔",
    "breadth_narrow_down": "انڈیکس گرا حالانکہ {count:n0} میں سے {advancers:n0} شیئر بڑھے: چند بڑے شیئرز نے اسے نیچے کھینچا۔",
    "breadth_mixed": "کے ایس ای-100 کے {count:n0} میں سے {advancers:n0} شیئر بڑھے اور {decliners:n0} گرے۔",
    "drivers_up": "اضافے میں سب سے زیادہ حصہ ان کا تھا: {drivers:drivers}۔",
    "drivers_down": "کمی میں سب سے زیادہ حصہ ان کا تھا: {drivers:drivers}۔",
    "drivers_flat": "انڈیکس کو سب سے زیادہ ہلانے والے شیئر یہ تھے: {drivers:drivers}۔",
    "market_all_breadth": "قیمت والے تمام لسٹڈ شیئرز میں سے، {count:n0} میں سے {up:n0} بڑھے اور {down:n0} گرے۔",
    "sector_best": "سب سے زیادہ بڑھنے والا شعبہ {sector} تھا، کمپنیوں کے حجم کے لحاظ سے اوسطاً {change_pct:pcta} اضافہ۔",
    "sector_worst": "سب سے زیادہ گرنے والا شعبہ {sector} تھا، کمپنیوں کے حجم کے لحاظ سے اوسطاً {change_pct:pcta} کمی۔",
    "breadth_history": "پچھلے {days:n0} محفوظ کاروباری دنوں میں، {broad_up:n0} دن ایسے تھے جب حرکت کرنے والے ہر تین میں سے کم از کم دو شیئر بڑھے، اور {broad_down:n0} دن ایسے جب کم از کم دو گرے۔",
    "calendar_updown": "{count:n0} محفوظ کاروباری دنوں میں سے، آپ کی ہولڈنگز {up:n0} دن بڑھیں اور {down:n0} دن گریں۔",
    "calendar_best": "سب سے اچھا دن {date:date} تھا: {change_pct:pct} ({change:rs})۔",
    "calendar_worst": "سب سے برا دن {date:date} تھا: {change_pct:pct} ({change:rs})۔",
    "calendar_streak": "مسلسل بڑھنے کا سب سے لمبا سلسلہ {run:n0} کاروباری دن کا تھا، جو {end:date} کو ختم ہوا۔",
    # portfolio
    "portfolio_day_up": "آپ کا پورٹ فولیو {when} {day_abs:rsu} ({day_change_pct:pct}) بڑھا ہے۔",
    "portfolio_day_down": "آپ کا پورٹ فولیو {when} {day_abs:rsu} ({day_change_pct:pct}) گرا ہے۔",
    "portfolio_day_flat": "آپ کے پورٹ فولیو میں {when} معمولی تبدیلی ہوئی: {day_change:rs} ({day_change_pct:pct})۔",
    "portfolio_vs_market_better": "آپ کے پورٹ فولیو نے {when} کے ایس ای-100 سے {gap:pp} بہتر کارکردگی دکھائی۔",
    "portfolio_vs_market_worse": "آپ کے پورٹ فولیو نے {when} کے ایس ای-100 سے {gap:pp} کم کارکردگی دکھائی۔",
    "portfolio_gain_up": "آپ کی ادا کردہ رقم کے مقابلے میں، آپ کی ہولڈنگز {pl_abs:rsu} ({pl_pct:pct}) اوپر ہیں۔",
    "portfolio_gain_down": "آپ کی ادا کردہ رقم کے مقابلے میں، آپ کی ہولڈنگز {pl_abs:rsu} ({pl_pct:pct}) نیچے ہیں۔",
    "portfolio_sample_note": "اس پورٹ فولیو کا کچھ حصہ نمونہ ہے، اس لیے اس کے اعداد صرف مثال کے لیے ہیں۔",
    "concentration_stock": "{symbol} آپ کے پورٹ فولیو کی مالیت کا {weight:share} ہے۔",
    "concentration_sector": "{sector} کی کمپنیاں آپ کے پورٹ فولیو کی مالیت کا {weight:share} ہیں۔",
    "effective_holdings": "آپ کے {count:n0} شیئرز کا وزن تقریباً {effective:n1} برابر حجم کی ہولڈنگز جیسا ہے۔",
    "portfolio_unusual_up": "{when} آپ کے پورٹ فولیو کا اضافہ ({change_pct:pct}) اس کی عام روزانہ حرکت {sigma:pcta} کا تقریباً {ratio:x} ہے، جو اس کے لیے غیر معمولی ہے۔",
    "portfolio_unusual_down": "{when} آپ کے پورٹ فولیو کی کمی ({change_pct:pct}) اس کی عام روزانہ حرکت {sigma:pcta} کا تقریباً {ratio:x} ہے، جو اس کے لیے غیر معمولی ہے۔",
    "portfolio_beta_more": "آپ کا پورٹ فولیو عموماً کے ایس ای-100 سے زیادہ اوپر نیچے ہوتا رہا ہے: اس کا بیٹا، یعنی آپ کے شیئرز کے بیٹا کی رقم کے لحاظ سے اوسط، {beta:n2} ہے۔",
    "portfolio_beta_less": "آپ کا پورٹ فولیو عموماً کے ایس ای-100 سے کم اوپر نیچے ہوتا رہا ہے: اس کا بیٹا، یعنی آپ کے شیئرز کے بیٹا کی رقم کے لحاظ سے اوسط، {beta:n2} ہے۔",
    "moves_together": "آپ کے شیئرز عموماً ایک ساتھ بڑھتے اور گرتے رہے ہیں: پچھلے {n:n0} مشترکہ کاروباری دنوں میں ان کا اوسط باہمی تعلق (کوریلیشن) {average:n2} ہے۔",
    "moves_together_pair": "{a} اور {b} سب سے زیادہ ایک ساتھ چلے، کوریلیشن {r:n2} کے ساتھ۔",
    "limit_upper": "{symbol} {when} اپنی روزانہ کی بالائی قیمت کی حد {limit:rsu} تک پہنچ گیا۔ پی ایس ایکس ایک دن میں کسی شیئر کو اس سطح سے اوپر ٹریڈ نہیں ہونے دیتا۔",
    "limit_lower": "{symbol} {when} اپنی روزانہ کی نچلی قیمت کی حد {limit:rsu} تک پہنچ گیا۔ پی ایس ایکس ایک دن میں کسی شیئر کو اس سطح سے نیچے ٹریڈ نہیں ہونے دیتا۔",
    "week52_high_new": "{symbol} اپنی باون ہفتوں کی بلند ترین قیمت {high:rsu} پر یا اس سے اوپر ٹریڈ ہو رہا ہے۔",
    "week52_high_near": "{symbol} اپنی باون ہفتوں کی بلند ترین قیمت {high:rsu} سے {gap:pcta} نیچے ہے۔",
    "week52_low_new": "{symbol} اپنی باون ہفتوں کی کم ترین قیمت {low:rsu} پر یا اس سے نیچے ٹریڈ ہو رہا ہے۔",
    "week52_low_near": "{symbol} اپنی باون ہفتوں کی کم ترین قیمت {low:rsu} سے {gap:pcta} اوپر ہے۔",
    "volume_spike": "{symbol} کے {when} {volume:n0} شیئرز کا کاروبار ہوا، جو پی ایس ایکس کی تیس دن کی اوسط {average:n0} شیئرز روزانہ کا {ratio:x} ہے۔",
    "volume_spike_own": "{symbol} کے {when} {volume:n0} شیئرز کا کاروبار ہوا، جو پچھلے {days:n0} کاروباری دنوں کی اوسط {average:n0} شیئرز روزانہ کا {ratio:x} ہے۔",
    "unusual_up": "{symbol} {when} {abs_pct:pcta} بڑھا، جو اس کی عام روزانہ حرکت {sigma:pcta} کا تقریباً {ratio:x} ہے۔ یہ اس شیئر کے لیے غیر معمولی ہے۔",
    "unusual_down": "{symbol} {when} {abs_pct:pcta} گرا، جو اس کی عام روزانہ حرکت {sigma:pcta} کا تقریباً {ratio:x} ہے۔ یہ اس شیئر کے لیے غیر معمولی ہے۔",
    "move_in_range": "{when} {symbol} کی حرکت ({change_pct:pct}) معمول کے دائرے میں ہے: اس کی عام روزانہ حرکت {sigma:pcta} کا تقریباً {ratio:x}۔",
    "streak_up": "{symbol} {since:date} سے مسلسل {days:n0} کاروباری دن اونچی قیمت پر بند ہوا ہے۔",
    "streak_down": "{symbol} {since:date} سے مسلسل {days:n0} کاروباری دن نیچی قیمت پر بند ہوا ہے۔",
    "beta_more": "پچھلے {n:n0} کاروباری دنوں میں {symbol} عموماً کے ایس ای-100 سے زیادہ اوپر نیچے ہوا: اس کا بیٹا {beta:n2} ہے، یعنی جب انڈیکس ہلا تو {symbol} اوسطاً تقریباً {beta:n2} گنا ہلا۔",
    "beta_less": "پچھلے {n:n0} کاروباری دنوں میں {symbol} عموماً کے ایس ای-100 سے کم اوپر نیچے ہوا: اس کا بیٹا {beta:n2} ہے، یعنی جب انڈیکس ہلا تو {symbol} اوسطاً تقریباً {beta:n2} گنا ہلا۔",
    "beta_same": "پچھلے {n:n0} کاروباری دنوں میں {symbol} عموماً کے ایس ای-100 جتنا ہی ہلا: اس کا بیٹا {beta:n2} ہے۔",
    "beta_against": "پچھلے {n:n0} کاروباری دنوں میں {symbol} عموماً کے ایس ای-100 کے الٹ چلا: اس کا بیٹا {beta:n2} ہے۔",
    "notice_results": "{symbol} نے {date:date} کو مالیاتی نتائج کا اعلان شائع کیا۔",
    "notice_board_meeting": "{symbol} نے {date:date} کو بورڈ میٹنگ کا نوٹس شائع کیا۔",
    "notice_dividend": "{symbol} نے {date:date} کو منافع (ڈیویڈنڈ) کا نوٹس شائع کیا۔",
    "valuation_high": "{symbol} ملتی جلتی کمپنیوں کے مقابلے میں نسبتاً زیادہ قیمت پر ہے: اس کا پی/ای {pe:pe} ہے، جبکہ {sector} شعبے کی {peers:n0} دوسری کمپنیوں کا درمیانی پی/ای {median:pe} ہے۔",
    "valuation_low": "{symbol} ملتی جلتی کمپنیوں کے مقابلے میں نسبتاً کم قیمت پر ہے: اس کا پی/ای {pe:pe} ہے، جبکہ {sector} شعبے کی {peers:n0} دوسری کمپنیوں کا درمیانی پی/ای {median:pe} ہے۔",
    "valuation_inline": "{symbol} کا پی/ای {pe:pe} ہے، جبکہ {sector} شعبے کی {peers:n0} دوسری کمپنیوں کا درمیانی پی/ای {median:pe} ہے: نہ اتنا زیادہ نہ اتنا کم کہ نمایاں ہو۔",
    "valuation_loss": "{symbol} کو اپنے پچھلے پورے سال میں فی شیئر {loss:rsu} کا نقصان ہوا، اس لیے پی/ای کا موازنہ لاگو نہیں ہوتا۔",
    "valuation_none": "پی ایس ایکس اس وقت {symbol} کا کوئی پی/ای نہیں دکھا رہا (ایسا تب ہو سکتا ہے جب آمدنی منفی ہو)، اس لیے کوئی موازنہ نہیں کیا گیا۔",
    "dividend_high": "{symbol} کی سالانہ ڈیویڈنڈ ییلڈ {yield:yld} ہے، جو {sector} شعبے کی ڈیویڈنڈ دینے والی {peers:n0} دوسری کمپنیوں کی درمیانی ییلڈ {median:yld} سے زیادہ ہے۔",
    "dividend_low": "{symbol} کی سالانہ ڈیویڈنڈ ییلڈ {yield:yld} ہے، جو {sector} شعبے کی ڈیویڈنڈ دینے والی {peers:n0} دوسری کمپنیوں کی درمیانی ییلڈ {median:yld} سے کم ہے۔",
    "dividend_inline": "{symbol} کی سالانہ ڈیویڈنڈ ییلڈ {yield:yld} ہے، اور {sector} شعبے کی ڈیویڈنڈ دینے والی {peers:n0} دوسری کمپنیوں کی درمیانی ییلڈ {median:yld} سے اتنی مختلف نہیں کہ نمایاں ہو۔",
    "attribution_sector": "{symbol} {when} {stock_pct:pct} ہلا۔ اس میں سے تقریباً {market_pct:pct} مارکیٹ کی حرکت کے مطابق ہے، {sector_pct:pct} اس کے شعبے ({sector}) کی وجہ سے، اور {specific_pct:pct} خاص اسی کمپنی کا ہے۔",
    "attribution_market": "{symbol} {when} {stock_pct:pct} ہلا۔ اس میں سے تقریباً {market_pct:pct} مارکیٹ کی حرکت کے مطابق ہے اور {specific_pct:pct} خاص اسی کمپنی کا ہے۔ اس کے شعبے ({sector}) میں شعبے کا اثر جانچنے کے لیے بہت کم دوسری کمپنیاں ہیں۔",
    "briefing_open": "مارکیٹ کھلی ہے۔ قیمتیں آخری بار {age:age} پہلے، پاکستانی وقت کے مطابق {time:time} پر اپ ڈیٹ ہوئیں۔",
    "briefing_closed": "مارکیٹ بند ہے۔ قیمتیں آخری بار {saved:date} کو پاکستانی وقت کے مطابق {time:time} پر دیکھی گئیں۔",
    "briefing_stale_open": "مارکیٹ کھلی ہونے کے باوجود یہ قیمتیں توقع سے پرانی ہیں، اس لیے ممکن ہے اب تک بدل چکی ہوں۔",
    "briefing_stale_days": "یہ قیمتیں {day:date} کے کاروباری دن کی ہیں۔ ایپ نے اس کے بعد قیمتیں نہیں پڑھیں، اس لیے یہ پرانی ہیں۔",
    "briefing_stale_close": "یہ قیمتیں پچھلی بندش سے پہلے محفوظ ہوئیں، اس لیے آخری بند قیمتوں سے مختلف ہو سکتی ہیں۔",
    "briefing_no_prices": "ابھی کوئی قیمت محفوظ نہیں ہوئی، اس لیے بتانے کو بہت کم ہے۔",
    "briefing_market_none": "اس کاروباری دن کے لیے کے ایس ای-100 کی حرکت محفوظ نہیں، اس لیے مارکیٹ کا خلاصہ نہیں ہے۔",
    "briefing_no_holdings": "آپ نے ابھی کوئی ہولڈنگ شامل نہیں کی، اس لیے بتانے کو کوئی پورٹ فولیو نہیں۔ آپ ہولڈنگز کے صفحے پر کچھ شامل کر سکتے ہیں۔",
    "briefing_holdings_unpriced": "آپ کی کسی ہولڈنگ کی ابھی کوئی محفوظ قیمت نہیں، اس لیے پورٹ فولیو کے اعداد نہیں ہیں۔",
    "briefing_missing_prices": "آپ کے {total:n0} میں سے {count:n0} ہولڈنگ اندراجات کی ابھی کوئی محفوظ قیمت نہیں، اور وہ ان اعداد میں شامل نہیں۔",
    "holding_top_gainer": "{when} آپ کے شیئرز میں سب سے زیادہ {symbol} بڑھا: {change_pct:pct}۔",
    "holding_top_loser": "{when} آپ کے شیئرز میں سب سے زیادہ {symbol} گرا: {change_pct:pct}۔",
    "attention_none": "چلنے والی جانچوں کو {when} آپ کی ہولڈنگز میں کچھ غیر معمولی نہیں ملا۔",
    "attention_more_one": "ایک اور چیز ہوم اسکرین پر درج ہے۔",
    "attention_more_many": "{count:n0} مزید چیزیں ہوم اسکرین پر درج ہیں۔",
    "checks_off_note": "آج کا پچھلے دنوں سے موازنہ کرنے والی کچھ جانچیں بند ہیں، اس لیے یہاں خاموش دن کا مطلب یہ نہیں کہ وہ باتیں نہیں ہوئیں۔",
    "closing_line": "اس بریفنگ میں بس اتنا ہی۔ تفصیل جب چاہیں پورٹ فولیو کے صفحے پر موجود ہے۔",
    "closing_short": "اس بریفنگ میں بس اتنا ہی۔",
    "disclaimer": "صرف معلومات، سرمایہ کاری کا مشورہ نہیں۔",
    "history_market": "آج انڈیکس کی حرکت کتنی بڑی ہے، اس کا حالیہ رجحان اور مارکیٹ کا اتار چڑھاؤ، سب آج کا پچھلے دنوں سے موازنہ کرتے ہیں، اس لیے یہ ابھی بند ہیں۔ {reason}",
    "history_portfolio": "غیر معمولی دن کی جانچ، آپ کی ہولڈنگز کا ایک ساتھ چلنا اور آپ کے پورٹ فولیو کا مارکیٹ کے پیچھے چلنا، سب آج کا پچھلے دنوں سے موازنہ کرتے ہیں، اس لیے یہ ابھی بند ہیں۔ {reason}",
    "history_holding": "{symbol} کی غیر معمولی حرکت کی جانچ، جیسے اس کا اپنے حالیہ اتار چڑھاؤ سے موازنہ، ابھی بند ہے۔ {reason}",
}

ASK_TEMPLATES_UR: dict[str, str] = {
    "ask_help_1": "میں محفوظ کیے گئے پی ایس ایکس ڈیٹا سے حقائق کی بنیاد پر جواب دیتا ہوں۔ آپ کسی شیئر کے بارے میں اس کے سمبل یا کمپنی کے نام سے، اپنے پورٹ فولیو، آج کی مارکیٹ، کسی غیر معمولی بات، حالیہ نوٹسز، اپنے شعبوں، کے ایس ای-100 سے موازنے، یا پی/ای اور بیٹا جیسی اصطلاحات کے بارے میں پوچھ سکتے ہیں۔",
    "ask_help_2": "صفحہ بدلنے کے لیے کہیں: پورٹ فولیو کھولو، ہولڈنگز کھولو، سیٹنگز کھولو، یا ہوم۔",
    "ask_which": "مجھے یقین نہیں آپ کس شیئر کی بات کر رہے ہیں۔ پہلے کسی شیئر کا صفحہ کھولیں، یا اس کا سمبل یا کمپنی کا نام بتائیں۔",
    "ask_unknown": "مجھے یقین نہیں آپ کیا پوچھ رہے ہیں، اور اندازہ لگانے کے بجائے میں یہی بتانا بہتر سمجھتا ہوں۔",
    "ask_not_found": "مجھے اس سے ملتی پی ایس ایکس کی کوئی کمپنی نہیں ملی۔ سمبل آزمائیں، جیسے OGDC، یا کمپنی کا مزید نام۔",
    "ask_ambiguous": "اس سے ایک سے زیادہ کمپنیاں ملتی ہیں، اس لیے میں آپ کے لیے خود ایک نہیں چنوں گا۔ آپ کی مراد کون سی تھی؟",
    "ask_suggest": "مجھے بالکل یہی نہیں ملا۔ کیا آپ کی مراد ان میں سے کوئی تھی؟",
    "ask_advice_1": "میں آپ کو یہ نہیں بتا سکتا کہ کسی شیئر کے ساتھ کیا کریں، اور نہ یہ پیش گوئی کر سکتا ہوں کہ قیمت کہاں جائے گی۔ میں صرف محفوظ پی ایس ایکس ڈیٹا سے حقائق بتاتا ہوں۔",
    "ask_advice_offer": "{symbol} کے بارے میں، میں بتا سکتا ہوں کہ یہ آج کیسے ہلا، اس حرکت کے پیچھے کیا تھا، اس کا پی/ای ملتی جلتی کمپنیوں کے مقابلے میں کیسا ہے، اور اس کے حالیہ نوٹسز۔",
    "ask_advice_offer_generic": "میں بتا سکتا ہوں کہ کوئی شیئر آج کیسے ہلا، ملتی جلتی کمپنیوں کے مقابلے میں کیسا ہے، اور اس نے کون سے نوٹس شائع کیے۔ کسی شیئر کا نام لیں اور میں وہیں سے شروع کروں گا۔",
    "ask_stock_quote": "{name} ({symbol}) کی آخری ٹریڈ {price:rsu} پر ہوئی، {when} {change_pct:pct}۔",
    "ask_stock_quote_nochange": "{name} ({symbol}) کی آخری ٹریڈ {price:rsu} پر ہوئی۔",
    "ask_stock_held": "آپ کے پاس {symbol} کے {shares:n0} شیئرز ہیں، جن کی مالیت {value:rsu} ہے: آپ کے پورٹ فولیو کی مالیت کا {weight:share}۔",
    "ask_stock_not_held": "{symbol} آپ کی ہولڈنگز میں شامل نہیں۔",
    "ask_no_quote": "{symbol} کی ابھی کوئی قیمت محفوظ نہیں، اس لیے اس کے بارے میں بتانے کو کچھ نہیں۔",
    "ask_notices_none": "پچھلے {days:n0} دنوں میں آپ کی کسی ہولڈنگ نے نتائج، بورڈ میٹنگ یا ڈیویڈنڈ کا کوئی نوٹس شائع نہیں کیا۔",
    "ask_sectors_one": "آپ کی تمام ہولڈنگز {sector} شعبے میں ہیں۔",
    "ask_sectors_count": "آپ کی ہولڈنگز {count:n0} شعبوں میں پھیلی ہوئی ہیں۔",
    "ask_sector_line": "{sector}: آپ کے پورٹ فولیو کی مالیت کا {weight:share}۔",
    "ask_vs_both": "آپ کا پورٹ فولیو {when} {pf:pct} بدلا، جبکہ کے ایس ای-100 {index:pct} بدلا۔",
    "ask_vs_gap": "دونوں کا فرق {gap:pp} ہے۔",
    "ask_vs_noindex": "اس کاروباری دن کے لیے کے ایس ای-100 کی حرکت محفوظ نہیں، اس لیے آپ کے پورٹ فولیو کا موازنہ کرنے کو کچھ نہیں۔",
    "ask_vs_noportfolio": "آپ کے پورٹ فولیو میں ابھی قیمت والی کوئی ہولڈنگ نہیں، اس لیے کے ایس ای-100 سے موازنہ کرنے کو کچھ نہیں۔",
    "ask_navigate": "{page} کھول رہا ہوں۔",
    "ask_news_intro": "آپ کی ہولڈنگز کا ذکر کرنے والی خبریں نیچے ان کے ذریعے اور تاریخ کے ساتھ درج ہیں۔",
    "ask_pair_intro": "یہ ہر ایک کے تازہ ترین حقائق ہیں، ایک کے بعد ایک۔ ہر شیئر کے صفحے پر کے ایس ای-100 کے مقابلے میں اس کا چارٹ ہے۔",
    "ask_define_more": "ایپ ہر عدد کے ساتھ ایسی اصطلاحات کی وضاحت کرتی ہے۔ کسی شیئر کے بارے میں پوچھیں تو اس کے اپنے اعداد دیکھیں۔",
}

# Urdu words that would turn a fact into advice (the English list is in config/insights.yaml). None may appear.
BANNED_UR = ["خریدیں", "خریدو", "خرید لیں", "بیچیں", "بیچو", "بیچ دیں", "رکھے رکھیں", "ہولڈ کریں", "مشورہ دیتے", "یقینی منافع",
             "سستا سودا", "سستا", "مہنگا", "ضرور", "چاہیے"]


def speechify_ur(text: str) -> str:
    """Screen text -> what an Urdu voice should say. Only wording changes, never a number."""
    t = text.replace(LRI, "").replace(PDI, "")
    t = re.sub(r"([+−])(?=\d)", lambda m: "پلس " if m.group(1) == "+" else "مائنس ", t)
    t = re.sub(r"(\d[\d,]*(?:\.\d+)?)%", r"\1 فیصد", t)
    t = t.replace("کے ایس ای-100", "کے ایس ای 100").replace("پی/ای", "پی ای")
    t = re.sub(r"\s*\(([^)]*)\)", r"، \1", t)
    return t
