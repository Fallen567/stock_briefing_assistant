import { FrequentStocks } from './FrequentStocks'
import { Impact } from './Impact'
import { Plus, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatedNumber, FlashOnChange } from '@/components/charts/Animated'
import { InfoPopover } from '@/components/charts/InfoPopover'
import { Sparkline } from '@/components/charts/Sparkline'
import { Delta } from '@/components/Delta'
import { EmptyState } from '@/components/EmptyState'
import { SampleButton } from '@/components/holdings/SampleButton'
import { Tile } from '@/components/holdings/SummaryTiles'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { getSince, type MarketReport, type Overview, type PortfolioHistory, type Since } from '@/lib/api'
import { formatDay, formatRs, latestDayLabel, todayPkt } from '@/lib/format'
import { baselineFor, loadStore, recordVisit, saveStore, type Visit } from '@/lib/lastVisit'
import { MIN_TREND_POINTS } from '@/lib/trend'

const DASH = '—'
const money = (n: number) => formatRs(n, { compact: n >= 1e7 })

/** "Since Fri 27 Nov: +Rs 2,100 (+0.8%)". The browser only remembers the earlier value; Python does the sums. */
function SinceLastVisit({ overview }: { overview: Overview }) {
  const [state, setState] = useState<{ before: Visit; since: Since } | null>(null)
  const positionKey = overview.position_key
  const { value, cost } = overview.kpis

  useEffect(() => {
    if (value == null || cost == null) return
    const store = recordVisit(loadStore(), { date: todayPkt(), value, cost, positionKey })
    saveStore(store)
    const before = baselineFor(store)
    if (!before) return
    const controller = new AbortController()
    getSince(before.value, before.cost, controller.signal)
      .then((since) => {
        if (!controller.signal.aborted && since.value === value) setState({ before, since })
      })
      .catch(() => undefined) // a missing extra line is better than an error on Home
    return () => controller.abort()
  }, [value, cost, positionKey])

  if (!state || state.since.value !== value) return null
  const { before, since } = state
  return (
    <p className="num mt-4 flex flex-wrap items-center gap-x-2 text-sm" data-testid="since-last-visit">
      <span className="font-medium text-muted">Since {formatDay(before.date)}:</span>
      {before.positionKey === positionKey && since.comparable && since.change != null && since.change_pct != null ? (
        <>
          <Delta kind="rs" value={since.change} />
          <Delta value={since.change_pct} />
        </>
      ) : (
        <span className="text-muted">{since.comparable && !before.positionKey
          ? 'the previous visit lacks position details for a fair comparison.'
          : 'your holdings changed, so there is nothing fair to compare.'}</span>
      )}
    </p>
  )
}

interface Props {
  overview: Overview | null
  market: MarketReport | null
  trend: PortfolioHistory | null
  error: string | null
  refreshing: boolean
  retry: () => void
}

