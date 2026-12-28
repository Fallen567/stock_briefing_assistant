import { describe, expect, it } from 'vitest'
import { GestureEngine, type GestureFrame } from '@/lib/gestures/engine'

// SYNTHETIC frames shaped like a real webcam's: about 15 to 20 a second, some lost to motion blur.
const STEP = 60
const at = (t: number, x: number, y: number, more: Partial<GestureFrame> = {}): GestureFrame =>
  ({ t, hand: true, gesture: 'open_palm', score: 0.9, wrist: { x, y: y + 0.1 }, palm: { x, y }, ...more })
const lost = (t: number): GestureFrame => ({ t, hand: false, gesture: 'none', score: 0 })
const still = (t: number, n: number, x: number, y: number) => Array.from({ length: n }, (_, i) => at(t + i * STEP, x, y))
const actions = (e: GestureEngine, list: GestureFrame[]) => list.map((f) => e.feed(f).action).filter(Boolean)
/** Rest, move from a to b in 4 frames, rest. */
const move = (t: number, a: [number, number], b: [number, number]) => [
  ...still(t, 5, ...a),
  ...[1, 2, 3, 4].map((i) => at(t + (4 + i) * STEP, a[0] + ((b[0] - a[0]) * i) / 4, a[1] + ((b[1] - a[1]) * i) / 4)),
  ...still(t + 9 * STEP, 4, ...b),
]

describe('swipes with a real hand', () => {
  it('survives frames lost or misread because the hand is blurred', () => {
    const e = new GestureEngine()
    const list = [...still(0, 3, 0.7, 0.5), at(180, 0.62, 0.5), lost(240), lost(300), at(360, 0.45, 0.5, { gesture: 'none', score: 0 })]
    expect(actions(e, list)).toEqual(['next'])
  })
  it('follows the palm when only the hand flicks and the wrist stays', () => {
    const list = [0, 1, 2, 3, 4].map((i) => at(i * STEP, 0.65 - i * 0.06, 0.5, { wrist: { x: 0.55, y: 0.8 } }))
    expect(actions(new GestureEngine(), list)).toEqual(['next'])
  })
  it('bringing the hand back is not a second swipe, and the resting palm does not play the briefing', () => {
    const e = new GestureEngine()
    expect(actions(e, [...move(0, [0.7, 0.5], [0.4, 0.5]), ...move(900, [0.4, 0.5], [0.7, 0.5]), ...still(1800, 20, 0.7, 0.5)])).toEqual(['next'])
  })
  it('swiping again the same way works without lowering the hand', () => {
    const e = new GestureEngine()
    expect(actions(e, [...move(0, [0.7, 0.5], [0.4, 0.5]), ...move(840, [0.4, 0.5], [0.7, 0.5]), ...move(1700, [0.7, 0.5], [0.4, 0.5])])).toEqual(['next', 'next'])
  })
  const shape = (t: number, n: number, gesture: GestureFrame['gesture']) => Array.from({ length: n }, (_, i) => at(t + i * STEP, 0.5, 0.5, { gesture }))
  it('a fist that opens fast scrolls down; an open hand that closes fast scrolls up', () => {
    expect(actions(new GestureEngine(), [...shape(0, 4, 'closed_fist'), ...shape(240, 2, 'none'), ...shape(360, 4, 'open_palm')])).toEqual(['scroll_down'])
    expect(actions(new GestureEngine(), [...shape(0, 4, 'open_palm'), ...shape(240, 2, 'none'), ...shape(360, 4, 'closed_fist')])).toEqual(['scroll_up'])
  })
  it('a slow change, or one misread frame, does not scroll', () => {
    expect(actions(new GestureEngine(), [...shape(0, 4, 'closed_fist'), ...shape(240, 8, 'none'), ...shape(720, 4, 'open_palm')])).toEqual([])
    expect(actions(new GestureEngine(), [...shape(0, 6, 'open_palm'), ...shape(360, 1, 'closed_fist'), ...shape(420, 6, 'open_palm')])).toEqual([])
  })
  it('scrolls down again after closing slowly; the open hand afterwards never plays the briefing', () => {
    const e = new GestureEngine()
    const list = [
      ...shape(0, 4, 'closed_fist'), ...shape(240, 1, 'none'), ...shape(300, 30, 'open_palm'), // down, then the hand stays open 1.8 s
      ...shape(2100, 10, 'none'), ...shape(2700, 4, 'closed_fist'), // closed slowly: nothing
      ...shape(2940, 1, 'none'), ...shape(3000, 4, 'open_palm'), // down again
    ]
    expect(actions(e, list)).toEqual(['scroll_down', 'scroll_down'])
  })
  it('an open hand held for a second still plays the briefing', () => {
    expect(actions(new GestureEngine(), shape(0, 15, 'open_palm'))).toEqual([])
    expect(actions(new GestureEngine(), shape(0, 18, 'open_palm'))).toEqual(['toggle_play'])
  })
  it('a blurred pointing finger is not a swipe', () => {
    const point = (t: number, x: number) => at(t, x, 0.5, { gesture: 'pointing_up' })
    const blur = (t: number, x: number) => at(t, x, 0.5, { gesture: 'none', score: 0 })
    expect(actions(new GestureEngine(), [point(0, 0.8), blur(60, 0.7), blur(120, 0.6), blur(180, 0.5), blur(240, 0.4)])).toEqual([])
  })
  it('over empty space Ask waits longer, and a moving fingertip starts again', () => {
    const f = (t: number, x = 0.5): GestureFrame => ({ t, hand: true, gesture: 'pointing_up', score: 0.9, wrist: { x: 0.5, y: 0.6 }, tip: { x, y: 0.4 } })
    const e = new GestureEngine()
    const fed = (from: number, to: number, x?: number) => { const out = []; for (let t = from; t <= to; t += 100) out.push(e.feed(f(t, x), undefined, 1300).action); return out.filter(Boolean) }
    expect(fed(0, 1200)).toEqual([])
    expect(fed(1300, 2500, 0.65)).toEqual([])
    expect(fed(2600, 2600, 0.65)).toEqual(['select'])
  })
})
