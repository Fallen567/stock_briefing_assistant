import type { ReactNode } from 'react'
import { Delta } from '@/components/Delta'
import type { Totals } from '@/lib/api'
import { formatRs, latestDayLabel } from '@/lib/format'
import { cn } from '@/lib/utils'

/** One consistent tile style for every headline number (Gestalt: similarity). */
export function Tile({ label, value, note, className }: { label: string; value: ReactNode; note: ReactNode; className?: string }) {
  return (
    <div className={cn('rounded-xl bg-surface-muted p-4', className)}>
      <dt className="text-sm font-medium text-muted">{label}</dt>
      <dd className="num mt-1 text-2xl font-bold tracking-tight">{value}</dd>
      <dd className="num mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">{note}</dd>
    </div>
  )
}

const DASH = '—'

interface Props {
  totals: Totals
  className?: string
}

export function ValueTile({ totals, className }: Props) {
  return (
    <Tile
      className={className}
      label="Portfolio value"
      value={totals.value === null ? DASH : formatRs(totals.value, { compact: totals.value >= 1e7 })}
      note={totals.cost === null ? 'Waiting for prices' : `You paid ${formatRs(totals.cost, { compact: totals.cost >= 1e7 })}`}
    />
  )
}

export function TodayTile({ totals, className, sessionDate }: Props & { sessionDate?: string | null }) {
  return (
    <Tile
      className={className}
      label={latestDayLabel(sessionDate)}
      value={totals.day_change === null ? DASH : <Delta kind="rs" value={totals.day_change} />}
      note={
        totals.day_change_pct === null ? 'Change since the previous close' : <><Delta value={totals.day_change_pct} /> since the previous close</>
      }
    />
  )
}

export function ProfitTile({ totals, className }: Props) {
  return (
    <Tile
      className={className}
      label="Profit / loss"
      value={totals.pl === null ? DASH : <Delta kind="rs" value={totals.pl} />}
      note={totals.pl_pct === null ? 'Compared with what you paid' : <><Delta value={totals.pl_pct} /> since you bought</>}
    />
  )
}
