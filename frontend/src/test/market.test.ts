import { describe, expect, it } from 'vitest'
import { companyTiles, monthStarts, sectorTiles, yearGrid, type SectorToday } from '@/lib/market'

const sector = (name: string, cap: number, change: number | null, companies: SectorToday['companies'] = []): SectorToday => ({
  sector: name, change_pct: change, weighted: true, market_cap: cap, count: companies.length || 3, up: 1, down: 1, flat: 1, companies,
})

describe('market helpers', () => {
  it('sectors become tiles sized by market value, with their share of the whole market', () => {
    const tiles = sectorTiles([sector('Banks', 300, 1.2), sector('Cement', 100, -0.5), sector('Empty', 0, null)])
    expect(tiles.map((t) => t.symbol)).toEqual(['Banks', 'Cement']) // a sector with no known size is not drawn
    expect(tiles[0].weight_pct).toBe(75)
    expect(tiles[1].change_pct).toBe(-0.5)
  })

  it("a sector's companies are sized by their own market value; unknown sizes are left out", () => {
    const s = sector('Banks', 300, 1, [
      { symbol: 'HBL', name: 'HBL', change_pct: 1, market_cap: 200, in_kse100: true },
      { symbol: 'MEBL', name: 'Meezan', change_pct: 2, market_cap: 100, in_kse100: true },
      { symbol: 'X', name: 'X', change_pct: 0, market_cap: null, in_kse100: false },
    ])
    const tiles = companyTiles(s)
    expect(tiles.map((t) => t.symbol)).toEqual(['HBL', 'MEBL'])
    expect(tiles[0].weight_pct).toBeCloseTo(66.67, 1)
  })
})

describe('year calendar grid', () => {
  // Wednesday 9 December 2026
  const today = '2026-12-09'

  it('has 53 weeks of Monday-to-Friday cells, ending with this week', () => {
    const cols = yearGrid([], today)
    expect(cols).toHaveLength(53)
    expect(cols.every((c) => c.length === 5)).toBe(true)
    const last = cols[cols.length - 1]
    expect(last.map((c) => c.date)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'])
    expect(last.map((c) => c.future)).toEqual([false, false, false, true, true])
  })

  it('places each saved day on its date; days without a saved move stay empty (never zero)', () => {
    const cols = yearGrid([{ date: '2026-12-08', change_pct: 1.5, change: 300 }], today)
    const last = cols[cols.length - 1]
    expect(last[1]).toMatchObject({ change_pct: 1.5, change: 300 })
    expect(last[0].change_pct).toBeNull()
  })

  it('labels the first week of each month', () => {
    const starts = monthStarts(yearGrid([], today))
    expect(starts.at(-1)?.label).toBe('Dec')
    expect(new Set(starts.map((s) => s.label)).size).toBe(12)
  })
})
