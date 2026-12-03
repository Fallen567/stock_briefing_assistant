import { useEffect, type ReactNode } from 'react'

export function PageHeader({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  // The browser tab (and screen readers) say which page you are on.
  useEffect(() => {
    document.title = `${title} · PSX Briefing`
  }, [title])

  return (
    <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <h1 tabIndex={-1} className="text-2xl font-bold tracking-tight outline-none sm:text-3xl">{title}</h1>
        {children && <p className="mt-1 max-w-prose text-sm text-muted">{children}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-3 *:flex-1 sm:*:flex-none">{actions}</div>}
    </div>
  )
}
