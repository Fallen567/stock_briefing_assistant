import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

/** Small status label. Always includes text (and usually an icon), never colour alone. */
export function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn('inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-muted px-2.5 py-1 text-xs font-medium', className)}
      {...props}
    />
  )
}
