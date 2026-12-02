/**
 * Pure chart maths: colour scale, treemap layout, label fitting, attribution segments.
 * No React here, so every rule is unit-tested. (The numbers themselves come from the backend; this file
 * only turns them into positions, sizes and colours.)
 */
import { hierarchy, treemap, treemapSquarify } from 'd3-hierarchy'
import { interpolateLab } from 'd3-interpolate'
import { scaleLinear } from 'd3-scale'
import { formatPercent } from '@/lib/format'

export type Mode = 'light' | 'dark'

/*
  Gain/loss colours for CHART MARKS, checked with the dataviz validator against each card surface
  (lightness band, chroma, colour-blind separation, contrast >= 3:1). The text colours in index.css are
  tuned for reading and stay as they are. The neutral middle is a plain grey so a flat stock never looks
  like a gain or a loss. Bars and trend lines use one neutral colour, `--chart-bar` in index.css.
*/
export const PALETTE: Record<Mode, { gain: string; loss: string; neutral: string }> = {
  light: { gain: '#0072b2', loss: '#b34700', neutral: '#d6dbe5' },
  dark: { gain: '#3a9ad9', loss: '#d9822b', neutral: '#33415f' },
}

/** A move of this many percent (either way) gets the full colour; bigger moves look the same. */
export const COLOR_RANGE_PCT = 3

/** Colour for a day move: blue above zero, orange below, grey at zero, equal steps on both sides. */
export function tileFill(pct: number | null | undefined, mode: Mode): string {
  const p = PALETTE[mode]
  const v = pct == null || Number.isNaN(pct) ? 0 : Math.max(-COLOR_RANGE_PCT, Math.min(COLOR_RANGE_PCT, pct))
  const scale = scaleLinear<string>().domain([-COLOR_RANGE_PCT, 0, COLOR_RANGE_PCT]).range([p.loss, p.neutral, p.gain]).interpolate(interpolateLab)
  return scale(v)
}

function channels(css: string): [number, number, number] {
  const hex = /^#([0-9a-f]{6})$/i.exec(css)
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as [number, number, number]
  const m = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(css)
  return m ? [+m[1], +m[2], +m[3]] : [0, 0, 0]
}

