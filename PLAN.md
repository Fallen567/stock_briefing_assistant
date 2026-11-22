# PSX Portfolio Briefing Assistant — Build Plan

> Status: planning complete, nothing built yet. Read `CLAUDE.md` for the hard rules.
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
1. **Manual entry** (MVP): symbol (autocomplete from KSE-100 + cached symbol list), shares, buy price, buy date.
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

### C. Portfolio rules (Briefing chunk 2: "Your portfolio")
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
- One accent color (blue) for primary actions only. Gain/loss uses a blue/orange diverging scale **plus** sign and ▲/▼.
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
| **Offer choice** | Same info by reading, listening or asking. Holdings by manual entry or CSV |
| **Prioritize content** | The most important info is first: value, today's move, what needs attention |
| **Add value** | Explains *why* things moved; brokerage apps don't |
| **Intelligent assistance, not manipulation (iHCAI)** | No buy/sell advice. No urgency dark patterns ("Act now!"), no red flashing. Attribution shows its working ("market part / sector part / stock part", "based on 60 trading days") so users can see *why* the system concluded something. Anomaly threshold is user-adjustable in Settings (user controls the algorithm's parameters) |

### Evaluation plan (built into the app)
- 5–8 participants, mapped to the 3 personas.
- Tasks (timed via `/events` study mode): (1) "How much did your portfolio change today?" (2) "Which holding needs attention and why?" (3) "Add 100 shares of HBL bought at Rs X." (4) "Play the briefing and tell me the market's direction." (5) "Using voice only, ask about one stock."
- Metrics: completion rate, time on task, error count, **SUS** after the session. **NASA-TLX** for the voice/audio tasks (multimodal workload). Robustness: repeat task 5 with background noise.
- Accessibility check: keyboard-only run-through, a screen reader pass (NVDA), axe-core automated audit (0 critical violations).

## 6. Data model (SQLite)

```
holdings(id, symbol, shares, buy_price, buy_date, created_at)
symbols(symbol PK, name, sector, in_kse100, shariah_compliant, updated_at)
quotes(symbol PK, price, change, change_pct, volume, ldcp, fetched_at)
price_history(symbol, date, open, high, low, close, volume, PK(symbol,date))   -- includes KSE100
fundamentals(symbol PK, pe, eps, market_cap, free_float, wk52_low, wk52_high, dividend_yield, fetched_at)
announcements(id, symbol, date, title, url, kind)   -- kind: results|dividend|board_meeting|other
news(id, symbol NULL, published_at, title, source, url)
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

1. **Data spike (do first, ~1 day).** Parse the company page and the KSE-100 page into dicts (save HTML as test fixtures). Test `psxdata` and `POST /historical` for history. Decide the history source. *Gate: 60 days of OGDC + KSE100 closes in SQLite.*
2. Scaffold backend + frontend, SQLite schema, cache, scheduler skeleton.
3. Holdings CRUD + CSV import + entry UI.
4. Analytics module + unit tests on fixtures.
5. Home dashboard (KPI tiles, needs-attention, treemap).
6. Briefing generator (templates) + TTS player.
7. Stock detail page + attribution + news/announcements.
8. Should-haves: voice queries (small intent grammar: "how's {stock}", "what's my portfolio", "anything unusual"), earnings calendar, correlation heatmap.
9. Accessibility pass, event logging, study mode.
10. Stretch: sonification, Three.js "market terrain", Urdu briefing voice, Shariah (KMI-30) badge, US market via Finnhub.

## 9. Open questions for the student
- Deadlines for each course? Solo or team?
- Is OpenGL/WebGL formally required for HCI? (It decides whether phase 10's 3D view moves up.)
- Instructor approval for the dual submission.
- Email Capital Stake about academic API access? (Optional, would strengthen the "real API" requirement.)
