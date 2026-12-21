/**
 * Camera gestures, the decision part (PLAN phase 11, proposal §6–7). Pure logic, no camera: it receives one
 * "frame" per video frame (what the hand-tracking model saw) and decides when that becomes an ACTION.
 *
 * Why this layer exists (HCI):
 * - Midas touch: a hand that happens to be open must not pause the briefing. A pose only counts after it is
 *   held still for `holdMs` (a ring fills while holding, so the user sees it coming and can drop the hand).
 * - After an action there is a `cooldownMs` pause, so one held pose never fires twice.
 * - A swipe is a quick movement of an open hand, not a pose, so it is detected from motion. A moving hand is not
 *   "holding", so a swipe can never also count as an open-palm hold.
 * - A fast hand is blurred, and the model loses it for a frame or two. A short gap is bridged, so a real swipe counts.
 * - Moving the hand back after a swipe is not a second swipe: the opposite direction waits a moment.
 * - Up and down scroll. Raising or lowering the arm looks the same, so these must start from a still hand and end
 *   with the hand still in view.
 * - Low-confidence frames (score below `minScore`) are treated as no gesture.
 *
 * Directions are the user's own: "swipe right" means the hand moves to the user's right. The camera sees the
 * user mirrored, so its x coordinate goes DOWN when the hand moves to the user's right.
 */

export type GestureName = 'open_palm' | 'thumb_up' | 'pointing_up' | 'closed_fist' | 'victory' | 'none'
export type GestureAction = 'toggle_play' | 'next' | 'previous' | 'scroll_down' | 'scroll_up' | 'confirm' | 'select'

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
  /** The middle of the palm. Swipes follow it: the wrist hardly moves when someone flicks their hand. */
  palm?: { x: number; y: number }
  /** Index fingertip, in the original (unmirrored) camera image. */
  tip?: { x: number; y: number }
}

export interface GestureOptions {
  holdMs: number
  cooldownMs: number
  minScore: number
  /** How far (share of the image) the palm must travel for a swipe. */
  swipeDistance: number
  /** ...within this time. */
  swipeWindowMs: number
  /** Pause after a swipe: shorter, so several swipes in a row feel natural. */
  swipeCooldownMs: number
  /** After a swipe, the opposite direction is ignored this long (the hand is only coming back). */
  returnMs: number
  /** The hand may be lost this long (motion blur) without losing the swipe. */
  bridgeMs: number
  /** A hold is broken if the wrist moves more than this (share of the image) from where the hold started. */
  stillness: number
}

