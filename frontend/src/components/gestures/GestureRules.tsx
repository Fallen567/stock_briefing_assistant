import { Hand, HandFist, MoveHorizontal, Pointer, ThumbsUp, X, type LucideIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { useGestures } from '@/components/gestures/GestureProvider'
import { GESTURE_GUIDE, type GestureRule } from '@/lib/gestures/guide'
import { cn } from '@/lib/utils'

const ICONS: Record<GestureRule['id'], LucideIcon> = { point: Pointer, press: ThumbsUp, pages: MoveHorizontal, scroll: HandFist, play: Hand }

/**
 * The rules, next to a larger camera picture, from the moment the camera is switched on (Nielsen: recognition rather
 * than recall). The rule for the pose being made lights up and fills, so people learn by trying. It does not block the
 * page: it can stay open while practising, be closed, and come back with "Rules" in the header.
 */
export function GestureRules() {
  const { status, stream, hold, rulesOpen, setRulesOpen, rulesOnStart, setRulesOnStart } = useGestures()
  const video = useRef<HTMLVideoElement>(null)
  const shown = rulesOpen && (status === 'on' || status === 'starting')

  useEffect(() => {
    const el = video.current
    if (!el) return
    el.srcObject = stream
    if (stream) void el.play().catch(() => {})
  }, [stream, shown])

  if (!shown) return null
  return (
    <section
      id="gesture-rules"
      aria-labelledby="gesture-rules-title"
      data-testid="gesture-rules"
      className="fixed inset-x-3 top-[calc(var(--header-h,4rem)+0.5rem)] z-30 max-h-[min(34rem,calc(100dvh-var(--header-h,4rem)-var(--dock-h,5.5rem)-5.5rem))] overflow-y-auto rounded-2xl border border-border bg-surface p-4 shadow-card sm:left-auto sm:w-80 md:right-6 md:max-h-[calc(100dvh-var(--header-h,4rem)-var(--dock-h,5.5rem)-1.5rem)]"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="gesture-rules-title" className="font-semibold">Hand gestures</h2>
        <Button size="md" variant="ghost" onClick={() => setRulesOpen(false)} aria-label="Close the gesture rules">
          <X aria-hidden="true" size={18} /> Close
        </Button>
      </div>
      {stream && (
        <video ref={video} muted playsInline aria-hidden="true" className="mt-1 hidden aspect-video w-full -scale-x-100 rounded-xl bg-surface-muted object-cover sm:block [@media(max-height:760px)]:hidden" />
      )}
      <ul className="mt-2 grid gap-1">
        {GESTURE_GUIDE.map((rule) => {
          const Icon = ICONS[rule.id]
          const now = rule.pose !== null && hold.holding === rule.pose
          return (
            <li key={rule.id} data-active={now} className={cn('relative flex items-center gap-3 overflow-hidden rounded-lg px-2 py-1.5', now && 'bg-surface-muted ring-1 ring-accent')}>
              <Icon aria-hidden="true" size={20} className="shrink-0 text-accent" />
              <span className="min-w-0 text-sm leading-snug">
                <span className="block font-semibold">{rule.gesture}</span>
                <span className="block text-xs text-muted">{rule.short}</span>
              </span>
              {now && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1 origin-left bg-accent" style={{ transform: `scaleX(${hold.progress})` }} />}
            </li>
          )
        })}
      </ul>
      <p className="mt-2 text-xs text-muted">Use one hand, about an arm&rsquo;s length from the camera. To swipe, open your hand, pause, then move it quickly. To scroll, open or close your hand quickly, in place.</p>
      <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 accent-accent" checked={rulesOnStart} onChange={(e) => setRulesOnStart(e.target.checked)} />
        Show each time the camera turns on
      </label>
    </section>
  )
}