export function PortfolioCard({ overview, market, trend, error, refreshing, retry }: Props) {
  const header = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <CardTitle id="kpi-title">Your portfolio</CardTitle>
      {overview?.kpis.has_sample && <p className="text-xs font-medium text-muted">Includes sample holdings</p>}
    </div>
  )

  if (!overview) {
    return (
      <Card aria-labelledby="kpi-title">
        {header}
        {error ? (
          <div role="alert" className="mt-4">
            <p className="text-sm text-muted">{error}</p>
            <Button className="mt-3" onClick={retry}>
              Try again
            </Button>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 lg:grid-cols-3" role="status">
            <span className="sr-only">Loading your portfolio</span>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[108px] rounded-xl" />
            ))}
            <Skeleton className="h-14 rounded-xl lg:col-span-3" />
          </div>
        )}
      </Card>
    )
  }

  if (!overview.has_holdings) {
    return (
      <Card aria-labelledby="kpi-title">
        {header}
        <div className="mt-4">
          <EmptyState
            icon={Wallet}
            art="emptyBox"
            title="Add your first holding"
            action={
              <div className="mt-1 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
                <Button asChild size="lg">
                  <Link to="/holdings" state={{ add: true }}>
                    <Plus aria-hidden="true" size={20} /> Add holding
                  </Link>
                </Button>
                <SampleButton variant="ghost" />
              </div>
            }
          >
            Enter a stock, how many shares you own and what you paid, and your totals appear here. Or look around with a sample first.
          </EmptyState>
        </div>
      </Card>
    )
  }

  const k = overview.kpis
  const marketLine = market?.insights.find((i) => i.category === 'market_day')
  const breadth = market?.insights.find((i) => i.category === 'market_breadth')

  return (
    <Card aria-labelledby="kpi-title" aria-busy={refreshing} className={refreshing ? '[&_svg]:opacity-60' : undefined}>
      {header}
      {marketLine && (
        <p className="mt-3 flex flex-wrap items-center gap-x-1 text-sm" data-testid="market-line">
          <span className="font-medium">{marketLine.text}</span>
          <InfoPopover>{marketLine.how_we_know}</InfoPopover>
        </p>
      )}
      <dl className="summary-ledger mt-3 grid gap-4 lg:grid-cols-3">
        <Tile
          label="Portfolio value"
          value={k.value == null ? DASH : <AnimatedNumber value={k.value} format={money} />}
          note={k.cost == null ? 'Waiting for prices' : `You paid ${money(k.cost)}`}
        />
        <Tile
          // Name the trading day (Ebbinghaus/recognition: "latest" alone hides how old the numbers are).
          label={latestDayLabel(overview.session_date)}
          value={
            k.day_change == null ? DASH : (
              <FlashOnChange value={k.day_change}>
                <Delta kind="rs" value={k.day_change} />
              </FlashOnChange>
            )
          }
          note={k.day_change_pct == null ? 'Change since the previous close' : <><Delta value={k.day_change_pct} /> since the previous close</>}
        />
        <Tile
          label="vs KSE-100"
          value={k.vs_market_gap_pts == null ? DASH : <Delta kind="pp" value={k.vs_market_gap_pts} />}
          note={
            <>
              {k.index_change_pct != null && (
                <span className="flex w-full items-center gap-1.5">
                  KSE-100 today <Delta value={k.index_change_pct} className="text-xs" />
                </span>
              )}
              {breadth && <span className="w-full">{breadth.text}</span>}
              {k.vs_market_gap_pts == null && <span className="w-full">The comparison needs the market&rsquo;s move.</span>}
            </>
          }
        />
      </dl>

      <div className="mt-5">
        <h3 className="text-sm font-medium text-muted">Portfolio value on saved days</h3>
        <div className="mt-2">
          {trend ? (
            <>
              <Sparkline points={trend.points.map((p) => ({ date: p.date, value: p.value }))} label="Portfolio value" format={money} />
              {trend.points.length < MIN_TREND_POINTS && trend.skipped_days > 0 && (
                <p className="mt-1 text-xs text-muted">
                  {trend.skipped_days} saved {trend.skipped_days === 1 ? 'day was' : 'days were'} left out because a stock you hold has no saved
                  price for {trend.skipped_days === 1 ? 'it' : 'them'} yet.
                </p>
              )}
            </>
          ) : (
            <Skeleton className="h-14 w-full" />
          )}
        </div>
      </div>

      {!k.missing_quotes && <SinceLastVisit key={overview.position_key} overview={overview} />}
      <FrequentStocks />
      {overview.impact && <Impact data={overview.impact} advanced={overview.advanced} />}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <Button asChild variant="ghost" size="lg" className="-mx-3">
        <Link to="/holdings">
          <Wallet aria-hidden="true" size={20} /> View your holdings
        </Link>
      </Button>
      <Button asChild variant="ghost" size="lg">
        <Link to="/market">Explore market in 3D</Link>
      </Button>
      </div>
    </Card>
  )
}
