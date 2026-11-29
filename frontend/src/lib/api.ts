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
  holdings: Lot[]
  totals: Totals
  has_sample: boolean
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

export class ApiError extends Error {
  /** Per-field messages from the backend, for showing next to form inputs. */
  fields: Record<string, string>
  constructor(message: string, fields: Record<string, string> = {}) {
    super(message)
    this.fields = fields
  }
}

/** Fired after anything that changes holdings, so every screen showing them reloads. */
export const HOLDINGS_CHANGED = 'holdings-changed'

async function request<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const { method = 'GET', body, signal } = init
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      signal,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new ApiError('Could not reach the data service. Check that it is running, then try again.')
  }
  if (!res.ok) {
    const detail = ((await res.json().catch(() => null)) as { detail?: unknown } | null)?.detail
    if (typeof detail === 'string') throw new ApiError(detail)
    if (detail && typeof detail === 'object' && 'message' in detail) {
      const d = detail as { message: string; errors?: Record<string, string> }
      throw new ApiError(d.message, d.errors)
    }
    throw new ApiError(`The data service answered with an error (HTTP ${res.status}).`)
  }
  const data = (await res.json()) as T
  if (method !== 'GET') window.dispatchEvent(new Event(HOLDINGS_CHANGED))
  return data
}

export const getHealth = (signal?: AbortSignal) => request<Health>('/health', { signal })
export const getHoldings = () => request<Portfolio>('/api/holdings')
export const searchSymbols = (q: string, signal?: AbortSignal) =>
  request<{ results: SymbolResult[] }>(`/api/symbols?q=${encodeURIComponent(q)}&limit=8`, { signal }).then((r) => r.results)
export const addLot = (lot: LotInput) => request<{ id: number }>('/api/holdings', { method: 'POST', body: lot })
export const updateLot = (id: number, lot: LotInput) => request<{ id: number }>(`/api/holdings/${id}`, { method: 'PUT', body: lot })
export const deleteLot = (id: number) => request<unknown>(`/api/holdings/${id}`, { method: 'DELETE' })
export const restoreLot = (id: number) => request<unknown>(`/api/holdings/${id}/restore`, { method: 'POST' })
export const importCsv = (csv: string, dryRun: boolean) =>
  request<ImportResult>('/api/holdings/import', { method: 'POST', body: { csv, dry_run: dryRun } })
export const createSample = () => request<{ ids: number[] }>('/api/sample-portfolio', { method: 'POST' })
export const removeSample = () => request<{ removed: number }>('/api/sample-portfolio', { method: 'DELETE' })
export const TEMPLATE_URL = `${API_URL}/api/holdings/template.csv`

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong. Try again.')
