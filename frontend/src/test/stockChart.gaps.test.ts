import { describe, expect, it } from 'vitest'
import { summarizeChart, valueDomain } from '@/lib/stockChart'
import type { ChartPoint } from '@/lib/api'

const pt = (date: string, stock: number, index: number | null): ChartPoint =>
  ({ date, close: stock * 3, index_close: index == null ? null : index * 1700, stock, index }) as ChartPoint

describe('stock chart with days that have no saved KSE-100 level', () => {
  const points = [pt('2026-11-19', 100, 100), pt('2026-11-20', 101, 100.5), pt('2026-11-24', 99, null), pt('2026-12-04', 97, null)]

  it('describes the index from its last saved day and says the line has gaps', () => {
    const s = summarizeChart('OGDC', points, '1M')
    expect(s).toContain('The KSE-100 ended +0.50% on Fri 20 Nov, its last saved day.')
    expect(s).toContain('no saved level on 2 of these days')
  })

  it('keeps missing index days out of the y range instead of treating them as zero', () => {
    const [lo] = valueDomain(points)
    expect(lo).toBeGreaterThan(90)
  })
})
