import { onDevice, readPortfolio, storePortfolio } from './devicePortfolio'
import { getAppSettings } from '@/lib/appSettings'

/** Thin client for the backend. The UI only ever talks to our own service; the backend's scheduler does the fetching. */

export const API_URL: string = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

export interface JobInfo {
  last_started: string
  last_finished: string | null
  last_ok: boolean
  message: string
  last_success: string | null
}

export interface Health {
  status: 'ok' | 'stale' | 'empty'
  server_time_pkt: string
  market_open: boolean
  last_session_end: string | null
  quotes: {
    count: number
    latest_fetched_at: string | null
    age_seconds: number | null
    latest_market_time: string | null
  }
  history: { source: string; benchmark_days: number; holdings_missing_history: string[] }
  holdings: number
  jobs: Record<string, JobInfo>
}

/** One purchase ("lot") with its current value. All the arithmetic is done by the backend. */
export interface Lot {
  id: number
  symbol: string
  name: string
  sector: string | null
  shariah_compliant: boolean
  shares: number
  buy_price: number
  buy_date: string
  is_sample: boolean
  price_basis: 'user' | 'history' | 'year_change'
  cost: number
  price: number | null
  change: number | null
  change_pct: number | null
  value: number | null
  day_change: number | null
  pl: number | null
  pl_pct: number | null
}

export interface Totals {
  lots: number
  stocks: number
  value: number | null
  cost: number | null
  pl: number | null
  pl_pct: number | null
  day_change: number | null
  day_change_pct: number | null
  missing_quotes: number
}

export interface Portfolio {
  public_portfolios?: boolean
  holdings: Lot[]
  totals: Totals
  has_sample: boolean
  /** The trading day the saved prices belong to (older than today after a holiday or when fetching was off). */
  session_date?: string | null
}

export interface SymbolResult {
  symbol: string
  name: string
  sector: string | null
  shariah_compliant: boolean
  price: number | null
  change_pct: number | null
}

export interface LotInput {
  symbol: string
  shares: number
  buy_price: number
  buy_date: string
}

export interface ImportRow {
  line: number
  symbol: string
  shares: number | null
  buy_price: number | null
  buy_date: string | null
  errors: string[]
}

export interface ImportResult {
  rows: ImportRow[]
  valid: number
  invalid: number
  imported: number
}

// ---- analytics (Phase 4a endpoints)
export interface Insight {
  id: string
  scope: 'market' | 'portfolio' | 'holding'
  subject: string | null
  severity: 'attention' | 'info' | 'context'
  score: number
  facts: Record<string, unknown>
  template_key: string
  how_we_know: string
  text: string
  category: string
}

export interface AttentionItem extends Insight {
  also: { id: string; category: string; text: string; how_we_know: string; facts: Record<string, unknown> }[]
}

export interface Notice {
  symbol: string
  label: string
  date: string
  text: string
  title: string
  url: string | null
}

export interface RecentPattern {
  start: string
  end: string
  short: number
  long: number
  short_pct: number
  long_pct: number | null
  peak_pct: number | null
  up: number | null
  recent_sd: number | null
  prior_sd: number | null
  unusual: number | null
  baseline: number
  threshold: number
  explanation: string
}

export interface Overview {
  position_key?: string
  session_date: string | null
  has_holdings: boolean
  kpis: {
    value: number | null
    cost: number | null
    day_change: number | null
    day_change_pct: number | null
    pl: number | null
    pl_pct: number | null
    index_change_pct: number | null
    vs_market_gap_pts: number | null
    missing_quotes: number | null
    has_sample: boolean
  }
  advanced?: {
    pl: number
    pl_pct: number | null
    effective: number
    count: number
    sectors: string[]
    sector_pct: number
    rise: { symbols: string[]; move: number } | null
    fall: { symbols: string[]; move: number } | null
    moves_complete: boolean
    swing: number | null
    days: number | null
    minimum: number
  } | null
  impact?: {
    stocks: {label: string; amount: number; shares: number; move: number | null; weight: number; pattern?: RecentPattern | null}[]
    sectors: {label: string; amount: number}[]
    partial: boolean
    preview: number
  }
  portfolio_insights: Insight[]
  needs_attention: {
    items: AttentionItem[]
    message: string | null
    coverage: { checks_run: string[]; checks_waiting_for_history: string[]; note: string }
  }
  upcoming: { items: Notice[]; kind: string; note: string }
}

export interface MarketState {
  available: boolean
  points_change?: number
  change_pct?: number | null
  direction?: 'up' | 'down' | 'flat'
  count?: number
  advancers?: number
  decliners?: number
}

export interface MarketReport {
  session_date: string | null
  state: MarketState
  insights: Insight[]
}

