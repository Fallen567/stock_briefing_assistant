import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

/** A bounded surface: the Law of Common Region groups everything inside one card as "one thing". */
export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn('workspace-card rounded-card border border-border bg-surface p-5 shadow-card sm:p-6', className)} {...props} />
}

export function CardTitle({ className, ...props }: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn('workspace-title text-sm font-semibold uppercase tracking-wide text-muted', className)} {...props} />
}
