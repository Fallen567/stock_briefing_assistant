import { describe, expect, it } from 'vitest'
import type { ChartPoint } from '@/lib/api'
import { parseNavigation } from '@/lib/nav'
import { arrange, matches, moveActive, type PaletteItem } from '@/lib/palette'
import { formatBigRs, nearestIndex, niceTicks, readout, stepIndex, summarizeChart, unavailableNotes, valueDomain, xAt } from '@/lib/stockChart'
import { safeHttpUrl } from '@/lib/url'

describe('voice and typed navigation', () => {
  it.each([
    ['open portfolio', '/portfolio'],
    ['Open the Portfolio page', '/portfolio'],
    ['go to holdings', '/holdings'],
    ['show my settings', '/settings'],
    ['take me to home', '/'],
    ['go home', '/'],
    ['Go back to the start', '/'],
    ['please open settings', '/settings'],
    ['open today', '/'],
  ])('"%s" opens %s', (said, to) => {
    expect(parseNavigation(said)?.to).toBe(to)
  })

  it.each(['how is my portfolio doing', 'portfolio', 'open lucky cement', 'what is in my holdings', 'open the pod bay doors', '', 'show me anything unusual'])(
    '"%s" is a question, not a page command',
    (said) => {
      expect(parseNavigation(said)).toBeNull()
    },
  )
})

describe('command palette list', () => {
  const run = () => undefined
  const items: PaletteItem[] = [
    { id: 'home', group: 'Pages', label: 'Go to Home', keywords: 'today overview', run },
    { id: 'portfolio', group: 'Pages', label: 'Go to Portfolio', keywords: 'treemap', run },
    { id: 'play', group: 'Actions', label: 'Play the briefing', keywords: 'listen audio', run },
    { id: 'stock-OGDC', group: 'Stocks', label: 'OGDC  Oil & Gas Development Company Limited', run },
  ]
  it('matches the start of every typed word, in the label or the keywords', () => {
    expect(matches(items[1], 'port')).toBe(true)
    expect(matches(items[1], 'go por')).toBe(true)
    expect(matches(items[1], 'tree')).toBe(true)
    expect(matches(items[1], 'ortfolio')).toBe(false)
    expect(matches(items[2], 'LISTEN')).toBe(true)
    expect(matches(items[0], '')).toBe(true)
  })
  it('keeps group order and never filters the server-searched stocks', () => {
    expect(arrange(items, '').map((i) => i.id)).toEqual(['home', 'portfolio', 'play', 'stock-OGDC'])
    expect(arrange(items, 'play').map((i) => i.id)).toEqual(['play', 'stock-OGDC'])
    expect(arrange([items[3], items[0]], '').map((i) => i.id)).toEqual(['home', 'stock-OGDC'])
  })
  it('moves the highlight with the arrow keys and wraps', () => {
    expect(moveActive(0, 3, 'ArrowDown')).toBe(1)
    expect(moveActive(2, 3, 'ArrowDown')).toBe(0)
    expect(moveActive(0, 3, 'ArrowUp')).toBe(2)
    expect(moveActive(1, 3, 'End')).toBe(2)
    expect(moveActive(2, 3, 'Home')).toBe(0)
    expect(moveActive(-1, 3, 'ArrowDown')).toBe(0)
    expect(moveActive(0, 0, 'ArrowDown')).toBe(-1)
  })
})

const pts = (...pairs: [string, number, number | null][]): ChartPoint[] =>
  pairs.map(([date, stock, index]) => ({ date, close: 300 * (stock / 100), index_close: index == null ? null : 150000 * (index / 100), stock, index }))

