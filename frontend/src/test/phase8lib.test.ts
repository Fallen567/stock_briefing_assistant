import { bannedIn } from './banned'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CalendarNotice, RelationCell, RelationPoint } from '@/lib/api'
import {
  applyToDocument, DEFAULT_APP_SETTINGS, getAppSettings, parseSettings, reloadAppSettings, resetAppSettings, SETTINGS_KEY, updateAppSettings,
} from '@/lib/appSettings'
import { describeCandle, summarizeCandles } from '@/lib/candles'
import {
  corrFill, corrWords, describeCell, describePoint, formatCorr, groupByDay, monthGrid, monthTitle, moveInGrid, nextPoint, placeLabels, scatterDomain, shiftMonth,
} from '@/lib/relations'
import { buildTrend, describeTrend, FREQ_HIGH, FREQ_LOW, MAX_NOTES, pickIndices, Sonifier, type AudioContextLike, type OscillatorLike } from '@/lib/sonify'

// ------------------------------------------------------------------ heatmap helpers
describe('correlation colours and words', () => {
  it('is grey at zero and strongest at the ends, in both modes', () => {
    expect(corrFill(0, 'light')).toBe('rgb(228, 232, 239)')
    expect(corrFill(1, 'light')).not.toBe(corrFill(0, 'light'))
    expect(corrFill(-1, 'dark')).not.toBe(corrFill(1, 'dark'))
    expect(corrFill(5, 'light')).toBe(corrFill(1, 'light')) // clamped
    expect(corrFill(null, 'light')).toBe('transparent') // nothing is coloured without a number
  })
  it('always prints a sign and a real minus', () => {
    expect(formatCorr(0.824)).toBe('+0.82')
    expect(formatCorr(-0.31)).toBe('−0.31')
    expect(formatCorr(0.001)).toBe('0.00')
  })
  it('uses the same cut-offs as the backend', () => {
    expect(corrWords(0.85)).toBe('very strongly together')
    expect(corrWords(0.6)).toBe('strongly together')
    expect(corrWords(-0.3)).toBe('moderately in opposite directions')
    expect(corrWords(0.1)).toBe('only weakly together')
  })
  it('a not-ready cell says how far along it is and carries no correlation number', () => {
    const c: RelationCell = { a: 'OGDC', b: 'HBL', r: null, n: 23, ready: false, self: false }
    const text = describeCell(c, 60)
    expect(text).toContain('23 of 60')
    expect(text).not.toMatch(/[+−]\d\.\d\d|correlation [+−0-9]/)
  })
  it('a ready cell names both stocks, the number and the count', () => {
    const c: RelationCell = { a: 'OGDC', b: 'HBL', r: 0.71, n: 60, ready: true, self: false }
    expect(describeCell(c, 60)).toBe('OGDC and HBL: correlation +0.71, moved strongly together, from 60 paired daily changes.')
  })
})

describe('grid keys', () => {
  it('stops at the edges and Home/End go to the row ends', () => {
    expect(moveInGrid(0, 0, 4, 'ArrowUp')).toEqual([0, 0])
    expect(moveInGrid(3, 3, 4, 'ArrowDown')).toEqual([3, 3])
    expect(moveInGrid(1, 1, 4, 'ArrowRight')).toEqual([1, 2])
    expect(moveInGrid(1, 2, 4, 'Home')).toEqual([1, 0])
    expect(moveInGrid(1, 2, 4, 'End')).toEqual([1, 3])
  })
})

// ------------------------------------------------------------------ scatter helpers
const pt = (symbol: string, v: number, r: number): RelationPoint => ({ symbol, name: symbol, n: 60, ready: true, volatility_pct: v, return_pct: r, from: '2026-09-01', to: '2026-11-27' })