export const DEFAULT_GESTURE_OPTIONS: GestureOptions = {
  holdMs: 600,
  cooldownMs: 1200,
  minScore: 0.6,
  swipeDistance: 0.18,
  swipeWindowMs: 500,
  swipeCooldownMs: 700,
  returnMs: 1500,
  bridgeMs: 250,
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

type Swipe = Extract<GestureAction, 'next' | 'previous' | 'scroll_down' | 'scroll_up'>
const OPPOSITE: Record<Swipe, Swipe> = { next: 'previous', previous: 'next', scroll_down: 'scroll_up', scroll_up: 'scroll_down' }
const TRAIL_MS = 1200

export class GestureEngine {
  private opts: GestureOptions
  private holdPose: GestureName | null = null
  private holdStart = 0
  private holdAt: { x: number; y: number } | null = null
  private cooldownUntil = -Infinity
  private trail: { t: number; x: number; y: number }[] = []
  private holdTarget: string | null | undefined
  private lastFrame = -Infinity
  private latched: GestureName | null = null
  private releaseStart: number | null = null
  private lastOpen = -Infinity
  private lastHand = -Infinity
  private handSince = -Infinity
  private swipeBlockedUntil = -Infinity
  private lastSwipe: { action: Swipe; t: number } | null = null

  constructor(options: Partial<GestureOptions> = {}) {
    this.opts = { ...DEFAULT_GESTURE_OPTIONS, ...options }
  }

  setOptions(options: Partial<GestureOptions>): void {
    this.opts = { ...this.opts, ...options }
  }

  reset(): void {
    this.cancelHold()
    this.cooldownUntil = -Infinity
    this.lastFrame = -Infinity
    this.latched = null
    this.releaseStart = null
    this.lastOpen = this.lastHand = this.handSince = this.swipeBlockedUntil = -Infinity
    this.lastSwipe = null
  }

  /** Cancel a pending action without rearming a pose that already fired. */
  cancelHold(): void {
    this.dropHold()
    this.trail = []
  }

  private dropHold(): void {
    this.holdPose = null
    this.holdAt = null
    this.holdTarget = undefined
  }

  /**
   * `pointTarget`: the control under the pointer; null = nothing there, and pointing does nothing;
   * undefined = nothing there, and a held point opens Ask (after `askHoldMs`, when given).
   */
  feed(f: GestureFrame, pointTarget?: string | null, askHoldMs?: number): GestureStep {
    const o = this.opts
    const coolingDown = f.t < this.cooldownUntil
    const state = (holding: GestureName | null, progress: number): GestureState => ({
      holding,
      progress,
      coolingDown: f.t < this.cooldownUntil,
      hand: f.hand,
    })

    const pose = f.hand && f.score >= o.minScore ? f.gesture : 'none'
    // A lost/slow frame cannot complete a stock dwell.
    if (pointTarget !== undefined && (f.t - this.lastFrame > 300 || f.t < this.lastFrame)) this.cancelHold()
    this.lastFrame = f.t

    // A held pose fires once, not once per cooldown. Brief classification flickers do not rearm it.
    if (this.latched) {
      if (pose === this.latched) this.releaseStart = null
      else {
        this.releaseStart ??= f.t
        if (f.t - this.releaseStart >= 150) {
          this.latched = null
          this.releaseStart = null
        }
      }
    }
    if (!f.hand || !f.wrist) {
      this.dropHold()
      // Motion blur hides a fast hand for a frame or two: keep the movement so far. Really gone: forget it.
      if (f.t - this.lastHand > o.bridgeMs) {
        this.trail = []
        this.lastSwipe = null
      }
      return { action: null, cause: null, state: state(null, 0) }
    }
    if (f.t - this.lastHand > o.bridgeMs) {
      this.handSince = f.t
      this.trail = []
      this.lastSwipe = null
    }
    this.lastHand = f.t
    if (pose === 'open_palm') this.lastOpen = f.t

    // 1. Swipe. A moving pointer or confirmation must never be interpreted as one.
    if (pose === 'pointing_up' || pose === 'thumb_up') this.swipeBlockedUntil = f.t + 400
    if (coolingDown || f.t < this.swipeBlockedUntil) this.trail = []
    else {
      const at = f.palm ?? f.wrist
      const before = this.trail.at(-1)
      if (before && Math.hypot(at.x - before.x, at.y - before.y) > 0.45) this.trail = [] // another hand, not a movement
      this.trail.push({ t: f.t, x: at.x, y: at.y })
    }
    this.trail = this.trail.filter((p) => f.t - p.t <= TRAIL_MS)
    const swipe = f.t - this.lastOpen <= 700 ? this.findSwipe(f.t) : null
    if (swipe) {
      const comingBack = this.lastSwipe && OPPOSITE[this.lastSwipe.action] === swipe && f.t - this.lastSwipe.t < o.returnMs
      if (comingBack) this.trail = []
      else {
        // The palm that swiped must not also count as "hold to play" when it comes to rest.
        this.fired(f.t, 'open_palm', o.swipeCooldownMs)
        this.lastSwipe = { action: swipe, t: f.t }
        return { action: swipe, cause: 'swipe', state: state(null, 0) }
      }
    }

    // 2. Hold: the same confident pose, kept still.
    const action = POSE_ACTIONS[pose]
    if (!action || coolingDown || this.latched || (pose === 'pointing_up' && pointTarget === null)) {
      this.dropHold()
      return { action: null, cause: null, state: state(null, 0) }
    }
    const target = pose === 'pointing_up' ? pointTarget : undefined
    // Over empty space the fingertip itself must rest: a finger that is still looking around is not asking anything.
    const spot = pose === 'pointing_up' && !target && f.tip ? f.tip : f.wrist
    const moved = this.holdAt ? Math.hypot(spot.x - this.holdAt.x, spot.y - this.holdAt.y) : 0
    if (pose !== this.holdPose || moved > o.stillness || target !== this.holdTarget) {
      this.holdTarget = target
      this.holdPose = pose
      this.holdStart = f.t
      this.holdAt = { ...spot }
      return { action: null, cause: null, state: state(pose, 0) }
    }
    const duration = target ? Math.max(800, o.holdMs) : pose === 'pointing_up' ? (askHoldMs ?? o.holdMs) : o.holdMs
    const progress = Math.min((f.t - this.holdStart) / duration, 1)
    if (progress >= 1) {
      this.fired(f.t, pose)
      return { action, cause: pose, state: state(null, 0) }
    }
    return { action: null, cause: null, state: state(pose, progress) }
  }

  /** Does the recent movement of the palm make a swipe? */
  private findSwipe(now: number): Swipe | null {
    const { swipeDistance: far, swipeWindowMs } = this.opts
    const end = this.trail.at(-1)
    if (!end || end.t !== now) return null
    // Sideways: counts as soon as it is far enough. (three or more frames: a hand that just appeared is a jump)
    const recent = this.trail.filter((p) => now - p.t <= swipeWindowMs)
    const dx = end.x - recent[0].x
    if (recent.length >= 3 && Math.abs(dx) >= far && Math.abs(dx) > 1.5 * Math.abs(end.y - recent[0].y)) {
      return dx < 0 ? 'next' : 'previous' // camera x falls when the hand moves to the user's right
    }
    // Up or down: still hand -> quick movement -> still hand, all in view. (camera y grows downwards)
    const spread = (list: { y: number }[]) => Math.max(...list.map((p) => p.y)) - Math.min(...list.map((p) => p.y))
    const rest = this.trail.filter((p) => now - p.t <= 130)
    if (rest.length < 2 || spread(rest) > 0.03) return null
    const from = this.trail.reduce((a, p) => (Math.abs(p.y - end.y) > Math.abs(a.y - end.y) ? p : a))
    const dy = end.y - from.y
    if (Math.abs(dy) < far || Math.abs(dy) < 1.5 * Math.abs(end.x - from.x)) return null
    const start = this.trail.filter((p) => Math.abs(p.y - from.y) <= 0.03).at(-1)!
    const before = this.trail.filter((p) => p.t <= start.t && start.t - p.t <= 180)
    if (start.t - this.handSince < 150 || before.length < 2 || start.t - before[0].t < 100 || spread(before) > 0.04) return null
    if (rest[0].t - start.t > swipeWindowMs + 100) return null // a slow drift
    // Like a touch screen: the page follows the hand, so moving up shows what is further down.
    return dy < 0 ? 'scroll_down' : 'scroll_up'
  }

  private fired(t: number, pose: GestureName | null, pause = this.opts.cooldownMs): void {
    this.cooldownUntil = t + pause
    this.latched = pose
    this.releaseStart = null
    this.cancelHold()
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
