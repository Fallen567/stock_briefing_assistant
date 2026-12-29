import { AlertTriangle, Moon, Radio } from 'lucide-react'
import type { HealthState } from '@/hooks/useHealth'
import { formatUtcAsPkt } from '@/lib/format'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'

/**
 * Nielsen: visibility of system status. Always answers two questions: is the market trading right now,
 * and how old is the data I am looking at? Text + icon, never colour alone.
 */
export function StatusBar({ state }: { state: HealthState }) {
  if (state.phase === 'loading') {
    return <Skeleton className="h-8 w-56" />
  }
  if (state.phase === 'error') {
    return (
      <Badge>
        <AlertTriangle size={14} aria-hidden="true" /> Data service offline
      </Badge>
    )
  }
  const { health } = state
  const stamp = health.quotes.latest_fetched_at ? `Data as of ${formatUtcAsPkt(health.quotes.latest_fetched_at)}` : null

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge>
        {health.market_open ? <Radio size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
        {health.market_open ? 'Market open' : 'Market closed'}
      </Badge>
      <span className="num text-xs text-muted">{stamp ?? 'No market data yet'}</span>
      {health.status === 'stale' && (
        <Badge className="bg-warning-bg">
          <AlertTriangle size={14} aria-hidden="true" /> Delayed, retrying
        </Badge>
      )}
    </div>
  )
}
