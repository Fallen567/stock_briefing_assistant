import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { AsciiArt } from '@/components/ascii/AsciiArt'
import { SCENES, type SceneName } from '@/lib/ascii/scenes'

/**
 * Friendly empty state: says what this place is for and what to do next (Peak-End rule, error prevention).
 * With `art`, a small hand-drawn ASCII scene takes the icon's place (PLAN phase 12): a human touch in the app's quiet
 * moments. The scene is decoration; the heading and text say everything.
 */
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
  art,
}: {
  icon: LucideIcon
  title: string
  children: ReactNode
  action?: ReactNode
  art?: SceneName
}) {
  return (
    <div className="flex flex-col items-start gap-3">
      {art ? (
        <AsciiArt lines={SCENES[art].lines} maxFontPx={12} className="max-w-xs" testId={`ascii-${art}`} />
      ) : (
        <span className="grid size-11 place-items-center rounded-xl bg-surface-muted text-muted">
          <Icon aria-hidden="true" size={22} />
        </span>
      )}
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        <div className="mt-1 max-w-prose text-sm text-muted">{children}</div>
      </div>
      {action}
    </div>
  )
}
