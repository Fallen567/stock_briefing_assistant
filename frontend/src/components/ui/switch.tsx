import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** A labelled on/off switch (role="switch"): the state is in words ("on" / "off"), not only in the knob's position. */
export function Switch({
  checked,
  onChange,
  children,
  className,
  ...rest
}: {
  checked: boolean
  onChange: (on: boolean) => void
  children: ReactNode
  className?: string
} & Record<`data-${string}`, string | undefined>) {
  return (
    <Button size="lg" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={cn('h-auto justify-between gap-4 py-2', className)} {...rest}>
      {children}
      <span aria-hidden="true" className={cn('flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors', checked ? 'bg-accent' : 'bg-muted')}>
        <span className={cn('size-5 rounded-full bg-surface shadow transition-transform', checked && 'translate-x-5')} />
      </span>
    </Button>
  )
}
