/**
 * Pure maths and wording for the stock-versus-KSE-100 line chart. No React here, so every rule is tested.
 * The numbers come from the backend (saved closes, rebased to 100 on the first shared day); this file only turns
 * them into positions and sentences.
 *
 * "Rebased to 100" in plain words: both lines start at 100 on the same day, so a value of 112 means "up 12%
 * since that day". That makes a share price in rupees and an index in thousands of points comparable.
 */
import type { ChartPoint } from '@/lib/api'
import { formatDay, formatPercent, formatRs } from '@/lib/format'

export interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

export function valueDomain(points: ChartPoint[]): [number, number] {
  const values = points.flatMap((p) => (p.index == null ? [p.stock] : [p.stock, p.index]))
  values.push(100) // the starting line is always in view
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const pad = Math.max((hi - lo) * 0.1, 0.5)
  return [lo - pad, hi + pad]
}

/** A few round tick values inside [lo, hi] (steps of 1, 2, 5 or 10 times a power of ten). */
export function niceTicks(lo: number, hi: number, target = 4): number[] {
  const span = hi - lo
  if (!(span > 0)) return [lo]
  const raw = span / target
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6)
  return out
}

/** x position of point i of n inside the plot box. */
export const xAt = (i: number, n: number, box: Box, width: number) => box.left + (n <= 1 ? 0 : (i * (width - box.left - box.right)) / (n - 1))

/** Which point is nearest to an x position (for the pointer). */
export function nearestIndex(x: number, n: number, box: Box, width: number): number {
  if (n <= 1) return 0
  const t = (x - box.left) / (width - box.left - box.right)
  return Math.min(n - 1, Math.max(0, Math.round(t * (n - 1))))
}

export type StepKey = 'ArrowLeft' | 'ArrowRight' | 'Home' | 'End' | 'PageUp' | 'PageDown'

/** Arrow keys step one day; Page keys step five; Home and End jump to the ends. */
export function stepIndex(i: number, n: number, key: StepKey): number {
  const last = n - 1
  switch (key) {
    case 'ArrowLeft':
      return Math.max(0, i - 1)
    case 'ArrowRight':
      return Math.min(last, i + 1)
    case 'PageUp':
      return Math.max(0, i - 5)
    case 'PageDown':
      return Math.min(last, i + 5)
    case 'Home':
      return 0
    default:
      return last
  }
}

const since = (v: number) => formatPercent(v - 100)

/** What one day says, for the readout under the chart and for screen readers. */
export function readout(symbol: string, p: ChartPoint, base: string): string {
  const index = p.index == null ? 'KSE-100 not available for this day' : `KSE-100 ${since(p.index)}`
  return `${formatDay(p.date)}: ${symbol} ${formatRs(p.close, { compact: false })}, ${since(p.stock)} since ${formatDay(base)}. ${index}.`
}

/** The text alternative for the whole chart (aria-label): a description of what is drawn, not a new analysis. */
export function summarizeChart(symbol: string, points: ChartPoint[], range: string): string {
  if (points.length === 0) return `No ${symbol} chart: not enough saved days yet.`
  const first = points[0]
  const last = points[points.length - 1]
  const hi = points.reduce((a, p) => (p.stock > a.stock ? p : a))
  const lo = points.reduce((a, p) => (p.stock < a.stock ? p : a))
  const withIndex = points.filter((p) => p.index != null)
  const lastIdx = withIndex[withIndex.length - 1]
  const gaps = points.length - withIndex.length
  const idx = !lastIdx
    ? 'The KSE-100 line is missing.'
    : `The KSE-100 ended ${since(lastIdx.index as number)}${lastIdx === last ? '' : ` on ${formatDay(lastIdx.date)}, its last saved day`}.` +
      (gaps > 0 ? ` The KSE-100 has no saved level on ${gaps} of these days, so its line has gaps.` : '')
  return (
    `${symbol} against the KSE-100 over ${range}: ${points.length} saved days from ${formatDay(first.date)} to ${formatDay(last.date)}, ` +
    `both lines rebased to 100 on the first day. ${symbol} ended ${since(last.stock)}. ${idx} ` +
    `${symbol}'s highest saved close was ${formatRs(hi.close, { compact: false })} on ${formatDay(hi.date)} and its lowest ${formatRs(lo.close, { compact: false })} on ${formatDay(lo.date)}.`
  )
}

/** Disabled ranges grouped by reason: "3M, 6M, 1Y: Saved history only goes back to ..." */
export function unavailableNotes(ranges: Record<string, { enabled: boolean; why: string | null }>): { keys: string[]; why: string }[] {
  const byWhy = new Map<string, string[]>()
  for (const [key, r] of Object.entries(ranges)) {
    if (!r.enabled && r.why) byWhy.set(r.why, [...(byWhy.get(r.why) ?? []), key])
  }
  return [...byWhy].map(([why, keys]) => ({ keys, why }))
}

/** "Rs 1.24 trillion" style for company size: PSX figures run to the trillions. */
export function formatBigRs(value: number): string {
  const abs = Math.abs(value)
  if (abs >= 1e12) return `Rs ${(value / 1e12).toFixed(2)} trillion`
  if (abs >= 1e9) return `Rs ${(value / 1e9).toFixed(2)} billion`
  if (abs >= 1e6) return `Rs ${(value / 1e6).toFixed(2)} million`
  return formatRs(value, { compact: false })
}