export interface Position {
  symbol: string
  name: string
  sector: string
  shares: number
  cost: number
  value: number
  day_change: number | null
  pl: number
  pl_pct: number | null
  price: number
  change_pct: number | null
  weight_pct: number
  is_sample: boolean
}

export interface InsightsReport {
  session_date: string | null
  portfolio: {
    state: { available: boolean; positions?: Position[]; sectors?: { sector: string; value: number; weight_pct: number }[] }
    insights: Insight[]
  }
  holdings: Record<string, Insight[]>
}

export interface SeriesPoint {
  date: string
  close: number
  source: string
}

export interface PortfolioHistory {
  days: number
  points: { date: string; value: number }[]
  stocks: number
  days_saved: number
  skipped_days: number
}

export interface Since {
  comparable: boolean
  previous_value: number
  value: number | null
  change: number | null
  change_pct: number | null
}

export interface BriefingSentence {
  id: string
  section: 'market' | 'portfolio' | 'attention'
  /** Shown on screen. */
  text: string
  /** Read aloud: same numbers, spelled out ("up 0.35 percent", "K S E 100"). */
  speech: string
  key: string
}
export interface BriefingSection {
  id: BriefingSentence['section']
  title: string
  /** Index of the section's first sentence, and how many it has. */
  first: number
  count: number
}
/** The briefing's language: English, or Urdu (built by the backend's own Urdu wording, same numbers). */
export type BriefingLang = 'en' | 'ur'
export interface Briefing {
  /** Which language the sentences are in. Older servers leave it out, which means English. */
  lang?: BriefingLang
  date: string
  length: 'short' | 'standard' | 'detailed'
  generated_at: string
  session_date: string | null
  data: { state: 'none' | 'live' | 'closed'; as_of: string | null; as_of_pkt: string | null; age_minutes: number | null; market_open: boolean; stale: boolean }
  checks_off: boolean
  sections: BriefingSection[]
  sentences: BriefingSentence[]
  word_count: number
  estimated_seconds: number
  disclaimer: string
  source: 'stored' | 'built'
}

// ---- Ask (phase 7)
export interface AskSentence {
  id: string
  text: string
  /** Read aloud: same numbers as `text`, spelled out. */
  speech: string
  key: string
}
export interface AskCandidate {
  symbol: string
  name: string
  sector: string | null
}
export interface AskItem {
  kind: 'news' | 'notice'
  symbol?: string
  source?: string
  date: string
  title: string
  url: string | null
}
export interface AskReply {
  intent: string
  sentences: AskSentence[]
  link: { to: string; label: string } | null
  follow_ups: { label: string; q: string; symbol?: string }[]
  symbol: string | null
  candidates: AskCandidate[]
  items: AskItem[]
  data: { state?: string; stale?: boolean; market_open?: boolean; as_of_pkt?: string | null; total_candidates?: number } | null
  disclaimer: string
}
export interface AskInput {
  q: string
  /** A company the user already picked from the candidates. */
  symbol?: string
  /** The stock page in view, for "tell me about this one". */
  context_symbol?: string
}

// ---- Stock page (phase 7)
export interface NewsItem {
  symbol: string
  source: string
  date: string
  published_at: string
  title: string
  url: string
}
export interface Fundamental {
  key: string
  label: string
  value: number | null
  unit: string | null
  explain: string
}
export interface StockView {
  symbol: string
  name: string | null
  sector: string | null
  shariah_compliant: boolean
  in_kse100: boolean
  quote: {
    price: number
    change: number | null
    change_pct: number | null
    ldcp: number | null
    volume: number | null
    circuit_low: number | null
    circuit_high: number | null
    ex_dividend: number
    fetched_at: string
    source: string
    as_of: string | null
  }
  fundamentals: Fundamental[]
  attribution: {
    stock_pct: number
    market_pct: number
    sector_pct: number | null
    specific_pct: number
    sector: string | null
    peers_used: number
    how_we_know: string
  } | null
  announcements: { date: string; title: string; url: string | null; label: string }[]
  insights: Insight[]
  position: Position | null
  history: { days: number; last_date: string | null; needed: number; usable: boolean; reason: string }
  news: NewsItem[]
}
export interface RangeInfo {
  days: number
  saved: number
  enabled: boolean
  why: string | null
}
export type RangeKey = '1M' | '3M' | '6M' | '1Y'
export interface ChartPoint {
  date: string
  close: number
  index_close: number | null
  /** The stock and the KSE-100 rebased to 100 on the first shared day. */
  stock: number
  index: number | null
}
export interface StockChart {
  symbol: string
  range: RangeKey
  ranges: Record<RangeKey, RangeInfo>
  points: ChartPoint[]
  saved_in_range: number
  available: boolean
  reason: string | null
  index_missing: boolean
  /** Days drawn for the stock that have no saved KSE-100 level: the index line has a gap there. */
  index_gaps?: number
  index_estimated: boolean
  earliest_saved: string | null
  saved_total: number
  needed: number
  base_date: string | null
  /** Days with a REAL saved open, high and low. Empty when the app only has closing prices. */
  candles: Candle[]
  candles_available: boolean
  candles_reason: string | null
  candles_skipped: number
}
export interface Candle {
  date: string
  open: number
  high: number
  low: number
  close: number
}

