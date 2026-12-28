import { Loader2, Mic, Pause, Play, RotateCcw } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { BriefingPanel, PLAY_BUTTON_ID } from '@/components/briefing/BriefingPanel'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { Button } from '@/components/ui/button'
import { useDockActions } from '@/hooks/useDockActions'

/**
 * The two primary actions, in the SAME place on every screen (Gilbert: be consistent).
 * Fitts's law: large (56px), full-width on a phone, and anchored to the bottom edge where the thumb rests.
 * Von Restorff: Play is the only accent-filled button in the app.
 * Both buttons carry an icon AND a word (Norman: signifiers; never icon-only).
 * While a briefing is open, its player sits INSIDE this card, above the buttons. The card's height is published
 * as --dock-h so the page leaves exactly that much room at the bottom: the player never covers content or focus.
 */
export function ActionDock() {
  const { play, ask } = useDockActions()
  const { state } = useBriefing()
  const card = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = card.current
    if (!el) return
    const root = document.documentElement
    const publish = () => root.style.setProperty('--dock-h', `${Math.ceil(el.getBoundingClientRect().height) + 12}px`)
    publish()
    const ro = new ResizeObserver(publish)
    ro.observe(el)
    return () => {
      ro.disconnect()
      root.style.removeProperty('--dock-h')
    }
  }, [])

  const { status } = state
  const label =
    status === 'playing' || status === 'starting' ? 'Pause briefing' : status === 'paused' ? 'Resume briefing' : status === 'ended' ? 'Play again' : status === 'error' ? 'Try again' : status === 'loading' ? 'Loading briefing' : 'Play briefing'
  const Icon = status === 'playing' || status === 'starting' ? Pause : status === 'ended' || status === 'error' ? RotateCcw : status === 'loading' ? Loader2 : Play

  return (
    <div role="region" aria-label="Main actions" className="fixed inset-x-0 bottom-16 z-30 px-3 pb-3 md:bottom-0 md:left-60 md:px-6">
      <div ref={card} className="mx-auto max-w-3xl rounded-2xl border border-border bg-surface p-2 shadow-card">
        <BriefingPanel />
        {/* Wraps instead of overflowing at 320 px with large text. */}
        <div className="dock-actions flex flex-wrap gap-3">
          <Button id={PLAY_BUTTON_ID} variant="primary" size="xl" className="flex-1 basis-32" onClick={play} aria-busy={status === 'loading'}>
            <Icon aria-hidden="true" size={20} fill={Icon === Play || Icon === Pause ? 'currentColor' : 'none'} className={status === 'loading' ? 'animate-spin' : undefined} />
            {label}
          </Button>
          <Button size="xl" className="flex-1 basis-24 sm:flex-none" onClick={ask}>
            <Mic aria-hidden="true" size={20} />
            Ask
          </Button>
        </div>
        {/* Hard rule (CLAUDE.md): the disclaimer stays visible. The full wording is at the end of each page, which may be off screen. */}
        <p className="mt-1.5 text-center text-xs text-muted" data-testid="dock-disclaimer">Information only, not investment advice</p>
      </div>
    </div>
  )
}
