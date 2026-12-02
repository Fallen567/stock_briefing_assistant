/**
 * Pure maths and wording for the Phase 8 charts: the correlation heatmap, the risk/return scatter and the notices
 * calendar. No React here, so every rule is unit-tested. The numbers themselves are computed by the backend from saved
 * closes (services/relations.py); this file only turns them into colours, positions and sentences.
 */
import { interpolateLab } from 'd3-interpolate'
import { scaleLinear } from 'd3-scale'
import type { CalendarNotice, RelationCell, RelationPoint } from '@/lib/api'
import type { Mode } from '@/lib/chart'
import { formatDay } from '@/lib/format'

// ------------------------------------------------------------------ heatmap colour
/*
  Correlation is NOT a gain or a loss, so it must not reuse the blue/orange gain/loss pair ("same colour = same
  meaning", PLAN 5b). It gets its own diverging pair: teal for "moved together" (+), magenta for "moved opposite" (−),
  a neutral grey at 0. The value is also printed in every cell with its sign, so colour is never the only signal.
*/
export const CORR_PALETTE: Record<Mode, { pos: string; neg: string; neutral: string }> = {
  light: { pos: '#0f766e', neg: '#a8286a', neutral: '#e4e8ef' },
  dark: { pos: '#2fb3a4', neg: '#e0689f', neutral: '#2a3650' },
}

/** Colour of a correlation r between −1 and +1 (grey at 0, equal steps both ways). null = not enough data. */
export function corrFill(r: number | null | undefined, mode: Mode): string {
  const p = CORR_PALETTE[mode]
  if (r == null || Number.isNaN(r)) return 'transparent'
  const v = Math.max(-1, Math.min(1, r))
  return scaleLinear<string>().domain([-1, 0, 1]).range([p.neg, p.neutral, p.pos]).interpolate(interpolateLab)(v)
}

/** "+0.82" / "−0.31" / "0.00": always signed, with a real minus sign. */
export function formatCorr(r: number): string {
  if (Math.abs(r) < 0.005) return '0.00'
  return `${r > 0 ? '+' : '−'}${Math.abs(r).toFixed(2)}`
}

/** Plain words for a correlation (same cut-offs as the backend's relations.strength in insights.yaml). */
export function corrWords(r: number): string {
  const a = Math.abs(r)
  const how = a >= 0.8 ? 'very strongly' : a >= 0.6 ? 'strongly' : a >= 0.3 ? 'moderately' : 'only weakly'
  return `${how} ${r >= 0 ? 'together' : 'in opposite directions'}`
}

/** What one heatmap cell says, for screen readers and the readout under the grid. */
export function describeCell(c: RelationCell, need: number): string {
  if (c.self) return `${c.a} compared with itself.`
  if (!c.ready || c.r == null) {
    const why = c.note ?? `Collecting: ${c.n ?? 0} of ${need} paired daily changes saved so far, so no number is shown.`
    return `${c.a} and ${c.b}: ${why}`
  }
  return `${c.a} and ${c.b}: correlation ${formatCorr(c.r)}, moved ${corrWords(c.r)}, from ${c.n} paired daily changes.`
}

export type GridKey = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End'
export const GRID_KEYS = new Set<string>(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'])

/** Move through a size×size grid with the arrow keys (stops at the edges, Home/End = start/end of the row). */
export function moveInGrid(row: number, col: number, size: number, key: GridKey): [number, number] {
  const last = size - 1
  switch (key) {
    case 'ArrowUp':
      return [Math.max(0, row - 1), col]
    case 'ArrowDown':
      return [Math.min(last, row + 1), col]
    case 'ArrowLeft':
      return [row, Math.max(0, col - 1)]
    case 'ArrowRight':
      return [row, Math.min(last, col + 1)]
    case 'Home':
      return [row, 0]
    default:
      return [row, last]
  }
}

// ------------------------------------------------------------------ scatter
export interface PlotBox {
  left: number
  right: number
  top: number
  bottom: number
}

export interface Domain {
  x: [number, number]
  y: [number, number]
}

/** Axis ranges that always include 0 on the y axis (the "no change" line) and leave a little room around the points. */
export function scatterDomain(points: { volatility_pct: number; return_pct: number }[]): Domain {
  const xs = points.map((p) => p.volatility_pct)
  const ys = points.map((p) => p.return_pct)
  const xMax = Math.max(...xs, 0.5)
  const yLo = Math.min(...ys, 0)
  const yHi = Math.max(...ys, 0)
  const pad = Math.max((yHi - yLo) * 0.15, 0.5)
  return { x: [0, xMax * 1.15], y: [yLo - pad, yHi + pad] }
}

export interface Placed {
  symbol: string
  x: number
  y: number
  lx: number
  ly: number
  anchor: 'start' | 'end'
}

/**
 * Direct labels that never sit on top of each other. Each label tries the right of its point, then shifted up or
 * down in 14 px steps, then the left side; the first free spot wins. Estimated text width = 7.5 px per character.
 */
export function placeLabels(pts: { symbol: string; x: number; y: number }[], plotRight: number, plotLeft = 0): Placed[] {
  const placed: Placed[] = []
  const boxes: { x0: number; x1: number; y0: number; y1: number }[] = []
  const hits = (b: { x0: number; x1: number; y0: number; y1: number }) =>
    boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0)
  const dots = pts.map((p) => ({ x0: p.x - 8, x1: p.x + 8, y0: p.y - 8, y1: p.y + 8 }))
  for (const p of [...pts].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const w = p.symbol.length * 7.5 + 4
    let chosen: Placed | null = null
    for (const side of ['start', 'end'] as const) {
      for (const dy of [0, 14, -14, 28, -28, 42, -42]) {
        const lx = side === 'start' ? p.x + 11 : p.x - 11
        const x0 = side === 'start' ? lx : lx - w
        const x1 = side === 'start' ? lx + w : lx
        if (x1 > plotRight + 4 || x0 < plotLeft - 4) continue
        const b = { x0, x1, y0: p.y + dy - 7, y1: p.y + dy + 7 }
        const dotHit = dots.some((d, i) => pts[i].symbol !== p.symbol && b.x0 < d.x1 && b.x1 > d.x0 && b.y0 < d.y1 && b.y1 > d.y0)
        if (!hits(b) && !dotHit) {
          chosen = { symbol: p.symbol, x: p.x, y: p.y, lx, ly: p.y + dy, anchor: side }
          boxes.push(b)
          break
        }
      }
      if (chosen) break
    }
    if (!chosen) {
      chosen = { symbol: p.symbol, x: p.x, y: p.y, lx: p.x + 11, ly: p.y, anchor: 'start' } // crowded: still labelled
      boxes.push({ x0: chosen.lx, x1: chosen.lx + w, y0: p.y - 7, y1: p.y + 7 })
    }
    placed.push(chosen)
  }
  return placed
}