// ---- Phase 8: relationships between holdings, and the notices calendar
export interface RelationCell {
  a: string
  b: string
  /** null until at least `min_required` paired daily changes exist: then NO number is shown. */
  r: number | null
  n: number | null
  ready: boolean
  self: boolean
  from?: string | null
  to?: string | null
  note?: string
}
export interface RelationPoint {
  symbol: string
  name: string
  n: number
  ready: boolean
  volatility_pct?: number
  return_pct?: number
  from?: string
  to?: string
  estimated?: boolean
}
export interface Relations {
  asof: string
  min_required: number
  window: number
  heatmap: {
    state: 'need_two' | 'collecting' | 'partial' | 'ok'
    labels: string[]
    matrix: RelationCell[][]
    min_required: number
    best_n: number
    pairs_ready: number
    pairs_total: number
    summary: string | null
    strongest: { a: string; b: string; r: number; words: string } | null
  }
  scatter: {
    state: 'empty' | 'collecting' | 'partial' | 'ok'
    points: RelationPoint[]
    pending: RelationPoint[]
    benchmark: RelationPoint | null
    min_required: number
    best_n: number
    summary: string | null
  }
  explain: { correlation: string; volatility: string; period: string }
}
export interface CalendarNotice {
  symbol: string
  name: string
  date: string
  title: string
  url: string | null
  label: 'results' | 'board_meeting' | 'dividend' | 'other'
}
export interface NoticeCalendar {
  month: string
  first: string
  last: string
  items: CalendarNotice[]
  held_count: number
  saved_total: number
  earliest: string | null
  latest: string | null
  note: string
}

export class ApiError extends Error {
  /** Per-field messages from the backend, for showing next to form inputs. */
  fields: Record<string, string>
  /** A machine-readable reason when the backend gives one: "unknown_symbol", "no_price". */
  code?: string
  constructor(message: string, fields: Record<string, string> = {}, code?: string) {
    super(message)
    this.fields = fields
    this.code = code
  }
}

/** Fired after anything that changes holdings, so every screen showing them reloads. */
export const HOLDINGS_CHANGED = 'holdings-changed'

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; signal?: AbortSignal; changesHoldings?: boolean } = {},
): Promise<T> {
  const { method = 'GET', body, signal, changesHoldings = method !== 'GET' } = init
  const personal = onDevice && !/^\/api\/(market|symbols|history\?)/.test(path)
  const snapshot = personal ? await readPortfolio() : null
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, snapshot ? {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json', 'X-Portfolio-Method': method },
      body: JSON.stringify({ ...Object(body), deviceLots: snapshot.rows }),
    } : {
      method,
      credentials: 'include',
      signal,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    // A device with no connection is a different problem from a stopped service: say which one it is.
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new ApiError('Could not reach the data service because this device is offline. Connect to the internet, then try again.')
    }
    throw new ApiError('Could not reach the data service. Check that it is running, then try again.')
  }
  if (!res.ok) {
    const detail = ((await res.json().catch(() => null)) as { detail?: unknown } | null)?.detail
    if (typeof detail === 'string') throw new ApiError(detail)
    if (detail && typeof detail === 'object' && 'message' in detail) {
      const d = detail as { message: string; errors?: Record<string, string>; code?: string }
      throw new ApiError(d.message, d.errors, d.code)
    }
    throw new ApiError(`The data service answered with an error (HTTP ${res.status}).`)
  }
  const data = (await res.json()) as T
  if (changesHoldings && snapshot) {
    const rows = (data as {deviceLots?: Parameters<typeof storePortfolio>[1]}).deviceLots
    if (!Array.isArray(rows)) throw new ApiError('Update the data service before saving your portfolio.')
    await storePortfolio(snapshot.version, rows)
  }
  if (changesHoldings) window.dispatchEvent(new Event(HOLDINGS_CHANGED))
  return data
}

/** The needs-attention sensitivity chosen in Settings, sent with every request that depends on it (Home, briefing, Ask). */
const sens = () => getAppSettings().sensitivity

export const getOverview = (signal?: AbortSignal) => request<Overview>(`/api/overview?sensitivity=${sens()}`, { signal })
export const getMarket = (signal?: AbortSignal) => request<MarketReport>('/api/market', { signal })
export const getInsights = (signal?: AbortSignal) => request<InsightsReport>(`/api/insights?sensitivity=${sens()}`, { signal })
export const getPortfolioHistory = (days = 30, signal?: AbortSignal) =>
  request<PortfolioHistory>(`/api/history/portfolio?days=${days}`, { signal })
