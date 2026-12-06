import { CalendarClock, ExternalLink } from 'lucide-react'
import { Link } from 'react-router-dom'
import { EmptyState } from '@/components/EmptyState'
import { Badge } from '@/components/ui/badge'
import { Card, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { Overview } from '@/lib/api'
import { formatDay } from '@/lib/format'

/** Notices PSX published about companies you hold. PSX gives the day a notice came out, not the date of the event. */
export function RecentNotices({ overview }: { overview: Overview | null }) {
  const upcoming = overview?.upcoming
  return (
    <Card aria-labelledby="upcoming-title">
      <CardTitle id="upcoming-title">Recent notices</CardTitle>
      <div className="mt-4">
        {!overview ? (
          <div role="status">
            <span className="sr-only">Loading notices</span>
            <Skeleton className="h-14 rounded-xl" />
          </div>
        ) : !overview.has_holdings ? (
          <EmptyState icon={CalendarClock} art="calendar" title="No notices yet">
            Results announcements, board meetings and dividends from the companies you hold will appear here.
          </EmptyState>
        ) : upcoming && upcoming.items.length > 0 ? (
          <ul className="divide-y divide-border">
            {upcoming.items.map((n) => (
              <li key={`${n.symbol}-${n.label}-${n.date}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 first:pt-0">
                <Link to={`/stock/${n.symbol}`} aria-label={`Open ${n.symbol} details`} className="shrink-0 rounded-full">
                  <Badge className="min-h-11 shrink-0 cursor-pointer px-3.5 font-bold hover:bg-surface">{n.symbol}</Badge>
                </Link>
                <span className="min-w-0 flex-1 basis-56 text-sm">{n.text}</span>
                <span className="num text-xs text-muted">{formatDay(n.date)}</span>
                {n.url ? (
                  <a
                    href={n.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold underline-offset-2 hover:bg-surface-muted hover:underline"
                  >
                    Open notice <ExternalLink aria-hidden="true" size={16} />
                    <span className="sr-only">(PSX document, opens in a new tab)</span>
                  </a>
                ) : (
                  <span className="inline-flex min-h-11 items-center px-2.5 text-xs text-muted">No PSX link</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={CalendarClock} art="calendar" title="No recent notices">
            None of your companies has published a results, board meeting or dividend notice lately.
          </EmptyState>
        )}
        {upcoming && <p className="mt-3 text-xs text-muted">{upcoming.note}</p>}
        {overview?.has_holdings && (
          <Link to="/portfolio?view=notices" className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold underline underline-offset-2">
            <CalendarClock aria-hidden="true" size={16} /> See all notices in a calendar
          </Link>
        )}
      </div>
    </Card>
  )
}