const pct = (v: number) => (Math.abs(v) < 0.005 ? '0.00%' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}%`)

export function describePoint(p: RelationPoint): string {
  if (!p.ready || p.volatility_pct == null || p.return_pct == null) return `${p.symbol}: collecting, ${p.n} daily changes saved so far.`
  return (
    `${p.symbol === 'KSE100' ? 'KSE-100 index' : `${p.symbol}${p.name && p.name !== p.symbol ? `, ${p.name}` : ''}`}: typical daily swing ${p.volatility_pct.toFixed(2)}%, ` +
    `change over the period ${pct(p.return_pct)}, from ${p.n} daily changes between ${formatDay(p.from ?? '')} and ${formatDay(p.to ?? '')}.`
  )
}

/** Next point for the arrow keys: left/right in order of volatility, up/down in order of change. */
export function nextPoint(points: RelationPoint[], current: number, key: GridKey): number {
  if (points.length === 0) return -1
  const byX = [...points.keys()].sort((a, b) => (points[a].volatility_pct ?? 0) - (points[b].volatility_pct ?? 0))
  const byY = [...points.keys()].sort((a, b) => (points[a].return_pct ?? 0) - (points[b].return_pct ?? 0))
  if (current < 0) return key === 'End' || key === 'ArrowLeft' || key === 'ArrowDown' ? byX[byX.length - 1] : byX[0]
  if (key === 'Home') return byX[0]
  if (key === 'End') return byX[byX.length - 1]
  const order = key === 'ArrowLeft' || key === 'ArrowRight' ? byX : byY
  const pos = order.indexOf(current)
  const step = key === 'ArrowRight' || key === 'ArrowUp' ? 1 : -1
  return order[Math.min(order.length - 1, Math.max(0, pos + step))]
}

// ------------------------------------------------------------------ notices calendar
export interface DayCell {
  date: string // YYYY-MM-DD
  day: number
  inMonth: boolean
  notices: CalendarNotice[]
}

const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`

/** A month as weeks of 7 days, Monday first, with the days of the neighbouring months filled in (and empty). */
export function monthGrid(month: string, notices: CalendarNotice[]): DayCell[][] {
  const y = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  const by = new Map<string, CalendarNotice[]>()
  notices.forEach((n) => by.set(n.date, [...(by.get(n.date) ?? []), n]))
  const first = new Date(Date.UTC(y, m - 1, 1))
  const lead = (first.getUTCDay() + 6) % 7 // Monday = 0
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const total = Math.ceil((lead + count) / 7) * 7
  const cells: DayCell[] = []
  for (let i = 0; i < total; i++) {
    const d = new Date(Date.UTC(y, m - 1, 1 - lead + i))
    const date = iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
    const inMonth = d.getUTCMonth() === m - 1
    cells.push({ date, day: d.getUTCDate(), inMonth, notices: inMonth ? (by.get(date) ?? []) : [] })
  }
  const weeks: DayCell[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

export function shiftMonth(month: string, delta: number): string {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function monthTitle(month: string): string {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1)).toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export const NOTICE_LABELS: Record<CalendarNotice['label'], string> = {
  results: 'Results notice',
  board_meeting: 'Board meeting notice',
  dividend: 'Dividend notice',
  other: 'Other notice',
}

/** Notices as a list grouped by publication day, newest day last (calendar order). */
export function groupByDay(notices: CalendarNotice[]): { date: string; items: CalendarNotice[] }[] {
  const out = new Map<string, CalendarNotice[]>()
  notices.forEach((n) => out.set(n.date, [...(out.get(n.date) ?? []), n]))
  return [...out].sort(([a], [b]) => a.localeCompare(b)).map(([date, items]) => ({ date, items }))
}
