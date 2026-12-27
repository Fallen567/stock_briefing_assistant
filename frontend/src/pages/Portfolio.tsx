import { LayoutGrid } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useCallback, useMemo } from 'react'
import { useAppContext } from '@/components/AppShell'
import { InfoPopover } from '@/components/charts/InfoPopover'
import { SectorBars } from '@/components/charts/SectorBars'
import { Treemap } from '@/components/charts/Treemap'
import { EmptyState } from '@/components/EmptyState'
import { YearCalendar } from '@/components/portfolio/YearCalendar'
import { NoticeCalendar } from '@/components/portfolio/NoticeCalendar'
import { Relationships } from '@/components/portfolio/Relationships'
import { StockTable } from '@/components/portfolio/StockTable'
import { PageHeader } from '@/components/PageHeader'
import { Stagger, StaggerItem } from '@/components/Stagger'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useResource } from '@/hooks/useResource'
import { getHistory, getPortfolioCalendar, getInsights, type Insight } from '@/lib/api'
import type { TreeInput } from '@/lib/chart'
import { dataStamp } from '@/lib/status'
import { cn } from '@/lib/utils'

function Loading() {
  return (
    <div className="grid gap-4" role="status">
      <span className="sr-only">Loading your portfolio</span>
      <Skeleton className="h-28 rounded-card" />
      <Skeleton className="h-[460px] rounded-card" />
      <Skeleton className="h-48 rounded-card" />
      <Skeleton className="h-72 rounded-card" />
    </div>
  )
}

const VIEWS = [
  { id: 'overview', label: 'Overview' },
  { id: 'relationships', label: 'Relationships' },
  { id: 'notices', label: 'Notices calendar' },
  { id: 'year', label: 'Your year' },
] as const
type ViewId = (typeof VIEWS)[number]['id']

/** Links, not buttons: each view has its own address (?view=relationships), so it can be bookmarked and the back button works. */
function ViewTabs({ view }: { view: ViewId }) {
  return (
    <nav aria-label="Portfolio views" className="-mt-2 mb-5 flex flex-wrap gap-2" data-testid="portfolio-views">
      {VIEWS.map((v) => (
        <Link
          key={v.id}
          to={v.id === 'overview' ? '/portfolio' : `/portfolio?view=${v.id}`}
          replace
          aria-current={view === v.id ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-11 items-center rounded-xl border border-border bg-surface px-4 text-sm font-semibold hover:bg-surface-muted',
            view === v.id && 'border-accent ring-2 ring-accent',
          )}
        >
          {v.label}
        </Link>
      ))}
    </nav>
  )
}

function YearView() {
  const { health } = useAppContext()
  const { data, error, retry } = useResource(getPortfolioCalendar)
  const today = health.phase === 'ready' ? health.health.server_time_pkt.slice(0, 10) : null
  return (
    <Card aria-labelledby="year-title" className="min-w-0">
      <CardTitle id="year-title">Your year</CardTitle>
      <p className="my-3 text-sm text-muted">Daily changes use current holdings owned on both trading days. Adding shares does not count as a gain.</p>
      {error ? <div role="alert">{error} <Button onClick={retry}>Try again</Button></div>
        : !data || !today ? <Skeleton className="h-48" />
        : !data.days.length ? <p>{data.stocks ? 'Waiting for consecutive saved prices.' : 'Add holdings to see your year.'}</p>
        : <YearCalendar data={data} today={today} />}
    </Card>
  )
}

export default function Portfolio() {
  const [params] = useSearchParams()
  const asked = params.get('view')
  const view: ViewId = VIEWS.some((v) => v.id === asked) ? (asked as ViewId) : 'overview'
  const { health } = useAppContext()
  const report = useResource(getInsights)
  const positions = useMemo(() => report.data?.portfolio.state.positions ?? [], [report.data])
  const symbols = useMemo(() => positions.map((p) => p.symbol), [positions])
  const symbolKey = symbols.join(',')
  const loadSeries = useCallback(() => (symbolKey ? getHistory(symbolKey.split(','), 30) : Promise.resolve({ days: 30, series: {} })), [symbolKey])
  const history = useResource(loadSeries)

  const stamp = health.phase === 'ready' ? dataStamp(health.health) : null
  const items: TreeInput[] = positions.map((p) => ({
    symbol: p.symbol, name: p.name, sector: p.sector, value: p.value, weight_pct: p.weight_pct, change_pct: p.change_pct,
  }))
  const sectorNotes = Object.fromEntries(
    (report.data?.portfolio.insights ?? [])
      .filter((i) => i.category === 'concentration_sector')
      .map((i) => [String(i.facts.sector), i] as const),
  )
  const portfolioInsights = (report.data?.portfolio.insights ?? []).filter((i) => i.category !== 'concentration_sector')

  return (
    <>
      <PageHeader
        title="Portfolio"
        actions={stamp && <Badge className="self-start whitespace-nowrap">{stamp}</Badge>}
      >
        The whole picture: what you own, how it is spread out, and why it moved.
      </PageHeader>

      <ViewTabs view={view} />

      {view === 'year' ? (
        <YearView />
      ) : view === 'relationships' ? (
        <Relationships />
      ) : view === 'notices' ? (
        <NoticeCalendar />
      ) : !report.data ? (
        report.error ? (
          <Card role="alert" className="border-error">
            <h2 className="font-semibold">Your portfolio didn&rsquo;t load</h2>
            <p className="mt-1 text-sm text-muted">{report.error}</p>
            <Button className="mt-3" onClick={report.retry}>Try again</Button>
          </Card>
        ) : (
          <Loading />
        )
      ) : positions.length === 0 ? (
        <Card>
          <EmptyState
            icon={LayoutGrid}
            art="emptyBox"
            title="Nothing to draw yet"
            action={<Button asChild size="lg"><Link to="/holdings">Go to Holdings</Link></Button>}
          >
            Add a few stocks, or try the sample portfolio, and the treemap, sector bars and table appear here.
          </EmptyState>
        </Card>
      ) : (
        <Stagger className={cn('grid gap-4', report.refreshing && '[&_svg]:opacity-60')}>
          {portfolioInsights.length > 0 && (
            <StaggerItem>
              <Card aria-labelledby="facts-title">
                <CardTitle id="facts-title">What stands out</CardTitle>
                <ul className="mt-3 divide-y divide-border">
                  {portfolioInsights.map((i: Insight) => (
                    <li key={i.id} className="flex flex-wrap items-center gap-x-2 py-1.5 first:pt-0 last:pb-0">
                      <span className={cn('min-w-0 flex-1 basis-64 text-sm', i.severity === 'context' && 'text-muted')}>{i.text}</span>
                      <InfoPopover>{i.how_we_know}</InfoPopover>
                    </li>
                  ))}
                </ul>
              </Card>
            </StaggerItem>
          )}
          <StaggerItem>
            <Card aria-labelledby="treemap-title">
              <CardTitle id="treemap-title">Where your money is</CardTitle>
              <div className="mt-4">
                <Treemap items={items} />
              </div>
            </Card>
          </StaggerItem>
          <StaggerItem>
            <Card aria-labelledby="sector-title">
              <CardTitle id="sector-title">Your sectors</CardTitle>
              <div className="mt-4">
                <SectorBars sectors={report.data.portfolio.state.sectors ?? []} notes={sectorNotes} />
              </div>
            </Card>
          </StaggerItem>
          <StaggerItem>
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Your stocks</h2>
            <StockTable positions={positions} series={history.data?.series ?? null} insights={report.data.holdings} />
          </StaggerItem>
        </Stagger>
      )}
    </>
  )
}
