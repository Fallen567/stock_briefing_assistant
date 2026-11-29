import type { Health } from '@/lib/api'
import { formatUtcAsPkt, formatUtcAsPktDay } from '@/lib/format'

/**
 * "How old is what I'm looking at?" After the market shuts, prices read since that close ARE the
 * closing prices, so we name that trading day. Otherwise we show when they were last read.
 */
export function dataStamp(health: Pick<Health, 'market_open' | 'last_session_end' | 'quotes'>): string | null {
  const fetched = health.quotes.latest_fetched_at
  if (!fetched) return null
  const end = health.last_session_end
  if (!health.market_open && end && Date.parse(fetched) >= Date.parse(end)) return `Closing prices, ${formatUtcAsPktDay(end)}`
  return `Data as of ${formatUtcAsPkt(fetched)}`
}
