import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

/** Placeholder shown instantly while data loads (Doherty threshold: acknowledge within 400 ms). */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'rounded-lg bg-[linear-gradient(90deg,var(--surface-muted)_25%,var(--border)_50%,var(--surface-muted)_75%)] bg-[length:200%_100%] animate-[shimmer_1.6s_linear_infinite]',
        className,
      )}
      {...props}
    />
  )
}
