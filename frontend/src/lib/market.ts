/**
 * The whole market (Market page) and the portfolio's year (calendar heatmap): API shapes and pure helpers.
 * All numbers come from the backend (services/market_view.py); these helpers only arrange them for drawing.
 */
import type { TreeInput } from '@/lib/chart'

export interface SectorCompany {
  symbol: string
  name: string
  change_pct: number | null
  market_cap: number | null
  in_kse100: boolean
}
export interface SectorToday {
  sector: string
  change_pct: number | null
  weighted: boolean
  market_cap: number
  count: number
  up: number
  down: number
  flat: number
  companies: SectorCompany[]
}
export interface MarketSectors {
  sectors: SectorToday[]
  totals: { up: number; down: number; flat: number; count: number }
  sentences: string[]
}
export interface Mover {
  symbol: string
  name: string
  change_pct: number
  index_points: number
  price: number
}
export interface MarketMovers {
  count: number
  risers: Mover[]
  fallers: Mover[]
  pushed_up: Mover[]
  pulled_down: Mover[]
}
export interface BreadthPoint {
  date: string
  up: number
  down: number
  flat: number
  up_share: number | null
}
export interface MarketBreadth {
  days: number
  points: BreadthPoint[]
  sentences: string[]
}
export interface CalendarDay {
  date: string
  change_pct: number
  change: number
}
export interface PortfolioCalendar {
  days: CalendarDay[]
  months: { month: string; change_pct: number; days: number }[]
  summary: null | {
    count: number
    up: number
    down: number
    best: CalendarDay
    worst: CalendarDay
    longest_rise: number
    longest_rise_end: string | null
  }
  sentences: string[]
  stocks: number
}
export interface TerrainCompany {
  symbol: string
  name: string
  market_cap: number
  change_pct: number | null
  in_kse100: boolean
}
export interface MarketTerrain {
  sectors: { sector: string; market_cap: number; companies: TerrainCompany[] }[]
  drawn: number
  left_out: number
}

/** Sectors as treemap tiles: size = the sector's total market value, colour = its weighted move today. */
export function sectorTiles(sectors: SectorToday[]): TreeInput[] {
  const total = sectors.reduce((s, x) => s + x.market_cap, 0) || 1
  return sectors
    .filter((s) => s.market_cap > 0)
    .map((s) => ({ symbol: s.sector, name: `${s.count} companies`, sector: 'Market', value: s.market_cap, weight_pct: (100 * s.market_cap) / total, change_pct: s.change_pct }))
}

/** One sector's companies as tiles (only those with a known market value can be sized). */
export function companyTiles(sector: SectorToday): TreeInput[] {
  const sized = sector.companies.filter((c) => c.market_cap && c.market_cap > 0)
  const total = sized.reduce((s, c) => s + (c.market_cap ?? 0), 0) || 1
  return sized.map((c) => ({ symbol: c.symbol, name: c.name, sector: sector.sector, value: c.market_cap ?? 0, weight_pct: (100 * (c.market_cap ?? 0)) / total, change_pct: c.change_pct }))
}

// ------------------------------------------------------------------ the year calendar
export interface CalendarCell {
  date: string
  /** null: no saved move that day (a holiday, a weekend-free gap, or before the history starts) */
  change_pct: number | null
  change: number | null
  future: boolean
}

const iso = (d: Date) => d.toISOString().slice(0, 10)

/**
 * Columns of weeks (oldest first), each with five weekday cells, Monday to Friday (PSX does not trade at weekends).
 * The last column holds `today`'s week.
 */
export function yearGrid(days: CalendarDay[], today: string, weeks = 53): CalendarCell[][] {
  const byDate = new Map(days.map((d) => [d.date, d]))
  const end = new Date(`${today}T00:00:00Z`)
  const monday = new Date(end)
  monday.setUTCDate(end.getUTCDate() - ((end.getUTCDay() + 6) % 7))
  const cols: CalendarCell[][] = []
  for (let w = weeks - 1; w >= 0; w--) {
    const start = new Date(monday)
    start.setUTCDate(monday.getUTCDate() - 7 * w)
    const col: CalendarCell[] = []
    for (let d = 0; d < 5; d++) {
      const day = new Date(start)
      day.setUTCDate(start.getUTCDate() + d)
      const key = iso(day)
      const hit = byDate.get(key)
      col.push({ date: key, change_pct: hit?.change_pct ?? null, change: hit?.change ?? null, future: key > today })
    }
    cols.push(col)
  }
  return cols
}

/** The month labels along the top: the column where each month first appears. */
export function monthStarts(cols: CalendarCell[][]): { col: number; label: string }[] {
  const out: { col: number; label: string }[] = []
  let last = ''
  cols.forEach((c, i) => {
    const m = c[0].date.slice(0, 7)
    if (m !== last) {
      last = m
      out.push({ col: i, label: new Date(`${c[0].date}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) })
    }
  })
  return out
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri']
