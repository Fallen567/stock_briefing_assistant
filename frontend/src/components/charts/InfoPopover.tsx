import * as Popover from '@radix-ui/react-popover'
import { Info } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * The "(i)" explanation. Opens on click, Enter or Space and closes on Esc or a click outside; it never
 * opens on hover alone (Midas touch: no action without a deliberate press). The trigger has a visible
 * word, not just an icon (Norman: signifiers), and a 44px-tall hit area (Fitts).
 */
export function InfoPopover({
  label = 'How we know',
  ariaLabel,
  children,
  className,
}: {
  label?: string
  /** A fuller name for screen readers when several of these sit on one page ("About P/E ratio"). */
  ariaLabel?: string
  children: ReactNode
  className?: string
}) {
  return (
    <Popover.Root>
      <Popover.Trigger
        // WCAG 2.5.3 (label in name): the spoken name starts with the words that are shown on the button.
        aria-label={ariaLabel ? `${label}: ${ariaLabel}` : undefined}
        className={cn(
          'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted transition-colors hover:bg-surface-muted hover:text-foreground',
          className,
        )}
      >
        <Info aria-hidden="true" size={16} />
        {label}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label={ariaLabel ?? label}
          sideOffset={6}
          collisionPadding={12}
          className="popover-content z-50 w-[min(24rem,calc(100vw-1.5rem))] rounded-xl border border-border bg-surface p-4 text-sm leading-relaxed shadow-card"
        >
          <div className="space-y-2">{children}</div>
          <Popover.Close className="mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-border px-4 text-sm font-semibold hover:bg-surface-muted">
            Close
          </Popover.Close>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
