import { describe, expect, it } from 'vitest'
import { GestureEngine, type GestureFrame, type GestureName } from '@/lib/gestures/engine'
import { pointerPosition } from '@/lib/gestures/pointer'

const frame = (t: number, gesture: GestureName = 'pointing_up', x = 0.5): GestureFrame =>
  ({ t, gesture, hand: true, score: 0.95, wrist: { x, y: 0.5 }, tip: { x, y: 0.43 } })

describe('merged stock gestures', () => {
  it('points for 800 ms on the same stock, and does not repeat after cooldown', () => {
    const e = new GestureEngine()
    for (let t = 0; t < 800; t += 100) expect(e.feed(frame(t), 'UBL').action).toBeNull()
    expect(e.feed(frame(800), 'UBL').action).toBe('select')
    for (let t = 900; t < 4000; t += 100) expect(e.feed(frame(t), 'UBL').action).toBeNull()
  })
  it('never selects empty space; starts a fresh dwell when the stock changes', () => {
    const e = new GestureEngine()
    for (let t = 0; t < 1000; t += 100) expect(e.feed(frame(t), null).action).toBeNull()
    for (let t = 1000; t < 1700; t += 100) expect(e.feed(frame(t), 'UBL').action).toBeNull()
    for (let t = 1700; t < 2500; t += 100) expect(e.feed(frame(t), 'HBL').action).toBeNull()
    expect(e.feed(frame(2500), 'HBL').action).toBe('select')
  })
  it('does not count missing frames as a continuous stock hold', () => {
    const e = new GestureEngine()
    e.feed(frame(0), 'UBL')
    e.feed(frame(100), 'UBL')
    expect(e.feed(frame(900), 'UBL').action).toBeNull()
    for (let t = 1000; t < 1700; t += 100) expect(e.feed(frame(t), 'UBL').action).toBeNull()
    expect(e.feed(frame(1700), 'UBL').action).toBe('select')
  })
  it('does not interpret fingertip pointing motion as a swipe', () => {
    const e = new GestureEngine()
    expect(e.feed(frame(0, 'pointing_up', 0.8), 'UBL').action).toBeNull()
    expect(e.feed(frame(100, 'pointing_up', 0.6), 'UBL').action).toBeNull()
    expect(e.feed(frame(200, 'pointing_up', 0.4), 'HBL').action).toBeNull()
  })
  it('rearms after release and can confirm a stock after cooldown', () => {
    const e = new GestureEngine()
    for (let t = 0; t <= 800; t += 100) e.feed(frame(t), 'UBL')
    for (let t = 900; t < 2000; t += 100) e.feed(frame(t, 'none'), null)
    for (let t = 2000; t < 2600; t += 100) expect(e.feed(frame(t, 'thumb_up'), null).action).toBeNull()
    expect(e.feed(frame(2600, 'thumb_up'), null).action).toBe('confirm')
  })
  it('keeps normal point-up Ask outside portfolio and preserves swipe direction', () => {
    const e = new GestureEngine()
    for (let t = 0; t < 600; t += 100) expect(e.feed(frame(t)).action).toBeNull() // a steady finger, frame by frame
    expect(e.feed(frame(600)).action).toBe('select')
    e.reset()
    e.feed(frame(0, 'open_palm', 0.8))
    e.feed(frame(100, 'open_palm', 0.65))
    expect(e.feed(frame(200, 'open_palm', 0.4)).action).toBe('next')
  })
  it('mirrors the camera x coordinate once and rejects other poses', () => {
    const left = pointerPosition(frame(0, 'pointing_up', 0.88), 1001, 801)
    const right = pointerPosition(frame(0, 'pointing_up', 0.12), 1001, 801)
    expect(left?.x).toBeCloseTo(0)
    expect(right?.x).toBeCloseTo(1000)
    expect(pointerPosition(frame(0, 'thumb_up'), 1001, 801)).toBeNull()
  })
})
