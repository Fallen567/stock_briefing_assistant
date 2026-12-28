# PSX Portfolio Briefing Assistant — Build Plan

> Status: phases 1 to 9 built (see section 8). Read `CLAUDE.md` for the hard rules.
> Original brief: see the "Project Brief" the student wrote (US-first). **This plan supersedes it: the app is PSX-first (Pakistan Stock Exchange).**

## 0. Decisions (locked)

| Question | Decision | Why |
|---|---|---|
| Market | **PSX first**, US (Finnhub) optional later behind the same interface | Student's goal; local relevance; KSE-100 as benchmark |
| Platform | **Responsive web app, installable as a PWA** | Web Speech, Web Audio, WebGL, D3 all native in browser; one codebase works on laptop + phone; easiest to demo and to run usability tests. No desktop (Electron) or native mobile app. |
| Backend | Python 3.12+ / FastAPI / SQLite / pandas | PSX data has to be fetched server-side anyway (no CORS, needs caching + politeness) |
| Frontend | React + TypeScript + Vite, D3 for custom charts, Recharts for simple ones | |
| Portfolio input | **Manual entry + CSV import** (no broker API exists in Pakistan for this) | See §3 |
| Briefing text | Template-based, numbers computed in code. Optional LLM rephrasing later, never generates numbers | |
| Graphics (OpenGL) | WebGL via Three.js, stretch until the HCI instructor confirms it's required | |

## 1. PSX data sources (tested 2026-11-21)

PSX has **no official public developer API**. Its market data is licensed (contact: marketdatarequest@psx.com.pk). Everything free is a scrape of the public Data Portal `dps.psx.com.pk`.

