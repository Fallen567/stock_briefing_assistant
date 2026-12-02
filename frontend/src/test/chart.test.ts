import { describe, expect, it } from 'vitest'
import type { Position } from '@/lib/api'
import {
  attributionSegments, contrastRatio, dayLabel, labelPlan, layoutTreemap, nextTile, PALETTE, readableInk, summarizeTreemap, tileFill,
  type TreeInput,
} from '@/lib/chart'
import { baselineFor, recordVisit } from '@/lib/lastVisit'
import { sortPositions } from '@/lib/sort'

const item = (symbol: string, sector: string, value: number, change_pct: number | null = 0): TreeInput => ({
  symbol, name: `${symbol} Ltd`, sector, value, weight_pct: 0, change_pct,
})
const rgb = (css: string) => (/rgb\((\d+), (\d+), (\d+)\)/.exec(css) ?? []).slice(1).map(Number)

describe('treemap layout', () => {
  /** Values 50 / 30 / 20 in a 400 x 300 box (area 120 000), no gaps: tiles get 60 000, 36 000 and 24 000. */
  it('gives each stock an area in proportion to its money', () => {
    const { tiles } = layoutTreemap([item('A', 'X', 50), item('B', 'X', 30), item('C', 'Y', 20)], 400, 300, { gap: 0, sectorLabel: 0 })
    const area = (s: string) => {
      const t = tiles.find((x) => x.symbol === s)!
      return (t.x1 - t.x0) * (t.y1 - t.y0)
    }
    expect(area('A')).toBeCloseTo(60_000, 0)
    expect(area('B')).toBeCloseTo(36_000, 0)
    expect(area('C')).toBeCloseTo(24_000, 0)
    expect(area('A') + area('B') + area('C')).toBeCloseTo(400 * 300, 0)
  })

  it('keeps every tile inside the box, apart from the others, with a gap between them', () => {
    const items = ['A', 'B', 'C', 'D', 'E'].map((s, i) => item(s, i < 3 ? 'X' : 'Y', 100 - i * 15))
    const { tiles, sectors } = layoutTreemap(items, 500, 320)
    expect(tiles).toHaveLength(5)
    expect(sectors.map((s) => s.sector).sort()).toEqual(['X', 'Y'])
    for (const t of tiles) {
      expect(t.x0).toBeGreaterThanOrEqual(0)
      expect(t.y1).toBeLessThanOrEqual(320.001)
      expect(t.x1 - t.x0).toBeGreaterThan(0)
    }
    for (const a of tiles)
      for (const b of tiles) {
        if (a === b) continue
        const overlapX = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
        const overlapY = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)
        expect(overlapX > 0.001 && overlapY > 0.001).toBe(false)
      }
  })

  it('works with a single stock', () => {
    const { tiles } = layoutTreemap([item('A', 'X', 10)], 300, 200)
    expect(tiles).toHaveLength(1)
  })
})

describe('colour scale', () => {
  it('is blue for a rise, orange for a fall and grey for no move', () => {
    expect(tileFill(3, 'light')).toBe('rgb(0, 114, 178)') // #0072b2
    expect(tileFill(-3, 'light')).toBe('rgb(179, 71, 0)') // #b34700
    expect(tileFill(0, 'light')).toBe('rgb(214, 219, 229)') // neutral
    expect(tileFill(-3, 'dark')).toBe('rgb(217, 130, 43)') // #d9822b
    const [r, , b] = rgb(tileFill(1.5, 'light'))
    expect(b).toBeGreaterThan(r) // a rise leans blue
    const [r2, , b2] = rgb(tileFill(-1.5, 'light'))
    expect(r2).toBeGreaterThan(b2) // a fall leans orange
  })

  it('stops at the ends of the range and treats missing as no move', () => {
    expect(tileFill(9, 'dark')).toBe(tileFill(3, 'dark'))
    expect(tileFill(-9, 'dark')).toBe(tileFill(-3, 'dark'))
    expect(tileFill(null, 'light')).toBe(tileFill(0, 'light'))
  })

  it('leaves the two poles far apart in both themes (they are told apart by sign and arrow as well)', () => {
    for (const mode of ['light', 'dark'] as const) {
      expect(contrastRatio(PALETTE[mode].gain, PALETTE[mode].loss)).toBeGreaterThan(1.05)
    }
  })

  it('always picks a label colour that reads on the tile (at least 4.5 : 1)', () => {
    for (const mode of ['light', 'dark'] as const)
      for (let v = -3; v <= 3; v += 0.25) {
        const fill = tileFill(v, mode)
        expect(contrastRatio(readableInk(fill), fill), `${mode} ${v}%`).toBeGreaterThanOrEqual(4.5)
      }
  })
})

