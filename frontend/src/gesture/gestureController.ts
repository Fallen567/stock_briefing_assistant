import type { GestureFrame } from './kit/types'

export type GestureCommand = 'toggle-briefing' | 'previous-section' | 'next-section' | 'confirm' | 'select'
export const COMMAND_LABEL: Record<GestureCommand, string> = {
  'toggle-briefing': 'Open palm',
  'previous-section': 'Swipe left',
  'next-section': 'Swipe right',
  confirm: 'Thumbs up',
  select: 'Point and hold',
}
const STATIC = { open: 'toggle-briefing', 'thumbs-up': 'confirm', point: 'select' } as const
const RELEASE_MS = 250
const COOLDOWN_MS = 1000
const MIN_SCORE = 0.55
const MAX_SPEED = 0.30 // Fraction of camera image per second.

export interface GestureDecision {
  command: GestureCommand | null
  progress: number
  waitingForRelease: boolean
}

/** A deliberate gesture produces one command, not one command per webcam frame. */
export class GestureController {
  private candidate: { id: number; command: GestureCommand; since: number; target: string | undefined } | null = null
  private latched = false
  private neutralSince: number | null = null
  private nextAllowed = -Infinity
  private lastFrame = -Infinity

  update(frame: GestureFrame, pointTarget?: string | null): GestureDecision {
    const { t } = frame
    if (t - this.lastFrame > 200 || t < this.lastFrame) {
      this.candidate = null
      this.neutralSince = null
    }
    this.lastFrame = t
    const hand = frame.hands.length === 1 ? frame.hands[0] : undefined
    const pose = hand?.pose
    const staticCommand = pose && Object.prototype.hasOwnProperty.call(STATIC, pose) ? STATIC[pose as keyof typeof STATIC] : null
    const result = (command: GestureCommand | null = null, progress = 0): GestureDecision => ({
      command, progress, waitingForRelease: this.latched,
    })
    // Unrecognized poses or removing the hand rearm the controller after a short neutral period.
    if (!staticCommand) {
      this.candidate = null
      this.neutralSince ??= t
      if (t - this.neutralSince >= RELEASE_MS) this.latched = false
      return result()
    }
    this.neutralSince = null
    if (!hand || this.latched || t < this.nextAllowed) return result()
    const fire = (command: GestureCommand) => {
      this.latched = true
      this.nextAllowed = t + COOLDOWN_MS
      this.candidate = null
      return result(command, 1)
    }
    // Swipes take priority over an open palm. Require an open hand, not a moving pointing finger.
    if (pose === 'open' && hand.features.openness >= 0.6) {
      const swipe = frame.events.find((e) => e.hand === hand.id && e.kind === 'motion' &&
        (e.name === 'swipe-left' || e.name === 'swipe-right'))
      if (swipe) return fire(swipe.name === 'swipe-left' ? 'previous-section' : 'next-section')
    }
    // When target-aware pointing is active, dwelling on empty space cannot select.
    if (staticCommand === 'select' && pointTarget === null) {
      this.candidate = null
      return result()
    }
    const target = staticCommand === 'select' ? pointTarget ?? undefined : undefined
    if (hand.confidence < MIN_SCORE || Math.hypot(hand.velocity.x, hand.velocity.y) > MAX_SPEED) {
      this.candidate = null
      return result()
    }
    if (this.candidate?.id !== hand.id || this.candidate.command !== staticCommand || this.candidate.target !== target) {
      this.candidate = { id: hand.id, command: staticCommand, since: t, target }
    }
    const duration = staticCommand === 'select' ? 800 : 500
    const progress = Math.min(1, (t - this.candidate.since) / duration)
    return progress >= 1 ? fire(staticCommand) : result(null, progress)
  }
}
