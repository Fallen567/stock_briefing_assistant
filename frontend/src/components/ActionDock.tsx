import { Mic, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useDockActions } from '@/hooks/useDockActions'

/**
 * The two primary actions, in the SAME place on every screen (Gilbert: be consistent).
 * Fitts's law: large (56px), full-width on a phone, and anchored to the bottom edge where the thumb rests.
 * Von Restorff: Play is the only accent-filled button in the app.
 * Both buttons carry an icon AND a word (Norman: signifiers; never icon-only).
 */
export function ActionDock() {
  const { play, ask } = useDockActions()
  return (
    <div className="fixed inset-x-0 bottom-16 z-30 px-3 pb-3 md:bottom-0 md:left-60 md:px-6">
      <div className="mx-auto flex max-w-3xl gap-3 rounded-2xl border border-border bg-surface p-2 shadow-card">
        <Button variant="primary" size="xl" className="flex-1" onClick={play}>
          <Play aria-hidden="true" size={20} fill="currentColor" />
          Play briefing
        </Button>
        <Button size="xl" onClick={ask}>
          <Mic aria-hidden="true" size={20} />
          Ask
        </Button>
      </div>
    </div>
  )
}
