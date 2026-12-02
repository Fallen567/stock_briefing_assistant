import * as Radix from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { useRef, type ReactNode, type RefObject } from 'react'
import { cn } from '@/lib/utils'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: ReactNode
  children: ReactNode
  className?: string
  onEscapeKeyDown?: (e: KeyboardEvent) => void
  /** Focus this element when the dialog opens, instead of the first control. */
  initialFocus?: RefObject<HTMLElement | null>
}

/**
 * A bottom sheet on phones (thumb reach), a centred window on larger screens. Radix traps focus,
 * closes on Esc, and we return focus to whatever opened it (Nielsen: user control and freedom).
 */
export function Dialog({ open, onOpenChange, title, description, children, className, onEscapeKeyDown, initialFocus }: Props) {
  const opener = useRef<HTMLElement | null>(null)
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className="dialog-overlay fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px]" />
        <Radix.Content
          onEscapeKeyDown={onEscapeKeyDown}
          onOpenAutoFocus={(e) => {
            opener.current = document.activeElement as HTMLElement | null
            if (initialFocus?.current) {
              e.preventDefault()
              initialFocus.current.focus()
            }
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault()
            const from = opener.current
            const back = from?.isConnected && from !== document.body ? from : document.getElementById('main')
            back?.focus({ preventScroll: true })
          }}
          className={cn(
            'dialog-content fixed inset-x-0 bottom-0 z-50 max-h-[92dvh] overflow-y-auto rounded-t-2xl border border-border bg-surface p-5 shadow-card',
            'sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[min(32rem,calc(100vw-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:p-6',
            className,
          )}
        >
          <Radix.Title className="pr-24 text-xl font-bold tracking-tight">{title}</Radix.Title>
          <Radix.Description className="mt-1 pr-24 text-sm text-muted">{description}</Radix.Description>
          <div className="mt-5">{children}</div>
          {/* Last in the DOM so the first field, not "Close", receives focus on open. */}
          <Radix.Close className="absolute right-3 top-3 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-muted hover:bg-surface-muted sm:right-4 sm:top-4">
            <X aria-hidden="true" size={18} /> Close
          </Radix.Close>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  )
}