| Source | What it gives | Tested status | Role |
|---|---|---|---|
| `dps.psx.com.pk/company/{SYMBOL}` (HTML) | Price, change, % change, volume, 52-wk range, P/E (TTM), EPS, market cap, free float, sector, profile, payouts (dividends), announcements, financials | ✅ 200, data parseable (OGDC Rs 312.55 at test time) | **Primary: quotes + fundamentals + announcements** |
| `dps.psx.com.pk/indices/KSE100` (HTML table) | All ~100 KSE-100 constituents: LDCP, current, change, change %, index weight, index points | ✅ 200 | **One request = quotes for most holdings + market benchmark + sector averages** |
| `dps.psx.com.pk/timeseries/eod/{SYM}` and `/timeseries/int/{SYM}` (JSON) | Daily / intraday price history | ❌ 403 for non-browser clients right now (the site's own JS still uses them). **Do not try to evade the block.** | Not used |
| `POST dps.psx.com.pk/historical` (HTML table, market-wide by date) | Day-by-day OHLCV for all symbols | Not yet tested; it's what the `psx-data-reader` / `psx-feed` libraries use | Candidate for history backfill; test in Phase 1 |
| `psxdata` **v1.2.0** (PyPI) | Wraps the portal: OHLCV history, quotes, KSE-100, sectors, fundamentals | ✅ **Works** (student tested 2026-11-21: `psxdata.stocks('OGDC', start='2026-09-01')` → 58 daily OHLCV rows). Returns rows **newest-first**, so sort by date ascending. Ignore its `is_anomaly` column; we compute our own explainable z-score | **History source. Wrap it in `PsxdataProvider`.** KSE100 index history also works (`psxdata.stocks('KSE100', start='2026-01-01')` → 220 rows). **Data-quality cleaning is required** (warnings seen on KSE100: 10 rows violate OHLC, i.e. high < close or similar; 2 duplicate dates): sort ascending, drop duplicate dates (keep the last), use only `close` for returns, clamp high/low to include open/close for charts, and log what was fixed. Unit-test this cleaning step |
| EODHD (exchange code `KAR`) | Stable EOD history + fundamentals for PSX | Paid (~$20/mo), tiny free tier | **Fallback for history** if scraping fails |
| Capital Stake PSX Data API | Authorized PSX vendor: real-time quotes, indices (KSE-100, KSE-30, KMI-30) | Commercial; docs public | Email them to ask for **academic access**. That would be the cleanest "real API" story for the report. |
| News RSS: Business Recorder, Dawn Business, ProPakistani, Mettis | Market news headlines | Standard RSS | Match headlines to tickers / company names |
| PSX company announcements (on company page) | Board meetings, results, dividends | ✅ in company page | "Why it moved" evidence + **earnings calendar** (board meeting dates = results dates) |

**Phase 1 findings (2026-11-21, built and tested):**
- The KSE-100 table has **no sector column**. Each stock's sector comes from its company page (`.quote__sector`), so the weekly job fetches company pages (spaced ≥2 s) and stores the sector in `symbols`. Needed for sector attribution and sector-median P/E.
- The company page **already includes the daily circuit-breaker range** (`circuit_low`/`circuit_high`), so the `price_limit_hit` rule needs no config value: compare close with those.
- **Payouts (dividends) are loaded by JavaScript**, so they are not in the page HTML. Dividend yield and `dividend_context` are deferred until we find a plain endpoint (or drop them).
- psxdata's own warnings listed 10 OHLC violations and 2 duplicate dates for KSE100, but our cleaner found 3 and 0 on the live frame. The library seems to repair some rows itself. The cleaner still runs as the safety net.

**Review findings (2026-11-25), these change the data plan:**
- ⚠️ **psxdata goes around a PSX access control.** Its own source (`psxdata/scrapers/token.py`) says: *"Since 2026-09-24 PSX rejects data (XHR) requests with 403 unless they carry an `X-Req-Id` header equal to `window.__ps._k`, which PSX embeds in every HTML page. This module obtains that token."* It also sends a Chrome User-Agent. This conflicts with our rule "do not try to bypass blocks". It affects **price history only** (`psxdata.stocks` → `/historical`). **Decision gate before Phase 4** (see §9): (a) EODHD free key (20 calls/day, 1 year of EOD; PSX coverage on the free plan must be tested), or (b) keep psxdata only with written permission from PSX (marketdatarequest@psx.com.pk) and the instructor's OK, disclosed in the report. Until decided: **no new psxdata calls** (not `symbols()`, `screener()`, `quote()`, `sectors()`); the existing history stays behind `HistoryProvider` so it can be swapped.
- ✅ **`/screener` is a plain HTML page** (HTTP 200 with our honest User-Agent, no token): **all 758 listings** in one table: symbol, company name (`data-title`), sector code, index membership ("LISTED IN": KSE100, KSE30, **KMI30** = Shariah index, ALLSHR...), market cap, price, change %, 1-year change %, P/E (TTM), **dividend yield**, free float, 30-day average volume. Exact numbers sit in `data-order` attributes. A `<select id="sector">` maps sector codes to names (38 sectors). This replaces: the 100-page sector trickle, the missing dividend data, the KSE-100-only symbol list, and quotes for holdings outside the KSE-100. ~700 KB per load, so fetch it every 15 minutes during market hours (the KSE-100 page stays at 5 minutes for index points and breadth).

**Strategy:** every source sits behind a `PriceProvider` / `FundamentalsProvider` / `NewsProvider` interface. Primary = PSX portal scrape, fallback = EODHD. Swap without touching analytics.

**Politeness and rate limits (the scrape is unofficial):** a backend scheduler fetches data. **User actions never trigger a scrape**, they only read SQLite. Space requests ≥2 s apart, use a descriptive User-Agent, and cache aggressively. This also makes the demo work offline when the portal is down (serve the last cached data with a "data as of" timestamp).

**History bootstrap problem:** z-scores need about 60 trading days of history. Plan:
1. Backfill once via `psxdata` / `POST /historical` / EODHD (whichever works first).
2. From then on, the after-close job saves each day's close into `price_history`, so the app builds its own history.

## 2. Architecture and dataflow

```
┌─────────────────────────── Browser (React PWA) ────────────────────────────┐
│ Home (3-4 items) → Portfolio → Stock detail   |  Briefing player (TTS)     │
│ D3 charts + hidden data tables + ARIA          |  Mic (SpeechRecognition)   │
│ Event logger (task timing for usability test)  |  Sonification (Web Audio)  │
└──────────────────────────────▲───────────────────────────────────────────── ┘
                               │ REST/JSON (only reads cached + computed data)
┌──────────────────────────────┴──────── FastAPI ─────────────────────────────┐
│ api/        portfolio CRUD, /overview, /stock/{sym}, /briefing/today,       │
│             /query (voice intent), /events (usability log)                  │
│ services/   analytics (returns, vol, z, beta, corr, attribution, sectors)   │
│             briefing (facts → template text), intents (voice → answer)      │
│ data/       providers: psx_portal, eodhd, rss_news  →  cache (SQLite+TTL)   │
│ scheduler/  APScheduler jobs (see below)                                    │
└──────────────────────────────▲──────────────────────────────────────────────┘
                               │ polite, scheduled HTTP
        dps.psx.com.pk  ·  EODHD (fallback)  ·  news RSS feeds
```

### Scheduled jobs (PKT, Asia/Karachi)
PSX regular session ≈ Mon–Thu 09:30–15:30, Fri 09:15–16:30 with a midday break (confirm current timings on psx.com.pk and keep them in config).

| Job | When | Does |
|---|---|---|
| `refresh_quotes` | every 5 min during market hours | 1× KSE-100 page + 1× company page per holding *not* in KSE-100 → `quotes` |
| `refresh_news` | every 30 min | RSS feeds → match to holdings → `news` |
| `after_close` | ~30 min after close | Save closes to `price_history`, refresh fundamentals/announcements (weekly TTL), **compute analytics snapshot**, **pre-generate today's briefing** |
| `startup` | on boot | Backfill history if fewer than 60 days for any holding |

### Request flow example: "Play briefing"
`GET /briefing/today` → reads the pre-computed `briefing` row (facts JSON + text) → frontend renders 3 chunks (Market → Your portfolio → Needs attention) and speaks them with SpeechSynthesis. No external calls happen in the request path.

## 3. Getting the user's holdings in

No Pakistani broker (AKD, JS Global, Arif Habib, etc.) or CDC offers a public read API for retail holdings. So:
1. **Manual entry** (MVP): stock picked by symbol **or company name** from all 758 PSX listings (from the `/screener` page, §1), shares, buy price, buy date.
2. **CSV import** (MVP+): our own simple template `symbol,shares,buy_price,buy_date`, with a downloadable example. Users can copy holdings from their broker statement or from the **CDC Access** app into it.
3. Stretch: parse a broker/CDC statement export directly.

Transactions are stored as lots, so a stock bought twice keeps both prices; cost basis = weighted average.

## 4. Analytics (all deterministic, `services/analytics.py`)

- Daily return r_t = close_t / close_{t-1} − 1
- Volatility σ = std of the last 60 daily returns
- **Anomaly**: z = r_today / σ. Flag if |z| ≥ 2 (configurable). "Nothing unusual today" is a valid result.
- Beta vs KSE-100 over 120 days (fallback 60)
- **Move attribution** for each holding today:
  - market part = β × r_KSE100
  - sector part = (sector avg return today − r_KSE100), with the sector average computed from KSE-100 constituents in that sector
  - stock-specific = r_stock − market part − sector part
  - Attach the latest matching news headline / PSX announcement as evidence (wording: "possibly related", never claim causation)
- Portfolio: total value, day change (Rs and %), unrealized P/L, sector weights (concentration warning above 40%), correlation matrix of holdings (90 days), portfolio vs KSE-100 return
- Metrics in context: P/E vs sector median P/E (from KSE-100 constituents' company pages, cached weekly)

## 4b. Insight engine: what the app says and why

The app never gives tips (buy/sell/hold). It gives **insights**: factual observations, each backed by a number, a comparison and a reason it matters. Each insight comes from one **rule** below. All thresholds live in `config/insights.yaml`, so they can be tuned and quoted in the report.

### Pipeline (runs in the `after_close` job, and on quote refresh for intraday numbers)
```
price_history + quotes + fundamentals + announcements
   → metrics (per stock, per portfolio, market)
   → rules fire → Insight objects {id, scope, subject, severity, score, facts{}, template_key, how_we_know}
   → rank + deduplicate
   → Home "Needs attention" (top 3) + Briefing chunks + Stock page context
```
`facts` holds the computed numbers. Templates only fill them in. `how_we_know` is the plain explanation shown in the ⓘ tooltip (e.g., "Compared today's move with this stock's typical daily move over the last 60 trading days").

### A. Market situation (Briefing chunk 1: "The market")
Built from KSE-100 history plus the KSE-100 constituents page (which gives every stock's % change and index points).

| Metric | How it's computed | What it says |
|---|---|---|
| Day move strength | KSE-100 return ÷ its 60-day daily std dev (z) | \|z\|<0.5 "flat", 0.5–1.5 "up/down modestly", 1.5–2.5 "strong", ≥2.5 "sharp, unusual" |
| Trend | Close vs its 20-day and 50-day moving averages, plus the 1-month return | Above both and 20d>50d → "has been rising over recent weeks". Below both → "has been falling". Otherwise "moving sideways" |
| Breadth | % of KSE-100 stocks up today | ≥65% "broad gains, most stocks rose", ≤35% "broad losses". Index up but breadth <50% → "gains came from a few big stocks" |
| Top drivers | Top 3 constituents by \|index points\| | "Most of the rise came from OGDC, HBL and LUCK" |
| Volatility regime | 20-day volatility vs its 1-year median | ≥1.5× "markets have been jumpier than usual lately", ≤0.7× "unusually calm" |
| Distance from peak | Close vs 52-week high | "KSE-100 is 6% below its 52-week high" (stated only if >3%) |

Example output: *"The KSE-100 rose strongly today, up 1.8% (+2,750 points). Gains were broad: 72 of 100 stocks rose. Most of the rise came from OGDC, PPL and MARI."*

### B. Per-holding rules
| Rule | Fires when | Severity |
|---|---|---|
| `unusual_move` | \|z\| ≥ 2 (z = today's return ÷ 60-day std dev) | attention |
| `move_attribution` | Always computed for holdings that moved: market / sector / stock-specific split (§4) plus a matching news item or announcement | info (attached to `unusual_move` when both fire) |
| `price_limit_hit` | Stock closed at PSX's daily upper/lower price limit (circuit breaker; **verify the current % rule on psx.com.pk**, keep it in config) | attention |
| `volume_spike` | Today's volume ≥ 2× its 20-day average | info (attention if paired with an unusual move) |
| `near_52w_extreme` | New 52-week high/low, or within 2% of one | info |
| `streak` | 5+ consecutive up or down days | info |
| `upcoming_event` | Results/board meeting or dividend book closure within 7 days | attention if ≤2 days, else info |
| `valuation_context` | P/E vs sector median: ≥1.5× "priced high relative to similar companies", ≤0.67× "priced low relative to similar companies". EPS < 0 → "currently loss-making, so P/E doesn't apply" | context (stock page only) |
| `dividend_context` | Dividend yield vs sector median | context |
| `insufficient_history` | <60 trading days of data | Skip z-score rules and say so honestly |

#### B.1 Recent pattern details on Home (phase 14)

Use completed PSX closes strictly before the quote session. Require consecutive trading days ending at the preceding session. Report short and long price returns, distance from the highest closing price over the long window, and the number of rising sessions. Compare sample standard deviation of the most recent long window of returns with the preceding non-overlapping window. Count unusual days over the long window using the existing sensitivity and a separate trailing baseline before each observation. Skip the count when any baseline is missing or flat. Show dates and never treat these price changes as personal returns. Window lengths are in insights.yaml.

### C. Portfolio rules (Briefing chunk 2: "Your portfolio")

For comparisons across visits, require complete pricing and matching symbols, quantities, costs and sample status. Skip an unverifiable older snapshot.

Personal impact on Home (phase 13). Sum each symbol's daily rupee changes across lots, rank by absolute impact with symbol ties, and group by sector. Skip missing moves and disclose partial coverage. Explain the difference between position size and percentage movement. Beginner shows the leading impact, Standard adds comparisons and Advanced exposes the inputs. Display limits live in insights.yaml.

| Metric / rule | How | Wording / threshold |
|---|---|---|
| Day change | Σ(shares × price change) | "Your portfolio is up Rs 12,400 (+0.9%) today" |
| vs market | Portfolio day % − KSE-100 day % | Gap ≥0.5 percentage points → "did better/worse than the market by 0.7 points" |
| Unusual portfolio day | Portfolio return z vs its 60-day std dev (using current holdings on past prices) | \|z\| ≥ 2 → attention |
| Total gain since purchase | Σ(value − cost basis) | Stated in Rs and % |
| Concentration (stock) | Largest holding's weight | >25% → info: "OGDC is 38% of your portfolio" |
| Concentration (sector) | Largest sector weight | >40% → info |
| Effective number of holdings | 1 ÷ Σ(weight²) (inverse Herfindahl index) | "Your 8 stocks behave like about 3 equal-sized ones" (shown if < half the actual count) |
| Moves together | Average pairwise 90-day correlation of daily returns | >0.6 → "your holdings tend to rise and fall together". Pairs >0.8 named |
| Portfolio beta | Value-weighted average of holding betas | >1.2 "tends to swing more than the market", <0.8 "tends to swing less" |

### D. Ranking → "Needs attention" (Briefing chunk 3)
- score = severity weight (attention 3, info 1) × magnitude (e.g., \|z\|, days-to-event inverted) × position weight (bigger holdings matter more).
- Max **1 insight per stock** in Needs attention (merge e.g. unusual move + volume spike + news into one line).
- Show the **top 3** with severity = attention. If none: **"Nothing unusual today."** (cognitive-load feature; the rest is still on the Portfolio page).
- Sensitivity setting (user control, iHCAI): Low / Normal / High = z threshold 2.5 / 2.0 / 1.5.

### E. Language rules (enforced by a test)
- Allowed: rose, fell, compared with, priced high/low relative to, tends to, possibly related to.
- **Banned words in any generated text** (unit test scans all templates and sample briefings): buy, sell, hold, should, recommend, opportunity, undervalued, overvalued, cheap, bargain, time to, act now, guaranteed.
- News links are "possibly related", never "caused by".
- Every number carries its unit and sign: "+1.8%", "−Rs 3,200", "▲".

## 5. Screens (HCI)

Progressive disclosure, Shneiderman's "overview → zoom/filter → details on demand".

1. **Home / Brief** (Hick's Law: 4 items max)
   - Big **▶ Play briefing** button, bottom-anchored, full width on mobile (Fitts's Law). **🎤 Ask** next to it.
   - KPI tiles: Portfolio value · Today (Rs, %, with ▲/▼ and sign) · vs KSE-100
   - "Needs attention" card: 0–3 anomalies with a one-line "why". If there are none: "Nothing unusual today ✓"
   - Upcoming: the next results/board meeting among your holdings
2. **Portfolio**: sector → stock treemap (size = value, color = day %, diverging blue/orange), holdings table with sparklines, correlation heatmap, risk/return scatter (Advanced tab)
3. **Stock detail**: line chart vs KSE-100 (candlestick behind an "Advanced" toggle), metrics with plain-language context, attribution bar ("market / sector / this stock"), news + announcements
4. **Manage holdings**: CRUD + CSV import
5. Settings: briefing voice/speed, language (English; Urdu voice as stretch), high contrast, reduced motion

Accessibility on every chart: `role="img"` + aria-label summary, a "Show as table" toggle, keyboard focusable marks, never color alone (sign + arrow), WCAG AA contrast, honor `prefers-reduced-motion`. A visible disclaimer sits in the footer and in the briefing outro: *"Information only, not investment advice."*

Usability-study support: `POST /events` logs `{task_id, event, ts}` and there is a hidden "study mode" that shows task prompts. Export to CSV for SUS and timing analysis.

## 5b. HCI design system (justification map for the evaluation)

Every UI decision below cites a principle from the course notes. Keep this table updated: it becomes the HCI report's "design rationale" chapter. **If a UI choice can't be justified by a row here, rethink it.**

### Visual style: modern, sleek, calm
- Light + dark themes (follow `prefers-color-scheme`), neutral slate background, white/near-black cards with soft shadow and 12–16px radius.
- Font: Inter (or system UI). Tabular numerals (`font-variant-numeric: tabular-nums`) for all figures so columns align.
- 8px spacing grid. Generous whitespace. Max content width ~1200px.
- One accent color for primary actions only: **violet** (changed from blue in Phase 2, so the action color can never be mistaken for the blue "gain" color). Gain/loss uses the Okabe-Ito colour-blind-safe blue/orange pair **plus** sign and ▲/▼. Text colors were checked for WCAG AA contrast (≥4.5:1) in light and dark. Errors have their own red, with an icon and a message, so a mistake never reads as a price fall.
- Motion: 150–250ms ease-out transitions only; none when `prefers-reduced-motion`.
- Component library: shadcn/ui (Radix primitives, accessible by default) + Tailwind CSS + lucide icons.

### Principle → feature map
| Principle (course notes) | Where it shows up in the app |
|---|---|
| **Norman's 7 stages** (goal → evaluate) | Home answers the goal "how's my money?" directly. Every action has visible state (gulf of evaluation), and primary actions are labeled verbs (gulf of execution) |
| **Norman: discoverability, signifiers** | Labeled buttons (icon + text, never icon alone), visible "Show as table" and "Advanced" toggles, hover/focus states on all interactive marks |
| **Norman: affordance** | Buttons look pressable (filled/elevated); cards that open details show a chevron › |
| **Norman: mapping** | Treemap size = money, color = today's move. Briefing order = on-screen card order (Market → Portfolio → Attention) |
| **Norman: feedback** + **Doherty threshold (<400ms)** | Skeleton loaders instantly, optimistic UI on holdings CRUD, toasts on save/delete, an animated waveform while TTS speaks, a listening indicator while the mic is on |
| **Norman: constraints** | Holdings form: symbol autocomplete from the known list only, shares > 0, date ≤ today, buy price validated. Invalid states can't be submitted |
| **Norman: conceptual model** + **Jakob's Law** | Looks like familiar finance/banking apps: top KPI tiles, cards, tab bar on mobile, sidebar on desktop, player controls like a podcast app |
| **Hick's Law** | Home shows exactly 4 blocks. Max 5 nav items. Advanced charts hidden behind a toggle |
| **Fitts's Law** | ▶ Play briefing and 🎤 Ask are the largest targets, bottom-anchored on mobile (thumb zone), ≥48px tall everywhere, min 44×44 hit area for all controls |
| **Miller's Law / chunking** | Briefing is 3 chunks. "Needs attention" shows max 3 items. Long numbers formatted (Rs 1.24M) |
| **Cognitive load / Occam's Razor** | Anomaly filtering hides normal moves. Plain-language metric explanations. One primary action per screen |
| **Tesler's Law** | The system absorbs complexity (attribution math, z-scores); the user sees "mostly the market" or "this stock specifically" |
| **Von Restorff** | The primary CTA is the only accent-filled button. Anomalies get a distinct badge |
| **Gestalt: proximity, common region, similarity** | Related metrics grouped inside one card. Consistent tile styling for all KPIs. Same color = same meaning app-wide |
| **Aesthetic-usability effect** | Polished visual system above (supports SUS scores) |
| **Peak-end rule** | Briefing ends with a clear closing line ("That's all for today, nothing else needs you."). A satisfying confirmation after the first holding is added. Friendly empty states |
| **Recognition over recall** (cognitive ergonomics) | Symbol autocomplete shows company names. Recently viewed stocks. Icons with labels |
| **Clear error messages** | Format: what happened, why, how to fix. E.g., "Prices are from 14:05 because PSX's site didn't respond. We'll retry in 5 min." |
| **Physical ergonomics** | Large touch targets, one-handed mobile layout, hands-free voice mode |
| **Nielsen: visibility of system status** | A "Data as of HH:MM PKT" stamp on every data view, market open/closed badge |
| **Nielsen: user control & freedom** | Undo on delete (toast with Undo). Pause/skip/replay and speed control on the briefing. Esc closes dialogs |
| **Nielsen: consistency, error prevention, help** | Shared components, confirm before destructive actions, ⓘ tooltips that explain finance terms in plain words |
| **Shneiderman's 8 golden rules** | Consistency, shortcuts for frequent users (keyboard: `B` play briefing, `/` search, `?` shortcut list), informative feedback, closure (dialogs end with a clear done state), easy reversal (undo), user in control, low memory load |
| **Multimodal: each modality does what it's best at** | Voice = intent ("how's Lucky Cement?"), touch/mouse = precision (chart inspection), audio = glance-free summary, sonification = trend shape. Every output is available in at least 2 modalities (redundancy) |
| **Multimodal fusion** | Late fusion (lightweight): saying "tell me about this one" while a stock is focused/selected resolves "this" to the focused stock |
| **Midas touch** | No gaze or hover-triggered actions. Hover only reveals info; actions need a click, key or voice command |
| **Gilbert's inclusive design: comparable experience** | Every chart has a data table + aria summary. Briefing text is shown as a transcript alongside the audio |
| **Consider situation** (situational disability) | Audio briefing for busy hands/eyes. High-contrast toggle for sunlight. Works on a phone at breakfast |
| **Be consistent** | Play/Ask buttons are always in the same spot on every screen |
| **Give control** | Speech rate slider, pause anytime, reduced-motion, choice of voice |
| **Multimodal input: gestures** (phase 11) | Camera gestures for busy hands, noisy rooms or limited speech/dexterity; each gesture equals an existing key or button (redundancy), opt-in (every visit, unless the user picks a camera start-up mode), visible camera indicator (privacy, visibility of system status) |
| **Midas touch** (phase 11) | A pose acts only after a 600 ms still hold (open palm: 1 s) with a filling ring, then a 1.2 s cooldown; a passing hand does nothing. Pointing only selects; pressing is a separate thumbs up |
| **Recognition rather than recall** (Nielsen #6) (phase 11b) | The gesture rules open beside the camera picture when it turns on; the rule for the pose being made lights up. Closable, one press away in the header, can be switched off |
| **Fitts's law** (phase 11b) | The hand pointer accepts a control within 24 px, because hands shake; the pointer grows on a target |
| **Feedback, three channels** (phase 11) | Every gesture action: hold ring + short tone + written message |
| **Overview first, zoom and filter, details on demand** (Shneiderman) (phase 13b) | The Market heatmap starts with every sector, opens one to its companies, and a company opens its page; tooltips and the readout give the details |
| **Graphics with a purpose; redundancy** (phase 10) | The 3D terrain shows the same market as the heatmap (size, sector, move) for exploration and the graphics course, never as the only view: the heatmap, the table and the spoken selection carry the same facts |
| **Efficiency for returning users; recognition for new ones** (phase 13a) | About opens on fresh launches and from navigation. One click opens the dashboard, and navigation within the session stays direct. It shows only real numbers and real features |
| **Personalisation, emotional design, sense of ownership** (phase 13a) | "Make it yours": a greeting by name, a background, an art style, a start-up mode. Backgrounds stay behind opaque cards with a dimming layer, so contrast never depends on them (WCAG 1.4.3); moving ones can be paused and stop with reduced motion (WCAG 2.2.2) |
| **Flexibility and efficiency of use; adaptable** (Nielsen #7, WCAG) (phase 12b) | Settings → "How you use the app": a start-up mode (touch, voice, gestures, hands-free) so someone who always uses voice or gestures doesn't switch them on at every visit. Voice still starts only when Ask opens (no background listening); the camera indicator and Stop are always visible |
| **Visibility, discoverability** (phase 12b) | A labelled Gestures button in the header turns the camera on from any page; failures say why in a toast |
| **Personalisation of decoration; WCAG 2.2.2 pause** (phase 12b) | Art style Off / Calm / Expressive. Expressive scenes (ascii-magic-art) sit on their own dark panel, have a Pause button, become one still frame under reduced motion, play only on screen, and never appear in data views or show made-up prices |
| **Aesthetic-usability, peak-end, emotional design** (phase 12) | ASCII lettering and small hand-drawn scenes in quiet moments (empty states, intro, 404, offline, the briefing's end) give the app a human, crafted feel without adding to data views; all `aria-hidden` with text equivalents, still under reduced motion |
| **Offer choice** | Same info by reading, listening or asking. Holdings by manual entry or CSV |
| **Prioritize content** | The most important info is first: value, today's move, what needs attention |
| **Add value** | Compare rupee impact and statistical context with accessible explanations. Test comprehension against a conventional dashboard. |
| **Intelligent assistance, not manipulation (iHCAI)** | No buy/sell advice. No urgency dark patterns ("Act now!"), no red flashing. Attribution shows its working ("market part / sector part / stock part", "based on 60 trading days") so users can see *why* the system concluded something. Anomaly threshold is user-adjustable in Settings (user controls the algorithm's parameters) |

### Evaluation plan (built into the app)
- 5–8 participants, mapped to the 3 personas.
- Tasks (timed via `/events` study mode): (1) "How much did your portfolio change today?" (2) "Which holding needs attention and why?" (3) "Add 100 shares of HBL bought at Rs X." (4) "Play the briefing and tell me the market's direction." (5) "Using voice only, ask about one stock."
- Metrics: completion rate, time on task, error count, **SUS** after the session. **NASA-TLX** for the voice/audio tasks (multimodal workload). Robustness: repeat task 5 with background noise.
- Accessibility check: keyboard-only run-through, a screen reader pass (NVDA), axe-core automated audit (0 critical violations).

## 5c. Motion and polish spec (modern, sleek, never distracting)

Library: **`motion`** (`motion/react`, the successor of Framer Motion). Wrap the app in `<MotionConfig reducedMotion="user">` so every animation collapses to an instant change when the OS asks for reduced motion.

| Element | Animation | Why (HCI) |
|---|---|---|
| Page change | 200 ms fade + 8 px rise; content cards stagger 40 ms | Continuity: users see where they are (Norman: feedback) |
| KPI numbers | Count/roll up to the value on first load (600 ms, tabular figures); on change, a 600 ms tint flash in gain/loss colour **plus** the arrow | Draws the eye to what changed (Von Restorff) without colour-only meaning |
| Skeletons | Same shape and size as the final content, so nothing jumps when data arrives (no layout shift) | Doherty threshold; perceived speed |
| Charts | Line draws left→right (stroke-dashoffset, 700 ms); treemap tiles scale in from centre; bars grow from zero; hover dims other series to 30% (focus + context) | Shows the data's shape, guides attention |
| Needs-attention card | Click expands in place (shared layout animation) to show the "why" breakdown | Progressive disclosure without losing context |
| Buttons | Press scale 0.97, 120 ms; focus ring always visible | Affordance + feedback |
| Mic (listening) | Pulsing ring driven by the **real input level** (Web Audio analyser) | Honest system status: shows it actually hears you |
| Briefing (speaking) | Animated bars + karaoke highlight of the sentence being spoken in the transcript | Redundancy across audio and text |
| Toasts | Slide up 180 ms; action button (e.g. **Undo**) | Peak-end; user control |

Timing tokens: `fast 120ms`, `base 200ms`, `slow 400ms`, `data 600–700ms`; easing `cubic-bezier(0.2, 0, 0, 1)`; springs only for layout moves. **Never** animate for longer than 700 ms, never loop anything except "listening" and "speaking" indicators, never flash red (iHCAI: no urgency pressure).

Visual finish: sticky translucent header (backdrop blur), soft radial-gradient wash behind the Home hero, 1 px hairline borders, generous whitespace, a type scale of 12/14/16/20/24/32/40, numbers in tabular figures, lucide icons at 20 px. Every screen is checked in **4 screenshots** (desktop/mobile × light/dark) before a phase is called done (Playwright, see Phase 3).

## 5d. Multimodality and user options

Every core task can be done in at least two ways, and the user chooses (Gilbert: offer choice; multimodal redundancy).

| Task | Ways to do it |
|---|---|
| Get today's summary | Read the Home cards · **Listen** to the briefing · Read the transcript |
| Ask something | **Speak** (mic) · **Type** in the Ask box · Tap a suggested question chip · `Ctrl+K` command palette |
| Read a chart | Look · **Data table** toggle · Text summary (screen readers) · **Hear the trend** (sonification) · Arrow keys step through points, values announced |
| Move around | Touch/mouse · **Keyboard shortcuts** (`B` briefing, `A` ask, `/` search, `?` list, `G H/P/S` go to page) · **Voice** ("open portfolio") |
| Stay informed | Needs-attention card · "Since your last visit" summary · (stretch) browser notification |

**Settings options** (all remembered locally): theme (light/dark/device) · text size (100/115/130%) · high contrast · motion (follow device/reduced) · briefing voice (list of installed voices; prefer natural en-PK/en-IN/en-GB) · speaking speed 0.75–1.5× · briefing length (**Short ~30 s / Standard ~60–90 s / Detailed**) · needs-attention sensitivity (Low/Normal/High) · chart style (simple line / advanced candlestick) · sonification on/off.

**Audio briefing (TTS) rules:** Web Speech `speechSynthesis`, one utterance per sentence (Chrome cuts long utterances), wait for `voiceschanged` before choosing a voice. Controls: play/pause, previous/next section (Market → Portfolio → Attention), speed, replay, stop. Karaoke highlight from `boundary` events where supported, otherwise per-sentence. Works with the screen off on mobile where the browser allows. Test in **Chrome and Edge** (Edge has natural voices, including Urdu).

**Voice and text questions:** `SpeechRecognition` (Chrome/Edge, needs internet, works on `localhost`). Feature-detect it, and if it's missing, the Ask box stays fully usable by typing and says why the mic is off. The **same** backend `/api/ask` handles spoken and typed text with deterministic intent matching: stock by symbol **or company name** (fuzzy, e.g. "lucky cement" → LUCK, "engro" → ENGROH), portfolio summary, market today, anything unusual, upcoming events, sector exposure, compare with KSE-100, help. Navigation commands are handled in the browser. Always show **"Heard: …"** with an edit option (error recovery) and suggested follow-ups (recognition over recall). Answers are spoken **and** shown as a card with a link to details. Numbers come from computed facts only.

**Sonification:** Web Audio API (no extra library). The last 30 or 90 closes map to pitch (220–880 Hz) over ~3 s, panned left→right in time, with a soft tick at the start and a different timbre for an overall gain vs loss. Played from a "Hear trend" button on charts. Silent unless the user presses it.

## 5e. Demo readiness (convince a sceptical evaluator in 2 minutes)

1. **"Try a sample portfolio"** button (Holdings and first run): 8 real PSX stocks across sectors (e.g. OGDC, HBL, LUCK, ENGROH, SYS, MEBL, HUBC, FFC) with buy prices taken from **real history** on a past date, so all P/L is real-data-derived. (Phase 3: while no history source is enabled, the buy price is worked back from PSX's published 1-year change, `price / (1 + change)`, not adjusted for payouts or stock splits. Each lot records this as `price_basis = year_change` and the UI must say so.) A clear "Sample portfolio" banner offers "Replace with my own". The data is real; only the holdings are hypothetical, as with any user input.
2. **Works at any hour:** off-hours and weekends show the last close with "Market closed · data as of Fri 16:49 PKT". If PSX is down, cached data is shown with a "Delayed" badge. The demo never shows an empty screen.
3. **First-run intro** (3 short steps, skippable): what the app does · "information, not advice" · pick theme and voice.
4. **"Since your last visit"** line on Home (e.g. "Since Tuesday: portfolio +2.1%, OGDC results announced").
5. **Demo script** in `docs/demo.md` (Phase 9): the 2-minute path: Home → Play briefing → Ask "how's Lucky Cement?" by voice → open the treemap → keyboard and screen-reader moment → hear the trend.

## 6. Data model (SQLite)

```
holdings(id, symbol, shares, buy_price, buy_date, created_at)
symbols(symbol PK, name, sector, in_kse100, shariah_compliant, updated_at)
quotes(symbol PK, price, change, change_pct, volume, ldcp, fetched_at)
price_history(symbol, date, open, high, low, close, volume, PK(symbol,date))   -- includes KSE100
fundamentals(symbol PK, pe, eps, market_cap, free_float, wk52_low, wk52_high, dividend_yield, fetched_at)
announcements(id, symbol, date, title, url, kind)   -- kind: results|dividend|board_meeting|other
news(id, symbol NULL, published_at, title, source, url)   -- symbol = the first company linked
news_tickers(news_id, symbol)    -- every company a headline was linked to (phase 7)
analytics_snapshot(date, symbol, ret, sigma, z, beta, market_part, sector_part, specific_part)
briefing(date PK, facts_json, text, generated_at)
http_cache(key PK, body, fetched_at, ttl_s)
events(id, session_id, task_id, event, ts, meta_json)
```

## 7. Repo layout

```
/backend
  app/main.py, config.py (.env), db.py
  app/api/        portfolio.py overview.py stock.py briefing.py query.py events.py
  app/data/       base.py (Provider interfaces) psx_portal.py eodhd.py news_rss.py cache.py
  app/services/   analytics.py attribution.py briefing.py intents.py
  app/scheduler.py
  tests/          fixtures/ (saved PSX HTML pages for parser tests)
  requirements.txt, .env.example
/frontend
  src/pages/      Home Portfolio StockDetail Holdings Settings
  src/components/ KpiTile Treemap Heatmap LineChart Sparkline AttributionBar DataTableFallback BriefingPlayer MicButton
  src/lib/        api.ts speech.ts sonify.ts events.ts format.ts (PKR, signs, arrows)
  vite PWA plugin, manifest
PLAN.md  CLAUDE.md  README.md
```

## 8. Build phases (each ends runnable)

**Definition of done for every phase:** backend tests pass · `npm run build` and `npm run lint` clean · frontend unit tests pass · Playwright screenshots (desktop 1440 px + mobile 390 px, light + dark) of every changed screen are **looked at** and fixed before stopping · no console errors · reduced-motion checked · a short "how to verify" list for the student.

1. ✅ **Data layer.** PSX parsers, history provider, cleaning (done 2026-11-21).
2. ✅ **Skeleton.** SQLite, cache, scheduler, `/health`, frontend shell (done 2026-11-23).
3. ✅ **Holdings + market data API + polish foundation** (done 2026-11-29).
   - Backend: screener page parser + fixture + tests (full symbol list, sectors, KMI-30 flag, P/E, dividend yield); store it in `symbols`/`quotes`/`fundamentals`. Schedule the screener every 15 min in market hours and at startup. Drop the 100-page sector trickle (company pages only for **held** stocks: announcements, circuit limits, EPS).
   - REST under `/api`: holdings CRUD (lots), `GET /api/symbols?q=` (search symbol and company name), `GET /api/holdings` (with latest quote, value, day change, unrealized P/L computed in Python), CSV import (`dry_run` preview with per-row errors, then commit), CSV template download, sample portfolio (§5e).
   - When holdings change, the API **asks the scheduler** to run a one-off `sync_symbols` job now (quote + company page + history backfill for new symbols). The API never fetches from PSX itself.
   - Frontend: install `motion`; MotionConfig + page transitions + stagger; theme logic moved into AppShell; Holdings page: table with live values and Delta, add/edit dialog (accessible combobox by company name, validation constraints), delete with **Undo** toast, CSV import with preview, sample-portfolio button and banner, polished empty states. Keyboard-shortcut infrastructure + `?` help dialog.
   - Tooling: Vitest + Testing Library (format utils, Delta, Holdings form), Playwright (screenshots + one end-to-end "add then undo-delete a holding" test).
4. **Analytics + insight engine (backend only), in two parts.** §4 and §4b in `services/analytics.py` and `services/insights.py`. Thresholds from `config/insights.yaml`. **Banned-word test** (whole words, so "holdings" is fine).
   - ✅ **4a, rules that need no price history (done 2026-12-02).** Our own daily closes (every stock plus the KSE-100 level, saved by `after_close`; the level is derived from yesterday's level plus today's points, else estimated from index weights, and labelled in `price_history.source`). Market state (move rebuilt from constituent weights, breadth, drivers), portfolio rules (day change, vs market, gain, concentration, effective holdings), per-stock rules (price limit, 52-week extreme, volume spike vs PSX's 30-day average, recent notices, valuation and dividend vs sector, move attribution with beta assumed = 1), ranking, templates, `insufficient_history` notes. Endpoints `/api/market`, `/api/overview`, `/api/insights?sensitivity=`, `/api/stock/{symbol}`. Differences from §4b: **`upcoming_event` became `recent_notice`** (PSX notices carry their publication date, not the event date, so we cannot count days to a meeting); sector comparisons use the other companies in the sector from the whole screener (not only KSE-100 members) and leave the stock itself out.
   - ✅ **4b, rules that compare today with the past (done 2026-12-06, branch `proposal-features`).** `services/history_metrics.py` (pure numbers from saved closes, back-to-back trading days only) and new rules in `insights.py`: unusual move (z vs the 60 changes before today; Settings sensitivity 2.5/2/1.5), move within its usual range (stock page), streak (5+ days), own 20-day volume average (attention when paired with an unusual move), beta (up to 120 shared days, at least 60) used in "why it moved", KSE-100 strength (|z| words), trend (20/50-day averages + 1-month change), jumpiness (20-day swing vs its one-year median), distance from the 52-week high, unusual portfolio day (two or more holdings), portfolio beta, holdings that move together. Coverage lists the checks that ran; the "switched off" sentence appears only while some cannot run. Differences from the plan: (1) the unusual portfolio day needs 2+ holdings (with one it only repeats that stock's line); (2) the short briefing keeps the top attention item (it used to be dropped to fit 85 words); (3) volatility/peak need half a year / ~10 months of saved index levels. Tests: `backend/tests/test_phase4b.py` (synthetic histories with known answers).
5. ✅ **Dashboard visuals** (done 2026-12-02). Home (exactly 4 blocks): portfolio card with count-up value, latest-day flash, vs-KSE-100 gap and breadth, a sparkline of saved portfolio values (says "collecting" until 5 days), "since your last visit"; Needs attention cards that expand in place (move split bar, how we know); Recent notices. Portfolio: header stamp + insights with (i) popovers, D3 sector-to-stock treemap (keyboard, live-region announcements, legend, table twin), sector bars with notes, sortable stock table with trends and "why it moved". Chart colours validated with the dataviz skill (dark mode uses `#3a9ad9` / `#d9822b` for marks). Backend additions: `/api/history`, `/api/history/portfolio`, `/api/overview/since`. Roles: the treemap is `role="group"` (not `img`) so its tiles stay reachable by screen readers.
6. ✅ **Audio briefing** (done 2026-12-03). Briefing generator (facts → template text, 3 chunks, Short/Standard/Detailed), stored daily plus on demand. Player per §5d: sentence chunking, voice picker, speed, section skip, karaoke transcript, speaking animation, settings persisted. First-run intro (§5e).
   - Backend: `services/briefing.py` picks sentences from the insight engine (no new numbers), under a word budget per length in `config/insights.yaml` (`briefing:`; Short 85 / Standard 225 / Detailed 450 spoken words at 150 wpm; lower-priority sentences are dropped, nothing is padded). Each sentence has `id`, `section`, `text` (screen) and `speech` (spoken form made from `text` by `speechify`, so both carry the same numbers; tested). `GET /api/briefing/today?length=` reads SQLite only and states the age of the prices (open, closed, possibly stale, none). `after_close` and `catch_up_closes` store the standard briefing in `briefing`; the row's JSON carries a fingerprint of holdings, prices, day, market state and stated age, so it is rebuilt (and re-stored by the endpoint) whenever any of those change and a stale copy is never served.
   - Frontend: one player above the router (`BriefingProvider`), sentence-per-utterance with a session token, start watchdog, voice picker (en-PK, en-IN, en-GB first), speed 0.75 to 1.5, previous/next section, replay, stop, karaoke transcript, speaking bars only while really speaking, settings (voice, speed, length) in localStorage with a safe fallback, first-run intro (3 steps, reopenable from Settings).
   - Differences from the plan: (1) the peak-end line **"nothing else needs you" is not used**: while the history checks are switched off the briefing says only what the running checks found, mentions the switched-off checks in one sentence (Short/Standard) and ends with a calm closing line followed by "Information only, not investment advice." as the very last sentence. (2) Pause is sentence-level (cancel, then speak that sentence again on resume), because native pause is unreliable across Chrome, Edge and Android. (3) The player lives inside the dock (above Play / Ask), and the page leaves room for it (`--dock-h`). (4) Esc acts only from inside the player (hides the transcript, then stops). (5) Karaoke maps the browser's character position in the spoken text onto the written text by proportion, so the highlighted word can be off by one near symbols; the whole sentence is always highlighted too. (6) Section-level skip only; no per-sentence skip keys. (7) The needs-attention sensitivity setting is not part of this phase.
7. ✅ **Ask + stock detail** (done 2026-12-03). `/api/ask` with one deterministic matcher for typed and spoken text; Ask sheet with mic, live level ring, typed input, chips, "Heard: …" with Edit, spoken + written answers; `Ctrl+K` palette; voice navigation; stock page with line chart vs KSE-100, attribution, plain-language metrics with (i), announcements, linked news.
   - Backend: `services/intents.py` (intents: stock, portfolio, market, unusual, notices, sectors, vs_market, help, advice, navigate, plus ambiguous / suggest / not_found / unknown). Every sentence is built from insight-engine templates or the Ask templates in `intents.py` and has `text` (screen) and `speech` (from `speechify`, same numbers; tested). Nothing the user typed is echoed back, so a question can never make the app say a banned word; "should I buy X" and "will X go up" get a no-advice reply that offers facts. A company name that fits several companies is never guessed: the answer lists candidates (a typo is only ever a suggestion), and a chosen candidate is sent back as `symbol`. `context_symbol` resolves "tell me about this one" to the stock page in view. Input is capped at 200 characters (422 with a readable message). It states how old the prices are on every facts answer, and handles no holdings, no prices and stale prices. `GET /api/stock/{symbol}/chart?range=1M|3M|6M|1Y` returns the stock and the KSE-100 from SAVED closes only, both rebased to 100 on the first shared day, and says per range whether it can be drawn and why not. `GET /api/stock/{symbol}` now also returns linked `news` and its 404 carries a `code` (`unknown_symbol` or `no_price`).
   - News (§1): `data/news_rss.py` and the `refresh_news` job (the only code that fetches feeds; never a user request). Feeds in `config/market.yaml`: Business Recorder, Dawn Business and ProPakistani (all answered 200 to our honest User-Agent at the one live check on 2026-12-03). Mettis Global was tried once at `https://mettisglobal.news/feed/` and answered 404, so it is not listed. Polite: at least 2 s between requests, 15 s timeout, 2 MB cap, no retry after a refusal and a refused feed is not asked again for 6 hours, the saved copy of a feed is reused for 25 minutes. Safe parsing: any DOCTYPE or entity is refused, only UTF-8, only http(s) links, titles reduced to plain text. Only source, date, headline and link are stored. Headlines are matched to companies conservatively (an exact ticker in capitals as its own word, 3+ letters and not a common acronym, or the company's full name of 2+ words; a headline naming more than three companies links to none).
   - Frontend: Ask sheet (dock Ask button or `A`), `lib/voiceInput.ts` (feature-detected `SpeechRecognition`, level meter from a Web Audio analyser, session token so late results are ignored, microphone released on stop, error, close and unmount, explained denied / no mic / no network / no speech / unsupported), `lib/answerSpeaker.ts` (answers go through the briefing's speech engine and pause a playing briefing, never overlap it), persisted "Spoken answers" switch (sheet and Settings), the note that the browser may send audio to its speech service. `CommandPalette` (ARIA combobox + listbox; pages, actions, stocks; follows the shortcut on/off setting, and a visible Search button always works). `/stock/:symbol` (lazy loaded): price with sign and arrow, `StockChart` (1M/3M/6M/1Y, ranges without enough saved data stay focusable and say why, honest "collecting" state, arrow-key point stepping with announcements, data table twin, ARIA summary), your position or an "Add to holdings" prompt, attribution bar, metrics with (i) popovers, "what stands out", PSX announcements, linked news, and separate unknown-symbol and no-price states. Links to it: treemap, tables, Holdings, Home notices, Needs attention cards, the palette and Ask.
   - Differences from the plan: (1) "engro" gives a candidate list (ENGRO is a symbol but also the brand of six listed companies), not ENGROH. (2) The stock chart has no candlestick option and there is no "Hear trend" yet (both are phase 8). (3) The attribution on the stock page still assumes beta = 1 (phase 4b is waiting for a history source). (4) With no history source the chart only has the days this app has saved itself, so longer ranges are disabled until enough days exist. (5) "Recent notices" in Ask covers PSX notices plus headlines that name a held company. (6) Navigation phrases are understood both in the browser (instant, works without the service) and by the backend, so typed and spoken text always agree. (7) The speech recogniser, microphone and voices are tested with scripted fakes; real Chrome/Edge microphone and speech-service behaviour must be checked by hand.
8. ✅ **Deeper analysis + options** (done 2026-12-03). Correlation heatmap and risk/return scatter, a notices calendar, "Hear trend" sonification, the settings, candlesticks from real saved prices, a KMI-30 label and the PWA shell.
   - Backend: `services/relations.py` (`GET /api/analysis/relations`) works out, from SAVED closes only, the correlation of every pair of holdings and each holding's typical daily swing (standard deviation of daily changes) and change over the period. A daily change is used only between closes from back-to-back trading days (so a missed day is left out), and a pair only on days where both stocks have the same two closes. The minimum is in `config/insights.yaml` (`relations.min_paired_returns: 60`, as in §4b; window 90 changes). Below it the API returns `ready: false`, the count and **no number**; nothing is estimated and volatility is not annualised. `GET /api/calendar?month=YYYY-MM` lists PSX notices of held companies by their PUBLICATION date. `/api/stock/{symbol}/chart` now also returns `candles` (only days with a real saved open, high and low, dropping rows that break high >= max(open, close) >= min(open, close) >= low; never repaired) with the reason when there are too few. `sensitivity` (low/normal/high) is accepted by `/api/briefing/today` and `/api/ask` as well as the earlier endpoints; the briefing fingerprint includes it, the stored briefing is only the Normal one, and `BRIEFING_VERSION` is 3. CORS accepts several comma-separated origins (`FRONTEND_ORIGIN`).
   - Frontend: Portfolio has three views as links (`/portfolio`, `?view=relationships`, `?view=notices`). Heatmap: HTML ARIA grid, one tab stop, arrow keys, value printed in every cell, teal/grey/magenta diverging scale (its own pair, so correlation is never confused with the blue/orange gain/loss colours), hatched "n/60" cells for pairs still collecting, table twin, summary, legend. Scatter: direct labels placed so none overlap, keyboard (left/right by swing, up/down by change), table twin, period stated, no quadrants. Calendar: month grid (desktop), list (phone, and a List button), arrow keys, "what the dates mean" note. Hear trend (`lib/sonify.ts`, Web Audio, no library): 220 to 880 Hz over about 3 s, at most 30 notes, panned left to right, a start tick, triangle (ended higher) or sine (ended lower) timbre; only on a press; one sound at a time; the briefing, spoken answers and the microphone stop it, and starting it pauses the briefing and answers; released on stop, end, unmount and route change; position marker follows the note; the trend is also described in words. Settings: text size 100/115/130, high contrast, motion (device/reduced), sensitivity (sent with Home, briefing and Ask), chart style, Hear trend on/off, Install card, **Reset settings** with a confirm dialog; stored in `localStorage` through safe helpers (memory fallback if storage is blocked), including the existing theme, shortcuts and last-visit values. PWA: manifest, original icons (192, 512, maskable), `sw.js` written at build time from `sw-template.js` (versioned shell cache, network-only API, navigation fallback to the saved shell then `offline.html`, waits for "Reload to update"), registered only in production builds.
   - Differences from the plan: (1) **No annualising**: the scatter's volatility is the typical daily swing over the saved window, because a short sample stretched to a year would look more certain than it is. (2) Correlation is over the last 90 daily changes (not 90 calendar days) with the 60 minimum, and pairs need identical dates in both series. (3) The calendar is a **notices** calendar: PSX gives the publication date, not the meeting date (§4 phase 4a), so it never claims an event date. (4) The sensitivity setting is wired end to end, but the unusual-move rule still waits for 60 saved days (phase 4b), so changing it does not yet change the lists; Settings says so. (5) Candlesticks need real saved open/high/low, which this app does not collect itself (it saves closes only), so with the history source off they are unavailable and say so; they are tested with synthetic data in TEST seeds only. (6) The Shariah badge is worded "KMI-30 index member" with an explanation that it is an index fact, not a ruling; non-members show nothing. (7) The service worker keeps only the app shell: the API is never cached, so offline there are no prices (an offline notice says so), which is a deliberate difference from "works offline". (8) The two new Portfolio views and the new Settings cards do not add a block to Home (still 4). (9) While offline the saved app shell answers every address, so `offline.html` is only the last resort (shell missing); the offline notice in the app is what people normally see, and it replaces the "start the data service" card, which would be wrong advice then. (10) Two bugs found only by the production-build tests and fixed: a saved script missed the cache when the server sent `Vary: Origin` (so lazily loaded pages failed offline), and the first service-worker template filled its placeholders in a comment instead of the code.
   - Tests: backend `tests/test_phase8.py`; Vitest `phase8lib`, `phase8ui`, `pwa`, plus a mic/answer takeover test in `ask.test.tsx`; Playwright projects `main` (short seed), `long` (100 SYNTHETIC days and synthetic OHLC for OGDC in `backend/tests/e2e_seed.py`, TEST DATA ONLY, API 8011) and `prod` (a production build on 5185, the only place a service worker runs). Screenshots: `frontend/e2e/screenshots/phase8/`.
   - Not verifiable here: real Chrome/Edge audio output and the real Web Audio panning (tested with a recording fake), the browser's install prompt, and an update across two real deployments (tested by serving the same worker with another version string).
9. ✅ **Accessibility + evaluation** (done 2026-12-03). axe-core in Playwright, keyboard-only tests, Lighthouse, study mode with event logging and CSV export, an in-app SUS questionnaire, `docs/accessibility.md`, `docs/demo.md` and `docs/design-rationale.md`.
   - Automated checks (numbers are in `docs/accessibility.md`): `e2e/a11y.spec.ts` and `e2e/a11y.long.spec.ts` run axe-core (WCAG 2.0/2.1/2.2 A and AA plus best practices; no rule disabled, nothing excluded) on 40 states (short seed) and 11 states (long seed, drawn charts) in six conditions (desktop light, dark, high contrast light and dark, phone light and dark), after animations have finished. `e2e/keyboard.spec.ts` is keyboard-only: skip link, a Tab walk on nine routes (name, visible focus, not under the sticky header or dock, order, no trap), dialogs trap and return focus, charts and grids, route changes, headings and landmarks, and the whole core task. `e2e/reflow.spec.ts` checks 320 px and 200% zoom reflow, clipped text at 130% on phones, and 44 px targets. `npm run lighthouse` (frontend) builds production, uses its own ports (8020, 5190) and database, and reports medians.
   - App changes made because the audits found them: popovers and treemap tiles and calendar cells now have accessible names that start with their visible words (WCAG 2.5.3) and popovers are named; empty states use an `h2`; a route announcer (`RouteAnnouncer`) announces the new title and moves focus to the page heading after every navigation; the sticky header's real height is published as `--header-h` so focused items scroll clear of it; the offline error says the device is offline (not that the service is stopped); the "new version" reload button is replaced by a note while offline; scrolling tables are focusable named regions; company names wrap instead of being cut off on a phone; wrapping at 320 px with 130% text; the command palette returns focus when closed; and a mobile layout shift (CLS 0.9 on Portfolio and Stock) was removed by keeping the page area at least one screen tall, which took Lighthouse mobile performance from 73 and 76 to 98 and 99.
   - Study mode (`/study`, opened from Settings, off until a session starts): consent, participant code (a code such as P01, never a name), room condition and task order, seven tasks (today's change, what needs attention, why a stock moved, add a holding, hear the briefing, ask about a holding, find a notice) with start, done, give up, time, the Single Ease Question (1 to 7) and a count of mistakes. A "Study running" bar with Stop sits in the sticky header (not a Home block). Only coarse events are kept: page view (route pattern, never a symbol), control id, voice/keyboard/pointer, task start and end. Never holdings, amounts, symbols, question text, transcripts or audio. Data is in the browser's localStorage (bounded to 4000 events; falls back to memory with a visible "will be lost" message), nothing is sent. CSV export with fixed documented columns, quoting and formula-injection protection; delete-all with confirmation. The SUS questionnaire has the ten standard statements, 1 to 5, no default, named missing answers and the standard scoring (unit tests with hand-worked values), and its score is in the CSV.
   - Differences from the plan: (1) NASA-TLX is not in the app (the study plan in `docs/design-rationale.md` says to use paper). (2) The condition is "quiet or background noise" and the order is "listed or reversed"; PLAN gave no other conditions. (3) Optimistic UI on holdings changes and a "recently viewed" list (listed in section 5b) were never built; the rationale says so. (4) `lighthouse` and `@axe-core/playwright` were added as dev dependencies. (5) The study page is a route that is not in the navigation, so Home keeps its four blocks and the navigation keeps four items.
   - Not verifiable here: a real screen reader (NVDA checklist in `docs/accessibility.md` is for the student), real microphone and voices, real participants (no study has been run and no result is claimed anywhere).
10. **Graphics: 3D "market terrain" (committed in the proposal, §9).** Three.js (WebGL): sectors form regions, block height = company size (market value), colour = today's change on the same blue/orange scale with ▲/▼ labels. Orbit and zoom by mouse, keyboard and (phase 11) gestures. A text summary and table twin for screen readers, reduced-motion support (no auto-rotation), and the 2D treemap as the fallback when WebGL is missing. Shows graphics-course concepts: scene graph, camera, lighting, picking (raycasting), and a small custom shader. Lazy-loaded, so Three.js does not slow the rest of the app.
11. ✅ **Camera gestures (done 2026-12-06, branch `proposal-features`).** `lib/gestures/engine.ts` (pure: hold 600 ms still before a pose counts, 1.2 s cooldown, confidence ≥ 0.6, swipe = ≥ 20% of the width within 450 ms, 3+ frames, mostly sideways; user's own left/right), `lib/gestures/camera.ts` (getUserMedia + MediaPipe GestureRecognizer loaded on first use, 15 frames/s, GPU then CPU, released on stop / hidden tab / error; a `TestSource` for Playwright), `components/gestures/*` (provider above the router, header chip with mirrored preview + hold ring + Stop, Settings card with gesture table and privacy text, Ctrl K entry). Open palm = play/pause; swipe = next/previous section while the briefing is open, otherwise next/previous page; thumbs up = press the focused button; point up = Ask, and on a stock page "tell me about this one" (fusion). Each action: ring + two-note tone + toast; study mode logs `gesture` events. Self-hosted files: `scripts/copy-mediapipe.mjs` (predev/prebuild) copies the WASM from the npm package and downloads the model once into git-ignored `public/mediapipe/`. Smoke-tested with Chromium's fake camera: on in about 2 s, only localhost contacted, camera released on Stop. Differences from the plan: the camera switch is not remembered between visits (privacy: it never starts by itself); gesture calibration moves to phase 13. Not verifiable here: real hands under real light (the student checks with a webcam). Tests: `src/test/gestureEngine.test.ts`, `e2e/gestures.spec.ts` (synthetic frames, plus axe on the camera-on state).
    **11b (done 2026-12-21):** swipes follow the palm and bridge up to 250 ms of lost frames (18% of the width within 500 ms), and the hand coming back is ignored for 1.5 s; scrolling is a fast change of hand shape (fist that opens within 350 ms = down, open hand that closes = up; each shape seen in 2 frames; a slow change does nothing; replaced the first try, a vertical palm swipe, which the student found unreliable because raising and lowering an arm look the same), so the open-palm hold became 1 s; `lib/gestures/pointer.ts` points at any control on any page and inside dialogs (0.8 s to select, thumbs up presses; Ask by pointing at empty space for 1.3 s, not on Portfolio); `GestureRules.tsx` shows the rules with the camera. Scrolling has no toast: the moving page is the feedback. Tests: `src/test/gestureSwipe.test.ts`.
12. ✅ **Look and feel: ASCII art (done 2026-12-06, branch `proposal-features`).** The student pointed to "ascii-magic-art": that is ascii-magic.com, a closed web tool that exports only images and video, so its look is rebuilt as real text instead. `lib/ascii/render.ts` turns any picture (canvas pixels) into ASCII text (brightness → character ramp, cells twice as tall as wide); `lib/ascii/hero.ts` draws a made-up rising candlestick shape and renders it live for the first-run intro; `scripts/make-ascii.mjs` runs figlet (MIT, dev dependency) at build time and writes `lib/ascii/lettering.ts` (sidebar wordmark in Calvin S, "404" in ANSI Shadow, "offline", "that's all"), so the browser downloads no font library; `lib/ascii/scenes.ts` holds six small hand-drawn scenes (calm sea for "nothing unusual", calendar, newspaper, empty box, wandering chart line for 404, unplugged cable). `components/ascii/AsciiArt.tsx`: `aria-hidden` art with an optional screen-reader label, font size fitted to the container (no sideways scrolling), line height 1 for block/box characters, theme colours, a 700 ms character reveal once (none with reduced motion). Used in: sidebar brand, first-run intro, every empty state, Needs attention's "Nothing unusual", 404, the offline page, the end of the briefing (peak-end). Never inside a chart or next to a number. Buttons already had press feedback (scale 0.97, 120 ms). Tests: `asciiRender.test.ts`, `asciiArt.test.tsx` (incl. lettering == figlet output).
13a. ✅ **Front door and a personal dashboard (done 2026-12-09, branch `proposal-features`).** `/welcome` (lazy, outside the app shell): hero with a still accent-colour mesh, today's real KSE-100 figures from SQLite, the PSX constellation scene (Pause), six feature cards and three steps revealed once on scroll (none with reduced motion), and the disclaimer. First visits are redirected there (`components/RequireWelcome.tsx`, using the existing first-run flag) and come back to the page they asked for; returning users never see it unless they open "About this app" (sidebar, Ctrl K). "Get started" opens the first-run dialog, now also "Make it yours": an optional name for the greeting (letters only, kept in the browser, `lib/profile.ts`), theme, background, art and start-up mode, voice. Home greets by Karachi time of day ("Good evening, Aimen") and uses a bento layout. Backgrounds (`components/Backdrop.tsx`, `components/BackgroundPicker.tsx`): plain, four soft colour fields that drift slowly, three animated ascii-magic-art wallpapers, or the user's own photo (shrunk to 1600 px, re-encoded, kept in IndexedDB, never uploaded); always behind opaque cards with a dimming layer (stronger in light mode); still on phones and with reduced motion; "Pause background" in the sidebar (WCAG 2.2.2). No password login: the app runs locally with one portfolio, so it would protect nothing and add a step every visit (decided with the student). Tests: `src/test/welcome.test.tsx`, `e2e/welcome.spec.ts` (axe in four variants, screenshots in `e2e/screenshots/welcome/`).
13b. ✅ **The whole market and the portfolio's year (done 2026-12-09).** Backend `services/market_view.py` (SQLite only): `GET /api/market/sectors` (every sector's move today weighted by company market value; companies without a known value count in the up/down tally but not in the average; "best/worst sector" needs at least 3 companies), `/api/market/movers` (KSE-100 members by % move and by index points), `/api/market/breadth?days=` (per saved trading day, shares that closed higher/lower than the trading day before; a share counts only with a close on both days), `/api/history/portfolio/calendar` (daily % move of today's holdings priced at past closes, only lots held on both days, so buying more is never a "gain"; months compounded; best/worst day; longest rise counted on back-to-back trading days). New templates are in `insights.TEMPLATES` (banned-word and no-digit tests apply). Frontend: a fifth nav item **Market** (`pages/Market.tsx`): a drill-down sector treemap (overview → sector → company, arrow keys, Enter, Esc, Back button, table twin), the movers lists, a breadth chart (blue above / orange below the half line, keyboard readout, table twin). Portfolio gets a **Your year** view (`components/portfolio/YearCalendar.tsx`): a 53-week Monday–Friday calendar heatmap with ▲/▼ readout, arrow keys (Left/Right a week, Up/Down a day), the facts in words, and a monthly table. Checked on real data: best day 8 Apr (+9.75%) and worst 2 Mar (−9.91%) match the KSE-100's own +9.32% / −9.57% those days. Tests: `tests/test_market_view.py`, `src/test/market.test.ts`, `e2e/market.spec.ts`.
10. ✅ **3D market terrain (done 2026-12-09).** On the Market page, lazy-loaded with `three` in its own chunk. `GET /api/market/terrain` lists companies with a known market value by sector. `components/terrain/MarketTerrain.tsx`: sectors laid out by the existing treemap code, one InstancedMesh (one draw call for ~700 blocks), height = √(market value), colour = the app's blue/orange scale; a custom GLSL block shader (diffuse light, darker foot, rim light) and a procedural ground grid (fwidth lines, distance fade); OrbitControls; raycast picking; render on demand (no idle loop). Keyboard: arrows select (nearest block in that direction, reusing the treemap's `nextTile`), Shift+arrows turn and zoom, +/− zoom, Enter opens the company; a camera-gesture swipe turns the view on this page. Reduced motion: no fly-in. Without WebGL a note points to the flat heatmap. Text summary in the accessible name, live announcement of the selection, and a table of the 30 largest companies.
13. **Personalized Home and graphics.** Explicit depth controls for daily contribution analytics and optional procedural ASCII backgrounds. See docs/product-review.md for subsequent phases.

15. **Adaptive and predictive interface.** Opt-in under Settings ? Personalization. The browser keeps the most recent ten categories per interaction group. A strict majority with at least three matches promotes an Ask shortcut, breaks ties between equally scored alerts, or suggests briefing time, shorter playback or voice mode. Settings explains the patterns and allows reset or deletion. No changes to financial scoring. Gesture calibration and emotion recognition remain outside this phase.

16. **Launch screen.** Supersedes 13a's first-visit-only routing. A fresh tab at the root and installed launches show About. Open my portfolio enters Home. A static pixel waterfront and keyboard-accessible background toggle keep the screen still and the preference local.

17. **Advanced Home statistics.** The existing impact area adds unrealized change since purchase, largest sector weight, effective holdings, historical daily volatility and percentage leaders in Advanced mode. Reuse the portfolio calculations in ?4 and ?4b, including the anomaly window and minimum. Keep ties and omit comparisons when data is incomplete.

18. **Anonymous portfolio isolation.** Optional PUBLIC_PORTFOLIOS mode on HTTPS. Browser credentials are opaque, expire after 90 days and isolate lots, history, reports, health and cache access. Local mode preserves the original portfolio and existing database. Shared quote collection remains scheduler-only.
19. **Public hosting preparation.** Explain the browser boundary and retention, provide permanent deletion, bound workloads and verify isolation in real browsers before exposing a site.
20. **Desktop distribution.** Package a Windows launch experience with the local backend.
21. **Mobile distribution.** Prepare an Android client for the hosted site. The production hostname is supplied by the student.

22. **Device-first upload and visual refresh.** Browser storage owns the portfolio. Python uses request-only temporary lots with shared market data. Allow CSV backup, import, manual entry and sample exploration without setup. Keep the landing hierarchy and use a decorative motion study with a reduced-motion alternative on Welcome and Portfolio.

## 9. Open questions for the student
- **History source: decided 2026-12-05.** `HISTORY_SOURCE=psx_file` (default): PSX's public daily market summary download, `https://dps.psx.com.pk/download/mkt_summary/YYYY-MM-DD.Z` (a ZIP with one `closing11.lis` text file: `day|symbol|sector|name|open|high|low|close|volume|previous close` for every share that traded). A plain GET with the app's honest User-Agent, no token, no spoofing; checked 2026-12-05 for 4 Dec 2026 and 4 Dec 2025. Job `fill_history` (every 30 min and at startup) reads missing trading days newest first, up to 120 per run, 2 s apart, and remembers holidays (no file) so they are not asked again. psxdata stays opt-in (`HISTORY_SOURCE=psxdata`) and is not used.
- The file has **no KSE-100 level**. The index keeps the levels the app saves itself (derived/estimated after each close, see `storage.save_daily_closes`); days the app was off have no index point. Optional later: an EODHD free key for the index only.
- **Phase 4b (history-based rules) is now unblocked**: unusual move (z-score), streaks, trend, beta, unusual portfolio day.
- Deadlines for each course? Solo or team?
- Phase order agreed 2026-12-06, on branch `proposal-features`: 4b, 11 gestures, 12 look and feel, 13 evolving interface, 10 3D terrain. Merge into `main` after each phase passes §8.
- Instructor approval for the dual submission.
- Email Capital Stake about academic API access? (Optional, would strengthen the "real API" requirement.)