describe('scatter helpers', () => {
  it('always keeps the no-change line in view and leaves room around the points', () => {
    const d = scatterDomain([{ volatility_pct: 1, return_pct: 4 }, { volatility_pct: 2, return_pct: 9 }])
    expect(d.y[0]).toBeLessThan(0)
    expect(d.y[1]).toBeGreaterThan(9)
    expect(d.x[0]).toBe(0)
    expect(d.x[1]).toBeGreaterThan(2)
  })
  it('places every label, none on top of another', () => {
    const pts = [{ symbol: 'OGDC', x: 100, y: 100 }, { symbol: 'PPL', x: 104, y: 103 }, { symbol: 'MARI', x: 98, y: 98 }, { symbol: 'HBL', x: 102, y: 105 }, { symbol: 'LUCK', x: 300, y: 50 }]
    const placed = placeLabels(pts, 400, 40)
    expect(placed).toHaveLength(5)
    const boxes = placed.map((p) => {
      const w = p.symbol.length * 7.5 + 4
      return { x0: p.anchor === 'start' ? p.lx : p.lx - w, x1: p.anchor === 'start' ? p.lx + w : p.lx, y0: p.ly - 7, y1: p.ly + 7, s: p.symbol }
    })
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]
        const b = boxes[j]
        expect(a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0, `${a.s} overlaps ${b.s}`).toBe(false)
      }
  })
  it('flips a label to the left of a point near the right edge', () => {
    const [p] = placeLabels([{ symbol: 'ENGROH', x: 395, y: 50 }], 400, 40)
    expect(p.anchor).toBe('end')
  })
  it('arrow keys visit points in order of swing (left/right) and change (up/down)', () => {
    const pts = [pt('A', 1, 5), pt('B', 2, -3), pt('C', 3, 1)]
    expect(nextPoint(pts, -1, 'Home')).toBe(0)
    expect(nextPoint(pts, 0, 'ArrowRight')).toBe(1)
    expect(nextPoint(pts, 2, 'ArrowRight')).toBe(2)
    expect(nextPoint(pts, 1, 'ArrowUp')).toBe(2) // B(-3) -> C(+1)
    expect(nextPoint(pts, 2, 'ArrowUp')).toBe(0) // C(+1) -> A(+5)
    expect(nextPoint(pts, 0, 'End')).toBe(2)
  })
  it('describes a point with its period, and never as good or bad', () => {
    const t = describePoint(pt('OGDC', 1.234, -2.5))
    expect(t).toContain('typical daily swing 1.23%')
    expect(t).toContain('−2.50%')
    expect(t).not.toMatch(/\b(good|bad|safe|risky|best|worst)\b/i)
    expect(describePoint({ symbol: 'PPL', name: 'PPL', n: 12, ready: false })).toBe('PPL: collecting, 12 daily changes saved so far.')
  })
})

// ------------------------------------------------------------------ calendar helpers
const notice = (symbol: string, date: string, label: CalendarNotice['label'] = 'results'): CalendarNotice => ({ symbol, name: symbol, date, title: 'Notice', url: null, label })

describe('notice calendar helpers', () => {
  it('lays a month out in whole Monday-first weeks', () => {
    const weeks = monthGrid('2026-12', [notice('OGDC', '2026-12-01'), notice('HBL', '2026-12-01'), notice('FFC', '2026-12-31')])
    expect(weeks.every((w) => w.length === 7)).toBe(true)
    expect(weeks[0][0].date).toBe('2026-11-30') // 1 Dec 2026 is a Tuesday
    expect(weeks[0][1]).toMatchObject({ date: '2026-12-01', inMonth: true })
    expect(weeks[0][1].notices.map((n) => n.symbol)).toEqual(['OGDC', 'HBL'])
    const last = weeks[weeks.length - 1]
    expect(last.find((d) => d.date === '2026-12-31')?.notices).toHaveLength(1)
    expect(weeks[0][0].inMonth).toBe(false)
    expect(weeks.flat().filter((d) => d.inMonth)).toHaveLength(31)
  })
  it('a month that starts on Monday has no leading days', () => {
    expect(monthGrid('2026-06', [])[0][0]).toMatchObject({ date: '2026-06-01', inMonth: true })
  })
  it('shifts across years and titles the month', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(monthTitle('2026-12')).toBe('December 2026')
  })
  it('groups by publication day in date order', () => {
    const g = groupByDay([notice('A', '2026-12-05'), notice('B', '2026-12-01'), notice('C', '2026-12-05')])
    expect(g.map((d) => [d.date, d.items.length])).toEqual([['2026-12-01', 1], ['2026-12-05', 2]])
  })
})

