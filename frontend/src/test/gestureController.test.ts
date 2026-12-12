import { describe, expect, it } from 'vitest'
import { GestureController } from '../gesture/gestureController'
import type { GestureFrame, HandResult } from '../gesture/kit/types'

const frame = (t: number, pose: string | null, swipe?: string): GestureFrame => ({
  t, hands: pose === null ? [] : [{ id: 1, pose, confidence: 0.9, velocity: { x: 0, y: 0 }, features: { openness: 1 } } as HandResult],
  twoHand: { present: false, distance: 0, angle: 0, zoom: 1 },
  events: swipe ? [{ name: swipe, kind: 'motion', hand: 1, t }] : [],
})

describe('gesture controller', () => {
  it('fires an open palm once until released, then rearms', () => {
    const c = new GestureController()
    for (let t = 0; t < 500; t += 50) expect(c.update(frame(t, 'open')).command).toBeNull()
    expect(c.update(frame(500, 'open')).command).toBe('toggle-briefing')
    for (let t = 550; t <= 1500; t += 50) expect(c.update(frame(t, 'open')).command).toBeNull()
    for (let t = 1550; t <= 1850; t += 50) c.update(frame(t, null))
    for (let t = 1900; t < 2400; t += 50) expect(c.update(frame(t, 'open')).command).toBeNull()
    expect(c.update(frame(2400, 'open')).command).toBe('toggle-briefing')
  })
  it('prioritizes swipe and blocks the subsequent open-palm action', () => {
    const c = new GestureController()
    c.update(frame(0, 'open'))
    expect(c.update(frame(50, 'open', 'swipe-left')).command).toBe('previous-section')
    for (let t = 100; t < 2000; t += 50) expect(c.update(frame(t, 'open')).command).toBeNull()
  })
  it('requires 800 ms of continuous pointing', () => {
    const c = new GestureController()
    for (let t = 0; t < 800; t += 50) expect(c.update(frame(t, 'point')).command).toBeNull()
    expect(c.update(frame(800, 'point')).command).toBe('select')
  })
  it('does not select empty space in target-aware mode', () => {
    const c = new GestureController()
    for (let t = 0; t <= 1200; t += 50) expect(c.update(frame(t, 'point'), null).command).toBeNull()
  })
  it('restarts dwell when the pointed stock changes', () => {
    const c = new GestureController()
    for (let t = 0; t < 600; t += 50) expect(c.update(frame(t, 'point'), 'tile:HBL').command).toBeNull()
    for (let t = 600; t < 1400; t += 50) expect(c.update(frame(t, 'point'), 'tile:LUCK').command).toBeNull()
    expect(c.update(frame(1400, 'point'), 'tile:LUCK').command).toBe('select')
  })
  it('resets dwell if pointing leaves a stock', () => {
    const c = new GestureController()
    for (let t = 0; t < 600; t += 50) c.update(frame(t, 'point'), 'tile:LUCK')
    c.update(frame(600, 'point'), null)
    for (let t = 650; t < 1450; t += 50) expect(c.update(frame(t, 'point'), 'tile:LUCK').command).toBeNull()
    expect(c.update(frame(1450, 'point'), 'tile:LUCK').command).toBe('select')
  })
  it('detects thumbs up and right swipe in independent sessions', () => {
    const c = new GestureController()
    for (let t = 0; t < 500; t += 50) expect(c.update(frame(t, 'thumbs-up')).command).toBeNull()
    expect(c.update(frame(500, 'thumbs-up')).command).toBe('confirm')
    expect(new GestureController().update(frame(0, 'open', 'swipe-right')).command).toBe('next-section')
  })
  it('does not treat a gap in camera frames as continuous holding', () => {
    const c = new GestureController()
    c.update(frame(0, 'open'))
    expect(c.update(frame(800, 'open')).command).toBeNull()
  })
})
