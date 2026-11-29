import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/** Friendly empty state: says what this place is for and what to do next (Peak-End rule, error prevention). */
export function EmptyState({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <span className="grid size-11 place-items-center rounded-xl bg-surface-muted text-muted">
        <Icon aria-hidden="true" size={22} />
      </span>
      <div>
        <h3 className="text-base font-semibold">{title}</h3>
        <div className="mt-1 max-w-prose text-sm text-muted">{children}</div>
      </div>
      {action}
    </div>
  )
}