// ------------------------------------------------------------------ sonification
class FakeOsc implements OscillatorLike {
  type = 'sine'
  frequency = { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() }
  onended: (() => void) | null = null
  started = false
  stopped = false
  connect = vi.fn()
  disconnect = vi.fn()
  start() {
    this.started = true
  }
  stop() {
    this.stopped = true
  }
}
class FakeCtx implements AudioContextLike {
  currentTime = 0
  destination = {}
  oscs: FakeOsc[] = []
  pans: number[] = []
  closed = false
  createOscillator() {
    const o = new FakeOsc()
    this.oscs.push(o)
    return o
  }
  createGain() {
    return { gain: { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect: vi.fn() }
  }
  createStereoPanner() {
    return { pan: { value: 0, setValueAtTime: (v: number) => this.pans.push(v), linearRampToValueAtTime: vi.fn() }, connect: vi.fn() }
  }
  resume = vi.fn(async () => undefined)
  close = vi.fn(async () => {
    this.closed = true
  })
}

describe('sonification maths', () => {
  it('uses every point up to 30 notes, otherwise 30 evenly spaced including both ends', () => {
    expect(pickIndices(5)).toEqual([0, 1, 2, 3, 4])
    const idx = pickIndices(90)
    expect(idx).toHaveLength(MAX_NOTES)
    expect(idx[0]).toBe(0)
    expect(idx[idx.length - 1]).toBe(89)
    expect([...idx].sort((a, b) => a - b)).toEqual(idx)
  })
  it('maps the lowest close to 220 Hz and the highest to 880 Hz, panning left to right over about 3 seconds', () => {
    const spec = buildTrend([10, 20, 15, 30])!
    const f = spec.notes.map((n) => n.freq)
    expect(Math.min(...f)).toBe(FREQ_LOW)
    expect(Math.max(...f)).toBe(FREQ_HIGH)
    expect(spec.notes[0].pan).toBe(-1)
    expect(spec.notes[3].pan).toBe(1)
    expect(spec.notes[3].at).toBeLessThan(spec.duration)
    expect(spec.duration).toBe(3)
    expect(spec.rising).toBe(true)
    expect(buildTrend([30, 20, 10])!.rising).toBe(false)
  })
  it('a flat series is a steady middle tone, and fewer than two points make no sound', () => {
    const f = buildTrend([5, 5, 5])!.notes.map((n) => n.freq)
    expect(new Set(f).size).toBe(1)
    expect(f[0]).toBe(550)
    expect(buildTrend([5])).toBeNull()
    expect(buildTrend([1, NaN, 3])).toBeNull()
  })
  it('describes the trend in words with the period, the change, and how to read the sound', () => {
    const t = describeTrend('OGDC', [{ date: '2026-11-24', value: 300 }, { date: '2026-11-25', value: 330 }, { date: '2026-11-26', value: 315 }])
    expect(t).toContain('ended higher')
    expect(t).toContain('+5.00%')
    expect(t).toContain('left ear to the right ear')
    expect(bannedIn(t)).toEqual([])
    expect(describeTrend('X', [{ date: '2026-11-24', value: 1 }])).toContain('fewer than two')
  })
})

describe('the sonifier', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('plays, reports each note position, ends by itself and releases the audio context', () => {
    const ctx = new FakeCtx()
    const s = new Sonifier(() => ctx)
    const spec = buildTrend([1, 2, 3, 4, 5])!
    const seen: (number | null)[] = []
    s.subscribe(() => seen.push(s.getState().position))
    expect(s.play(spec, 'chart-1')).toBe(true)
    expect(s.getState()).toMatchObject({ status: 'playing', owner: 'chart-1' })
    expect(ctx.oscs.length).toBe(1 + 5) // the start tick plus one tone per note
    expect(ctx.pans).toEqual([-1, -0.5, 0, 0.5, 1])
    vi.advanceTimersByTime(3300)
    expect(s.getState().status).toBe('idle')
    expect(ctx.closed).toBe(true)
    expect(seen.filter((p) => p !== null)).toEqual(expect.arrayContaining([0, 1, 2, 3, 4]))
    expect(vi.getTimerCount()).toBe(0)
  })
  it('stop silences at once: oscillators stopped, timers cleared, context closed', () => {
    const ctx = new FakeCtx()
    const s = new Sonifier(() => ctx)
    s.play(buildTrend([1, 2, 3])!, 'a')
    s.stop()
    expect(s.getState()).toMatchObject({ status: 'idle', position: null, owner: null })
    expect(ctx.oscs.every((o) => o.stopped)).toBe(true)
    expect(ctx.closed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('never overlaps: starting a second sound ends the first completely', () => {
    const first = new FakeCtx()
    const second = new FakeCtx()
    const queue = [first, second]
    const s = new Sonifier(() => queue.shift()!)
    s.play(buildTrend([1, 2, 3])!, 'a')
    s.play(buildTrend([3, 2, 1])!, 'b')
    expect(first.closed).toBe(true)
    expect(first.oscs.every((o) => o.stopped)).toBe(true)
    expect(second.closed).toBe(false)
    expect(s.getState().owner).toBe('b')
    vi.advanceTimersByTime(100) // the first sound's timers must not move the second one's marker
    expect(s.getState().owner).toBe('b')
    s.stop()
  })
  it('is safe where Web Audio is missing or throws', () => {
    const none = new Sonifier(() => null)
    expect(none.play(buildTrend([1, 2])!, 'a')).toBe(false)
    expect(none.getState().status).toBe('idle')
    expect(none.getState().note).toMatch(/cannot play audio/)
    const broken = new FakeCtx()
    broken.createOscillator = () => {
      throw new Error('boom')
    }
    const s = new Sonifier(() => broken)
    expect(s.play(buildTrend([1, 2])!, 'a')).toBe(false)
    expect(broken.closed).toBe(true)
    expect(s.getState().note).toMatch(/could not be played/)
  })
  it('stop is harmless when nothing is playing', () => {
    const s = new Sonifier(() => new FakeCtx())
    expect(() => s.stop()).not.toThrow()
  })
})

// ------------------------------------------------------------------ candles wording
describe('candlestick wording', () => {
  const c = { date: '2026-11-24', open: 100, high: 104, low: 98, close: 103 }
  it('states open, high, low, close and the direction with an arrow and sign', () => {
    const t = describeCandle('OGDC', c)
    expect(t).toContain('opened Rs 100.00')
    expect(t).toContain('▲ +3.00% from the open')
    expect(describeCandle('OGDC', { ...c, close: 97 })).toContain('▼ −3.00%')
  })
  it('summarises only the days it was given', () => {
    const t = summarizeCandles('OGDC', [c, { ...c, date: '2026-11-25', high: 110 }], '1M')
    expect(t).toContain('2 days with saved open, high, low and close')
    expect(t).toContain('highest price was Rs 110.00')
  })
})

// ------------------------------------------------------------------ settings storage
describe('app settings', () => {
  beforeEach(() => {
    localStorage.clear()
    reloadAppSettings()
  })
  afterEach(() => vi.restoreAllMocks())

  it('ignores anything invalid and falls back to the defaults', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_APP_SETTINGS)
    expect(parseSettings('not json')).toEqual(DEFAULT_APP_SETTINGS)
    expect(parseSettings(JSON.stringify({ textSize: 999, contrast: 'yes', motion: 'sideways', sensitivity: 'max', chartStyle: 'pie', sonify: 1 }))).toEqual(DEFAULT_APP_SETTINGS)
    expect(parseSettings(JSON.stringify({ textSize: 130, contrast: true, sensitivity: 'high' }))).toMatchObject({ textSize: 130, contrast: true, sensitivity: 'high', motion: 'device' })
  })
  it('saves each change, writes data attributes on <html>, and reloads them', () => {
    updateAppSettings({ textSize: 115, contrast: true, motion: 'reduced', chartStyle: 'candles', sonify: false, sensitivity: 'low' })
    const html = document.documentElement
    expect(html.dataset.text).toBe('115')
    expect(html.dataset.contrast).toBe('more')
    expect(html.dataset.motion).toBe('reduced')
    expect(JSON.parse(localStorage.getItem(SETTINGS_KEY)!)).toMatchObject({ textSize: 115, sensitivity: 'low', chartStyle: 'candles', sonify: false })
    reloadAppSettings()
    expect(getAppSettings()).toMatchObject({ textSize: 115, contrast: true, sonify: false })
    resetAppSettings()
    expect(getAppSettings()).toEqual(DEFAULT_APP_SETTINGS)
    expect(html.dataset.text).toBe('100')
    expect(html.dataset.contrast).toBe('normal')
  })
  it('keeps working when storage is blocked (reads and writes both throw)', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    expect(() => reloadAppSettings()).not.toThrow()
    expect(() => updateAppSettings({ textSize: 130 })).not.toThrow()
    expect(getAppSettings().textSize).toBe(130) // still applied for this visit
    expect(document.documentElement.dataset.text).toBe('130')
    expect(() => applyToDocument(DEFAULT_APP_SETTINGS)).not.toThrow()
    updateAppSettings({ textSize: 100 })
  })
})
