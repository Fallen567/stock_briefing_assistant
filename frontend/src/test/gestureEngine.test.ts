import { describe, expect, it } from 'vitest'
import {
  fromMediaPipe,
  GestureEngine,
  type GestureFrame,
  type GestureName,
} from '@/lib/gestures/engine'

// SYNTHETIC hand-tracking frames (test data only): 30 frames a second.
const FPS = 1000 / 30

function frames(
  n: number,
  from: number,
  f: (i: number) => Partial<GestureFrame>,
): GestureFrame[] {
  return Array.from({ length: n }, (_, i) => ({
    t: from + i * FPS,
    hand: true,
    gesture: 'none',
    score: 0.9,
    wrist: { x: 0.5, y: 0.5 },
    ...f(i),
  }))
}

const pose = (
  g: GestureName,
  n: number,
  from = 0,
  score = 0.9,
) => frames(n, from, () => ({ gesture: g, score }))

const POSE_OF = { thumb_up: 'confirm', open_palm: 'toggle_play' } as const

function run(engine: GestureEngine, list: GestureFrame[]) {
  return list
    .map((f) => engine.feed(f))
    .filter((s) => s.action)
    .map((s) => `${s.action}:${s.cause}`)
}

describe('gesture engine', () => {
  it('a pose only counts after it is held still for the hold time (Midas touch); the open palm waits a full second', () => {
    const e = new GestureEngine({ holdMs: 600 })

    // A third of a second: no action.
    expect(run(e, pose('open_palm', 10))).toEqual([])

    expect(
      run(new GestureEngine({ holdMs: 600 }), pose('open_palm', 25)),
    ).toEqual([])
    expect(
      run(new GestureEngine({ holdMs: 600 }), pose('open_palm', 32)),
    ).toEqual(['toggle_play:open_palm'])
  })

  it('shows hold progress so the user sees it coming', () => {
    const e = new GestureEngine({ holdMs: 600 })
    const steps = pose('thumb_up', 12).map((f) => e.feed(f))

    expect(steps[0].state).toMatchObject({
      holding: 'thumb_up',
      progress: 0,
    })

    expect(steps[11].state.progress).toBeGreaterThan(0.5)
    expect(steps[11].state.progress).toBeLessThan(1)
  })

  it('fires once per hold, then cools down', () => {
    const e = new GestureEngine({
      holdMs: 600,
      cooldownMs: 1200,
    })

    // Holding the palm produces only one action.
    expect(run(e, pose('open_palm', 60))).toEqual([
      'toggle_play:open_palm',
    ])

    // Continuing to hold must not trigger another action,
    // even after the cooldown expires.
    expect(run(e, pose('open_palm', 25, 2600))).toEqual([])

    // Simulate releasing the gesture.
    e.feed({
      t: 3500,
      hand: false,
      gesture: 'none',
      score: 0,
    })

    e.feed({
      t: 3700,
      hand: false,
      gesture: 'none',
      score: 0,
    })

    // A new gesture after release should trigger again.
    expect(run(e, pose('open_palm', 32, 4000))).toEqual([
      'toggle_play:open_palm',
    ])
  })

  // Safeguards from the teammate's gesture engine, kept so the merged engine never loses them.
  it('requires a release even after several cooldowns', () => {
    const e = new GestureEngine()
    expect(run(e, pose('open_palm', 151))).toEqual(['toggle_play:open_palm'])
    run(e, frames(3, 5100, () => ({ hand: false })))
    expect(run(e, pose('open_palm', 30, 5200))).toEqual([])
  })

  it('does not count a camera stall as dwell time', () => {
    for (const g of ['thumb_up', 'open_palm'] as const) {
      const e = new GestureEngine()
      run(e, pose(g, 6))
      // the camera freezes for about a second; the pose seen after it must be held afresh
      expect(run(e, pose(g, 5, 1200))).toEqual([])
      expect(run(e, pose(g, 40, 1200 + 5 * FPS))).toEqual([`${POSE_OF[g]}:${g}`])
    }
  })

  it('rejects pointing and uncertain swipes', () => {
    for (const gesture of ['pointing_up', 'open_palm'] as const) {
      const motion = frames(8, 0, (i) => ({ gesture, score: gesture === 'open_palm' ? 0.3 : 0.9, wrist: { x: i * 0.06, y: 0.5 } }))
      expect(run(new GestureEngine(), motion)).toEqual([])
    }
  })

  it('maps each pose to its action', () => {
    expect(run(new GestureEngine(), pose('thumb_up', 25))).toEqual([
      'confirm:thumb_up',
    ])

    expect(run(new GestureEngine(), pose('pointing_up', 25))).toEqual([
      'select:pointing_up',
    ])

    // Closed fist is not mapped to an action.
    expect(run(new GestureEngine(), pose('closed_fist', 40))).toEqual([])
  })

  it('ignores low-confidence frames', () => {
    expect(
      run(
        new GestureEngine({ minScore: 0.6 }),
        pose('open_palm', 40, 0, 0.4),
      ),
    ).toEqual([])
  })

  it('a hand that moves while open is not holding', () => {
    const wobble = frames(40, 0, (i) => ({
      gesture: 'open_palm',
      wrist: {
        x: 0.4 + (i % 2) * 0.1,
        y: 0.5,
      },
    }))

    expect(
      run(new GestureEngine({ stillness: 0.06 }), wobble),
    ).toEqual([])
  })

  it('a quick sideways movement is a swipe, in the user’s own direction', () => {
    // Camera coordinates are mirrored.
    // Decreasing x represents movement to the user's right.

    const right = frames(8, 0, (i) => ({
      gesture: 'open_palm',
      wrist: {
        x: 0.7 - i * 0.05,
        y: 0.5,
      },
    }))

    expect(run(new GestureEngine(), right)).toEqual(['next:swipe'])

    const left = frames(8, 0, (i) => ({
      gesture: 'open_palm',
      wrist: {
        x: 0.3 + i * 0.05,
        y: 0.5,
      },
    }))

    expect(run(new GestureEngine(), left)).toEqual(['previous:swipe'])
  })

  it('a slow drift or a vertical movement is not a swipe', () => {
    const slow = frames(60, 0, (i) => ({
      wrist: {
        x: 0.7 - i * 0.005,
        y: 0.5,
      },
    }))

    expect(run(new GestureEngine(), slow)).toEqual([])

    const down = frames(8, 0, (i) => ({
      wrist: {
        x: 0.5 - i * 0.03,
        y: 0.2 + i * 0.09,
      },
    }))

    expect(run(new GestureEngine(), down)).toEqual([])
  })

  it('a hand that just appears at the side is not a swipe', () => {
    const e = new GestureEngine()

    e.feed({
      t: 0,
      hand: false,
      gesture: 'none',
      score: 0,
    })

    expect(
      e.feed({
        t: 33,
        hand: true,
        gesture: 'open_palm',
        score: 0.9,
        wrist: { x: 0.9, y: 0.5 },
      }).action,
    ).toBeNull()

    expect(
      e.feed({
        t: 66,
        hand: true,
        gesture: 'open_palm',
        score: 0.9,
        wrist: { x: 0.6, y: 0.5 },
      }).action,
    ).toBeNull()
  })

  it('losing the hand resets a hold', () => {
    const e = new GestureEngine({ holdMs: 600 })

    run(e, pose('open_palm', 15))

    e.feed({
      t: 600,
      hand: false,
      gesture: 'none',
      score: 0,
    })

    expect(run(e, pose('open_palm', 10, 633))).toEqual([])
  })

  it('reads MediaPipe category names', () => {
    expect(fromMediaPipe('Open_Palm')).toBe('open_palm')
    expect(fromMediaPipe('Thumb_Down')).toBe('none')
    expect(fromMediaPipe(undefined)).toBe('none')
  })
})