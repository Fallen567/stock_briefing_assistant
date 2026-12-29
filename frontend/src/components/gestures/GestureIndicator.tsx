import { Camera, CameraOff, CircleHelp, Loader2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { useGestures } from '@/components/gestures/GestureProvider'
import type { GestureName } from '@/lib/gestures/engine'

const POSE_NAMES: Partial<Record<GestureName, string>> = {
  open_palm: 'Open palm',
  thumb_up: 'Thumbs up',
  pointing_up: 'Point up',
}

/**
 * When the camera is off: a "Gestures" button that turns it on. When it is live: visible all the time (proposal §7: "a visible indicator shows when it is active"). Shows the
 * small mirrored camera picture (so the user can see their hand is in view), the hold ring filling up (Norman:
 * feedback before the action happens), and a Stop button that always works.
 */
export function GestureIndicator() {
  const { status, start, stop, hold, stream, selected, pointed, rulesOpen, setRulesOpen } = useGestures()
  const preview = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const el = preview.current
    if (!el) return
    el.srcObject = stream
    if (stream) void el.play().catch(() => {})
  }, [stream])

  // Off: one click turns gestures on from any page (visibility of system status, and no hunting through Settings).
  if (status === 'off' || status === 'denied' || status === 'unavailable' || status === 'error') {
    return (
      <Button size="md" variant="ghost" onClick={start} title="Gestures" data-testid="gesture-header-start">
        <Camera aria-hidden="true" size={18} />
        <span className="sr-only">Gestures</span>
        <span className="sr-only">: turn the camera on</span>
      </Button>
    )
  }
  const pose = hold.holding ? POSE_NAMES[hold.holding] : null
  const r = 15
  const c = 2 * Math.PI * r
  return (
    <div className="flex items-center gap-1 rounded-xl border border-border bg-surface px-1.5 py-1 sm:gap-2 sm:px-2" data-testid="gesture-indicator">
      {status === 'starting' ? (
        <span className="flex min-h-11 items-center gap-2 px-1 text-sm" role="status">
          <Loader2 aria-hidden="true" size={18} className="animate-spin motion-reduce:animate-none" /> Starting camera…
        </span>
      ) : (
        <>
          <div className="relative h-11 w-11 shrink-0">
            {/* mirrored, like a mirror, so moving right looks right */}
            <video ref={preview} muted playsInline aria-hidden="true" className="h-11 w-11 -scale-x-100 rounded-full bg-surface-muted object-cover" />
            <svg viewBox="0 0 36 36" className="pointer-events-none absolute inset-0 h-11 w-11 -rotate-90" aria-hidden="true">
              <circle cx="18" cy="18" r={r} fill="none" stroke="var(--border)" strokeWidth="3" />
              <circle
                cx="18"
                cy="18"
                r={r}
                fill="none"
                stroke="var(--accent)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={c}
                strokeDashoffset={c * (1 - hold.progress)}
                data-testid="gesture-ring"
              />
            </svg>
          </div>
          {/* On a phone only the ring shows; the words stay available to screen readers. */}
          <span className="min-w-0 text-xs leading-tight sm:text-sm">
            <span className="flex items-center gap-1 font-semibold">
              <Camera aria-hidden="true" size={14} /> Camera on
            </span>
            <span className="block max-w-56 truncate text-xs text-muted" data-testid="gesture-pose">
              {pointed ? `Pointing at ${pointed}` : pose ? `${pose}: hold still` : hold.coolingDown ? 'Cooling down' : hold.hand ? 'Hand seen' : 'Show your hand'}
            </span>
            {selected && (
              <span className="block max-w-56 truncate text-xs font-semibold" role="status" data-testid="gesture-selected">
                Thumbs up to press {selected}
              </span>
            )}
          </span>
        </>
      )}
      <Button size="md" variant="ghost" onClick={() => setRulesOpen(!rulesOpen)} aria-expanded={rulesOpen} aria-controls="gesture-rules" aria-label="Gesture rules" title="Gesture rules" data-testid="gesture-rules-toggle">
        <CircleHelp aria-hidden="true" size={18} />
        <span className="sr-only lg:not-sr-only">Rules</span>
      </Button>
      <Button size="md" variant="ghost" onClick={stop} aria-label="Stop the camera">
        <CameraOff aria-hidden="true" size={18} />
        <span className="hidden sm:inline">Stop</span>
      </Button>
    </div>
  )
}