describe('labels', () => {
  it('shows what fits and drops what does not, instead of clipping', () => {
    expect(labelPlan(120, 80, 'OGDC', '▲ +0.35%')).toEqual({ symbol: true, pct: true })
    expect(labelPlan(70, 30, 'OGDC', '▲ +0.35%')).toEqual({ symbol: true, pct: false })
    expect(labelPlan(30, 20, 'OGDC', '▲ +0.35%')).toEqual({ symbol: false, pct: false })
  })
  it('puts a sign and an arrow on every day label', () => {
    expect(dayLabel(1.8)).toBe('▲ +1.80%')
    expect(dayLabel(-0.4)).toBe('▼ −0.40%')
    expect(dayLabel(0)).toBe('■ 0.00%')
    expect(dayLabel(null)).toBe('—')
  })
  it('describes the chart in words', () => {
    const items = [item('OGDC', 'Energy', 60, 1), item('HBL', 'Banks', 30, -1), item('LUCK', 'Cement', 10, 0)].map((i, n) => ({ ...i, weight_pct: [60, 30, 10][n] }))
    expect(summarizeTreemap(items)).toBe('3 stocks in 3 sectors; largest OGDC 60% of the portfolio; 1 up, 1 down.')
    expect(summarizeTreemap([])).toBe('No holdings to show.')
  })
})

describe('keyboard movement between tiles', () => {
  const t = (symbol: string, x0: number, y0: number) => ({ ...item(symbol, 'X', 1), weight_pct: 0, x0, y0, x1: x0 + 100, y1: y0 + 100 })
  const grid = [t('A', 0, 0), t('B', 100, 0), t('C', 0, 100), t('D', 100, 100)]
  it('moves to the nearest tile in the direction pressed', () => {
    expect(nextTile(grid, grid[0], 'ArrowRight')?.symbol).toBe('B')
    expect(nextTile(grid, grid[0], 'ArrowDown')?.symbol).toBe('C')
    expect(nextTile(grid, grid[3], 'ArrowLeft')?.symbol).toBe('C')
    expect(nextTile(grid, grid[3], 'ArrowUp')?.symbol).toBe('B')
  })
  it('stays put at an edge', () => {
    expect(nextTile(grid, grid[0], 'ArrowLeft')).toBeNull()
    expect(nextTile(grid, grid[0], 'ArrowUp')).toBeNull()
  })
})

describe('attribution segments', () => {
  /** market +0.35, sector -0.10, company -0.25 (they add to 0 for the stock). Positives total 0.35, negatives 0.35,
   * so 0.35 = half of a 100-wide bar: scale = 50 / 0.35 = 142.857 per point. Market: x 50, w 50.
   * Sector: from the middle leftwards 0.10 -> x = 50 - 14.286 = 35.714, w 14.286. Company: next 0.25 -> x 0, w 35.714. */
  it('lays positive parts to the right of zero and negative parts to the left, in proportion', () => {
    const { segments, zeroX } = attributionSegments({ market: 0.35, sector: -0.1, company: -0.25 }, 100)
    const by = Object.fromEntries(segments.map((s) => [s.key, s]))
    expect(zeroX).toBe(50)
    expect(by.market.x).toBeCloseTo(50)
    expect(by.market.w).toBeCloseTo(50)
    expect(by.sector.x).toBeCloseTo(35.714, 2)
    expect(by.sector.w).toBeCloseTo(14.286, 2)
    expect(by.company.x).toBeCloseTo(0, 2)
    expect(by.company.w).toBeCloseTo(35.714, 2)
    expect(segments.map((s) => s.sign)).toEqual(['up', 'down', 'down'])
  })
  it('leaves the sector out when it could not be estimated', () => {
    const { segments, sectorMissing } = attributionSegments({ market: 1, sector: null, company: 2 }, 100)
    expect(segments.map((s) => s.key)).toEqual(['market', 'company'])
    expect(sectorMissing).toBe(true)
  })
})

describe('table sorting', () => {
  const p = (symbol: string, value: number, change_pct: number | null) => ({ symbol, value, change_pct, pl: 0, weight_pct: 0 }) as unknown as Position
  it('sorts both ways and always puts a missing number last', () => {
    const rows = [p('A', 10, 1), p('B', 30, null), p('C', 20, -2)]
    expect(sortPositions(rows, 'value', 'desc').map((r) => r.symbol)).toEqual(['B', 'C', 'A'])
    expect(sortPositions(rows, 'change_pct', 'desc').map((r) => r.symbol)).toEqual(['A', 'C', 'B'])
    expect(sortPositions(rows, 'change_pct', 'asc').map((r) => r.symbol)).toEqual(['C', 'A', 'B'])
  })
})

describe('since your last visit', () => {
  const visit = (date: string, value: number) => ({ date, value, cost: 100 })
  it('has nothing to compare with on a first visit, or a second visit on the same day', () => {
    const first = recordVisit({}, visit('2026-12-01', 100))
    expect(baselineFor(first)).toBeNull()
    const again = recordVisit(first, visit('2026-12-01', 105))
    expect(baselineFor(again)).toBeNull()
    expect(again.today?.value).toBe(105)
  })
  it('compares with the last snapshot from an earlier day', () => {
    const day1 = recordVisit({}, visit('2026-12-01', 100))
    const day2 = recordVisit(day1, visit('2026-12-02', 110))
    expect(baselineFor(day2)).toEqual(visit('2026-12-01', 100))
    const day2again = recordVisit(day2, visit('2026-12-02', 112))
    expect(baselineFor(day2again)).toEqual(visit('2026-12-01', 100)) // still yesterday's, not this morning's
    const day3 = recordVisit(day2again, visit('2026-12-03', 120))
    expect(baselineFor(day3)).toEqual(visit('2026-12-02', 112))
  })
})
