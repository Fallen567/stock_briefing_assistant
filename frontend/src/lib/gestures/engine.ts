/**
 * Camera gestures, the decision part (PLAN phase 11, proposal §6–7). Pure logic, no camera: it receives one
 * "frame" per video frame (what the hand-tracking model saw) and decides when that becomes an ACTION.
 *
 * Why this layer exists (HCI):
 * - Midas touch: a hand that happens to be open must not pause the briefing. A pose only counts after it is
 *   held still for `holdMs` (a ring fills while holding, so the user sees it coming and can drop the hand).
 * - After an action there is a `cooldownMs` pause, so one held pose never fires twice.
 * - A swipe is a quick sideways wrist movement, not a pose, so it is detected from motion. A moving hand is not
 *   "holding", so a swipe can never also count as an open-palm hold.
 * - Low-confidence frames (score below `minScore`) are treated as no gesture.
 *
 * Directions are the user's own: "swipe right" means the hand moves to the user's right. The camera sees the
 * user mirrored, so its x coordinate goes DOWN when the hand moves to the user's right.
 */

export type GestureName = 'open_palm' | 'thumb_up' | 'pointing_up' | 'closed_fist' | 'victory' | 'none'
export type GestureAction = 'toggle_play' | 'next' | 'previous' | 'confirm' | 'select'

export interface GestureFrame {
  /** Milliseconds, from performance.now() or a test clock. */
  t: number
  /** No hand in view: false. */
  hand: boolean
  gesture: GestureName
  /** The model's confidence for `gesture`, 0..1. */
  score: number
  /** The wrist position in the camera image, 0..1 (x: left edge 0 of the CAMERA image). */
  wrist?: { x: number; y: number }
}

export interface GestureOptions {
  holdMs: number
  cooldownMs: number
  minScore: number
  /** How far (share of the image width) the wrist must travel for a swipe. */
  swipeDistance: number
  /** ...within this time. */
  swipeWindowMs: number
  /** A hold is broken if the wrist moves more than this (share of the image) from where the hold started. */
  stillness: number
}

export const DEFAULT_GESTURE_OPTIONS: GestureOptions = {
  holdMs: 600,
  cooldownMs: 1200,
  minScore: 0.6,
  swipeDistance: 0.2,
  swipeWindowMs: 450,
  stillness: 0.06,
}

/** Which held pose does what. Swipes are separate (motion, not a pose). */
export const POSE_ACTIONS: Partial<Record<GestureName, GestureAction>> = {
  open_palm: 'toggle_play',
  thumb_up: 'confirm',
  pointing_up: 'select',
}

export interface GestureState {
  /** The pose being held right now (null when none counts). */
  holding: GestureName | null
  /** 0..1: how full the hold ring is. */
  progress: number
  /** True during the pause after an action. */
  coolingDown: boolean
  hand: boolean
}

export interface GestureStep {
  action: GestureAction | null
  /** What made the action: the pose, or 'swipe'. */
  cause: GestureName | 'swipe' | null
  state: GestureState
}

export class GestureEngine {
  private opts: GestureOptions
  private holdPose: GestureName | null = null
  private holdStart = 0
  private holdAt: { x: number; y: number } | null = null
  private latched = false
  private neutralSince: number | null = null
  private lastFrame = -Infinity
  private cooldownUntil = -Infinity
  private trail: { t: number; x: number; y: number }[] = []

  constructor(options: Partial<GestureOptions> = {}) {
    this.opts = { ...DEFAULT_GESTURE_OPTIONS, ...options }
  }

  setOptions(options: Partial<GestureOptions>): void {
    this.opts = { ...this.opts, ...options }
  }

  reset(): void {
    this.latched = false
    this.neutralSince = null
    this.lastFrame = this.cooldownUntil = -Infinity
    this.clearMotion()
  }

  private clearMotion(): void {
    this.holdPose = null
    this.holdAt = null
    this.trail = []
  }

  feed(f: GestureFrame): GestureStep {
    const o = this.opts
    const coolingDown = f.t < this.cooldownUntil
    const state = (holding: GestureName | null, progress: number): GestureState => ({
      holding,
      progress,
      coolingDown: f.t < this.cooldownUntil,
      hand: f.hand,
    })

    // Aimen's release gate: a continuous pose cannot trigger again after cooldown.
    // A stalled camera is neither evidence of a steady hand nor evidence of release.
    if (f.t - this.lastFrame > 200 || f.t < this.lastFrame) {
      this.clearMotion()
      this.neutralSince = null
    }
    this.lastFrame = f.t
    const pose = f.score >= o.minScore ? f.gesture : 'none'
    const action = POSE_ACTIONS[pose]
    if (!f.hand || !f.wrist || !action) {
      this.clearMotion()
      this.neutralSince ??= f.t
      if (f.t - this.neutralSince >= 250) this.latched = false
      return { action: null, cause: null, state: state(null, 0) }
    }

    this.neutralSince = null
    if (this.latched || coolingDown) return { action: null, cause: null, state: state(null, 0) }

    // Only an open palm can swipe. Moving a pointing finger must not navigate.
    if (pose !== 'open_palm') this.trail = []
    // 1. Swipe: the wrist travelled far enough sideways, quickly, and mostly horizontally.
    if (pose === 'open_palm') this.trail.push({ t: f.t, x: f.wrist.x, y: f.wrist.y })
    this.trail = this.trail.filter((p) => f.t - p.t <= o.swipeWindowMs)
    const first = this.trail[0] ?? f.wrist
    const dx = f.wrist.x - first.x
    const dy = f.wrist.y - first.y
    // (three or more frames: a hand that just appeared at the side is a jump, not a swipe)
    if (this.trail.length >= 3 && Math.abs(dx) >= o.swipeDistance && Math.abs(dx) > 2 * Math.abs(dy)) {
      this.fired(f.t)
      // camera x falls when the hand moves to the user's right
      return { action: dx < 0 ? 'next' : 'previous', cause: 'swipe', state: state(null, 0) }
    }

    // 2. Hold: the same confident pose, kept still.
    const moved = this.holdAt ? Math.hypot(f.wrist.x - this.holdAt.x, f.wrist.y - this.holdAt.y) : 0
    if (pose !== this.holdPose || moved > o.stillness) {
      this.holdPose = pose
      this.holdStart = f.t
      this.holdAt = { ...f.wrist }
      return { action: null, cause: null, state: state(pose, 0) }
    }
    const progress = Math.min((f.t - this.holdStart) / o.holdMs, 1)
    if (progress >= 1) {
      this.fired(f.t)
      return { action, cause: pose, state: state(null, 0) }
    }
    return { action: null, cause: null, state: state(pose, progress) }
  }

  private fired(t: number): void {
    this.cooldownUntil = t + this.opts.cooldownMs
    this.latched = true
    this.clearMotion()
  }
}

/** MediaPipe's category names -> ours. Anything else counts as no gesture. */
export function fromMediaPipe(category: string | undefined): GestureName {
  switch (category) {
    case 'Open_Palm':
      return 'open_palm'
    case 'Thumb_Up':
      return 'thumb_up'
    case 'Pointing_Up':
      return 'pointing_up'
    case 'Closed_Fist':
      return 'closed_fist'
    case 'Victory':
      return 'victory'
    default:
      return 'none'
  }
}