describe('stock chart maths', () => {
  const data = pts(['2026-11-24', 100, 100], ['2026-11-25', 104, 101], ['2026-11-26', 98, 103], ['2026-11-27', 112.3, 104])

  it('the value range always includes the starting line (100) and some breathing room', () => {
    const [lo, hi] = valueDomain(data)
    expect(lo).toBeLessThan(98)
    expect(hi).toBeGreaterThan(112.3)
    const flat = valueDomain(pts(['2026-11-24', 100, 100], ['2026-11-25', 100, 100]))
    expect(flat[1] - flat[0]).toBeGreaterThan(0)
  })

  it('picks round tick values', () => {
    expect(niceTicks(96, 114, 4)).toEqual([100, 105, 110])
    expect(niceTicks(99.2, 100.8, 4)).toEqual([99.5, 100, 100.5])
    expect(niceTicks(5, 5)).toEqual([5])
  })

  it('maps points to x and back, and keys step through the days', () => {
    const box = { left: 40, right: 10, top: 0, bottom: 0 }
    expect(xAt(0, 4, box, 250)).toBe(40)
    expect(xAt(3, 4, box, 250)).toBe(240)
    expect(nearestIndex(130, 4, box, 250)).toBe(1)
    expect(nearestIndex(-50, 4, box, 250)).toBe(0)
    expect(nearestIndex(900, 4, box, 250)).toBe(3)
    expect(stepIndex(0, 4, 'ArrowLeft')).toBe(0)
    expect(stepIndex(1, 4, 'ArrowRight')).toBe(2)
    expect(stepIndex(3, 4, 'ArrowRight')).toBe(3)
    expect(stepIndex(0, 20, 'PageDown')).toBe(5)
    expect(stepIndex(2, 20, 'PageUp')).toBe(0)
    expect(stepIndex(2, 4, 'Home')).toBe(0)
    expect(stepIndex(1, 4, 'End')).toBe(3)
  })

  it('words the summary and each reading with signs, units and the base day', () => {
    const summary = summarizeChart('OGDC', data, '1M')
    expect(summary).toContain('4 saved days from Tue 24 Nov to Fri 27 Nov')
    expect(summary).toContain('OGDC ended +12.30%')
    expect(summary).toContain('The KSE-100 ended +4.00%')
    expect(summary).toContain('highest saved close was Rs 336.90 on Fri 27 Nov')
    expect(summary).toContain('lowest Rs 294.00 on Thu 26 Nov')
    expect(readout('OGDC', data[2], '2026-11-24')).toBe('Thu 26 Nov: OGDC Rs 294.00, −2.00% since Tue 24 Nov. KSE-100 +3.00%.')
    expect(readout('OGDC', pts(['2026-11-24', 100, null])[0], '2026-11-24')).toContain('KSE-100 not available for this day')
    expect(summarizeChart('OGDC', [], '1M')).toMatch(/not enough saved days/)
  })

  it('groups unavailable ranges by their reason', () => {
    const notes = unavailableNotes({
      '1M': { enabled: true, why: null },
      '3M': { enabled: false, why: 'Same as 1M.' },
      '6M': { enabled: false, why: 'Same as 1M.' },
      '1Y': { enabled: false, why: 'Only 2 saved days.' },
    })
    expect(notes).toEqual([
      { keys: ['3M', '6M'], why: 'Same as 1M.' },
      { keys: ['1Y'], why: 'Only 2 saved days.' },
    ])
  })

  it('writes company size the way PSX figures are read', () => {
    expect(formatBigRs(1.24e12)).toBe('Rs 1.24 trillion')
    expect(formatBigRs(424046001)).toBe('Rs 424.05 million')
    expect(formatBigRs(5.5e9)).toBe('Rs 5.50 billion')
  })
})

describe('links from other websites', () => {
  it('only http(s) addresses become links', () => {
    expect(safeHttpUrl('https://www.brecorder.com/news/1')).toBe('https://www.brecorder.com/news/1')
    expect(safeHttpUrl('http://a.example/x')).toBe('http://a.example/x')
    for (const bad of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'ftp://a.example', '//a.example', 'not a url', '', null, undefined]) {
      expect(safeHttpUrl(bad)).toBeNull()
    }
  })
})