function luminance(css: string): number {
  const [r, g, b] = channels(css).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

export const INK_LIGHT = '#ffffff'
export const INK_DARK = '#04080f'

/** Text inside a colour fill is white or near-black, whichever reads better (same two in both modes). */
export function readableInk(fill: string): string {
  return contrastRatio(INK_LIGHT, fill) >= contrastRatio(INK_DARK, fill) ? INK_LIGHT : INK_DARK
}

// ------------------------------------------------------------------ treemap
export interface TreeInput {
  symbol: string
  name: string
  sector: string
  value: number
  weight_pct: number
  change_pct: number | null
}

export interface Tile extends TreeInput {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface SectorBox {
  sector: string
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Sector -> stock treemap. Area is proportional to money (value). `gap` is the surface-coloured space between tiles. */
export function layoutTreemap(items: TreeInput[], width: number, height: number, opts: { gap?: number; sectorLabel?: number } = {}) {
  const { gap = 2, sectorLabel = 18 } = opts
  const bySector = new Map<string, TreeInput[]>()
  for (const it of items) bySector.set(it.sector, [...(bySector.get(it.sector) ?? []), it])
  const data = { children: [...bySector].map(([sector, children]) => ({ sector, children })) }
  const root = hierarchy<{ sector?: string; value?: number; item?: TreeInput; children?: unknown[] }>(
    {
      children: data.children.map((s) => ({ sector: s.sector, children: s.children.map((item) => ({ item, value: item.value })) })),
    },
    (d) => d.children as never,
  )
    .sum((d) => d.value ?? 0)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
  const laid = treemap<typeof root.data>()
    .size([width, height])
    .tile(treemapSquarify)
    .paddingInner(gap)
    .paddingTop((n) => (n.depth === 1 ? sectorLabel : 0))(root)

  const tiles: Tile[] = laid.leaves().map((n) => ({ ...(n.data.item as TreeInput), x0: n.x0, y0: n.y0, x1: n.x1, y1: n.y1 }))
  const sectors: SectorBox[] = (laid.children ?? []).map((n) => ({ sector: n.data.sector as string, x0: n.x0, y0: n.y0, x1: n.x1, y1: n.y1 }))
  return { tiles, sectors }
}

/** Which labels fit in a tile? A label that doesn't fit is dropped, never clipped (the value stays in the table and tooltip). */
export function labelPlan(w: number, h: number, symbol: string, pctText: string, fontSize = 12) {
  const char = fontSize * 0.62
  const symbolFits = w >= symbol.length * char * 1.1 + 12 && h >= fontSize + 10
  const pctFits = symbolFits && w >= pctText.length * char + 12 && h >= 2 * (fontSize + 4) + 8
  return { symbol: symbolFits, pct: pctFits }
}

export function dayLabel(pct: number | null): string {
  if (pct == null) return '—'
  const arrow = pct > 0.005 ? '▲' : pct < -0.005 ? '▼' : '■'
  return `${arrow} ${formatPercent(pct)}`
}

/** The text alternative for the chart: a count of what is drawn, not a new analysis. */
export function summarizeTreemap(items: TreeInput[]): string {
  if (!items.length) return 'No holdings to show.'
  const sectors = new Set(items.map((i) => i.sector)).size
  const largest = [...items].sort((a, b) => b.value - a.value)[0]
  const up = items.filter((i) => (i.change_pct ?? 0) > 0.005).length
  const down = items.filter((i) => (i.change_pct ?? 0) < -0.005).length
  const noun = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
  return `${noun(items.length, 'stock')} in ${noun(sectors, 'sector')}; largest ${largest.symbol} ${largest.weight_pct.toFixed(0)}% of the portfolio; ${up} up, ${down} down.`
}

/** Next tile when an arrow key is pressed: the nearest tile centre in that direction (sideways drift counts double). */
export function nextTile(tiles: Tile[], from: Tile, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): Tile | null {
  const centre = (t: Tile) => [(t.x0 + t.x1) / 2, (t.y0 + t.y1) / 2] as const
  const [fx, fy] = centre(from)
  let best: Tile | null = null
  let bestCost = Infinity
  for (const t of tiles) {
    if (t === from) continue
    const [cx, cy] = centre(t)
    const dx = cx - fx
    const dy = cy - fy
    const along = key === 'ArrowRight' ? dx : key === 'ArrowLeft' ? -dx : key === 'ArrowDown' ? dy : -dy
    if (along <= 0.5) continue
    const across = key === 'ArrowLeft' || key === 'ArrowRight' ? Math.abs(dy) : Math.abs(dx)
    const cost = along + 2 * across
    if (cost < bestCost) {
      best = t
      bestCost = cost
    }
  }
  return best
}

// ------------------------------------------------------------------ attribution bar
export interface Parts {
  market: number
  sector: number | null
  company: number
}

export interface Segment {
  key: 'market' | 'sector' | 'company'
  label: string
  value: number
  sign: 'up' | 'down' | 'flat'
  x: number
  w: number
}

const LABELS = { market: 'Market', sector: 'Sector', company: 'Company' } as const

/**
 * A bar that starts at zero in the middle: parts that added to the move stack to the right (blue),
 * parts that took away stack to the left (orange). Widths are proportional to the part's size.
 */
export function attributionSegments(parts: Parts, width: number) {
  const entries = (['market', 'sector', 'company'] as const).flatMap((key) => {
    const value = parts[key]
    return value == null ? [] : [{ key, value }]
  })
  const pos = entries.reduce((s, e) => s + Math.max(e.value, 0), 0)
  const neg = entries.reduce((s, e) => s + Math.max(-e.value, 0), 0)
  const extent = Math.max(pos, neg, 0.05)
  const half = width / 2
  const k = half / extent
  let right = 0
  let left = 0
  const segments: Segment[] = entries.map(({ key, value }) => {
    const w = Math.abs(value) * k
    let x: number
    if (value >= 0) {
      x = half + right * k
      right += value
    } else {
      left += -value
      x = half - left * k
    }
    return { key, label: LABELS[key], value, sign: value > 0.005 ? 'up' : value < -0.005 ? 'down' : 'flat', x, w }
  })
  return { segments, zeroX: half, sectorMissing: parts.sector == null }
}