export const getHistory = (symbols: string[], days = 30, signal?: AbortSignal) =>
  request<{ days: number; series: Record<string, SeriesPoint[]> }>(
    `/api/history?symbols=${encodeURIComponent(symbols.join(','))}&days=${days}`, { signal })
export const getSince = (previousValue: number, previousCost: number, signal?: AbortSignal) =>
  request<Since>('/api/overview/since', {
    method: 'POST', body: { previous_value: previousValue, previous_cost: previousCost }, changesHoldings: false, signal,
  })
export const getBriefing = (length: Briefing['length'], lang: BriefingLang = 'en', signal?: AbortSignal) =>
  request<Briefing>(`/api/briefing/today?length=${length}&sensitivity=${sens()}&lang=${lang}`, { signal })
export const askQuestion = (input: AskInput, signal?: AbortSignal) =>
  request<AskReply>('/api/ask', { method: 'POST', body: { ...input, sensitivity: sens() }, signal, changesHoldings: false })
export const getStock = (symbol: string, signal?: AbortSignal) => request<StockView>(`/api/stock/${encodeURIComponent(symbol)}?sensitivity=${sens()}`, { signal })
export const getStockChart = (symbol: string, range: RangeKey, signal?: AbortSignal) =>
  request<StockChart>(`/api/stock/${encodeURIComponent(symbol)}/chart?range=${range}`, { signal })
export const getRelations = (signal?: AbortSignal) => request<Relations>('/api/analysis/relations', { signal })
export const getCalendar = (month: string, signal?: AbortSignal) => request<NoticeCalendar>(`/api/calendar?month=${month}`, { signal })
export const getHealth = (signal?: AbortSignal) => request<Health>('/health', { signal })
export const getHoldings = () => request<Portfolio>('/api/holdings')
export const searchSymbols = (q: string, signal?: AbortSignal) =>
  request<{ results: SymbolResult[] }>(`/api/symbols?q=${encodeURIComponent(q)}&limit=8`, { signal }).then((r) => r.results)
export const addLot = (lot: LotInput) => request<{ id: number }>('/api/holdings', { method: 'POST', body: lot })
export const updateLot = (id: number, lot: LotInput) => request<{ id: number }>(`/api/holdings/${id}`, { method: 'PUT', body: lot })
export const erasePortfolio = () => readPortfolio().then(s => storePortfolio(s.version, []))
export const deleteLot = (id: number) => request<unknown>(`/api/holdings/${id}`, { method: 'DELETE' })
export const restoreLot = (id: number) => request<unknown>(`/api/holdings/${id}/restore`, { method: 'POST' })
export async function restoreSample(ids: number[]) {
  if (!onDevice) return Promise.all(ids.map(restoreLot))
  // Restore the entire batch in one transaction. Parallel single-row saves can overwrite one another.
  const snapshot = await readPortfolio()
  const selected = new Set(ids)
  const rows = snapshot.rows.filter(row => row.is_sample && row.deleted && selected.has(row.id))
  if (rows.length !== selected.size) throw new ApiError('These sample entries are no longer available.')
  for (const row of rows) row.deleted = false
  if (snapshot.rows.filter(row => !row.deleted).length > 500) throw new ApiError('This portfolio already has too many entries to restore the sample.')
  await storePortfolio(snapshot.version, snapshot.rows)
  window.dispatchEvent(new Event(HOLDINGS_CHANGED))
}
export const importCsv = (csv: string, dryRun: boolean) =>
  request<ImportResult>('/api/holdings/import', { method: 'POST', body: { csv, dry_run: dryRun }, changesHoldings: !dryRun })
export const createSample = () => request<{ ids: number[] }>('/api/sample-portfolio', { method: 'POST' })
export const removeSample = () => request<{ removed: number }>('/api/sample-portfolio', { method: 'DELETE' })
export const TEMPLATE_URL = `${API_URL}/api/holdings/template.csv`

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Try again.')

export const getPortfolioCalendar = () => request<import('./market').PortfolioCalendar>('/api/history/portfolio/calendar')

export const getMarketSectors = (signal?: AbortSignal) => request<import('./market').MarketSectors>(`/api/market/sectors`, { signal })

export const getMarketMovers = (signal?: AbortSignal) => request<import('./market').MarketMovers>(`/api/market/movers`, { signal })

export const getMarketTerrain = (signal?: AbortSignal) => request<import('./market').MarketTerrain>(`/api/market/terrain`, { signal })

export const getMarketBreadth = (days: number, signal?: AbortSignal) => request<import('./market').MarketBreadth>(`/api/market/breadth?days=${days}`, { signal })
