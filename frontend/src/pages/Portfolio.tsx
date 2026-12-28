import { LayoutGrid, Pause, Play, Upload } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { useCallback, useMemo, useState } from 'react'
import { useAppContext } from '@/components/AppShell'
import { InfoPopover } from '@/components/charts/InfoPopover'
import { SectorBars } from '@/components/charts/SectorBars'
import { Treemap } from '@/components/charts/Treemap'
import { EmptyState } from '@/components/EmptyState'
import { YearCalendar } from '@/components/portfolio/YearCalendar'
import { NoticeCalendar } from '@/components/portfolio/NoticeCalendar'
import { Relationships } from '@/components/portfolio/Relationships'
import { StockTable } from '@/components/portfolio/StockTable'
import { SignalField } from '@/components/SignalField'
import { useAppSettings } from '@/hooks/useAppSettings'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { Delta } from '@/components/Delta'
import { formatRs } from '@/lib/format'
import { motion } from 'motion/react'
import { Stagger, StaggerItem } from '@/components/Stagger'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useResource } from '@/hooks/useResource'
import { getHistory, getOverview, getPortfolioCalendar, getInsights, type Insight } from '@/lib/api'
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
  const reduced = useReducedMotion()
  return (
    <nav aria-label="Portfolio views" className="mb-6 grid grid-cols-2 gap-1 rounded-2xl border border-border bg-surface-muted p-1 sm:flex sm:flex-wrap" data-testid="portfolio-views">
      {VIEWS.map((v) => (
        <Link
          key={v.id}
          to={v.id === 'overview' ? '/portfolio' : `/portfolio?view=${v.id}`}
          replace
          aria-current={view === v.id ? 'page' : undefined}
          className={cn(
            'relative isolate inline-flex min-h-11 items-center justify-center rounded-xl px-2 text-sm font-semibold hover:text-accent sm:px-5',
            view === v.id ? 'text-accent' : 'text-muted',
          )}
        >
          {view === v.id && <motion.span layoutId={reduced ? undefined : 'portfolio-view'} transition={{duration:.2}}
            className="absolute inset-0 -z-10 rounded-xl border border-border bg-surface shadow-sm" aria-hidden/>}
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
  const [paused, setPaused] = useState(false)
  const reduced = useReducedMotion()
  const art = useAppSettings().settings.art !== 'off'
  const { data: overview } = useResource(getOverview)
  const totals = overview?.kpis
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
      <section className="relative isolate mb-6 overflow-hidden rounded-2xl border border-border bg-surface px-5 py-6 sm:p-8">
        {art && <div className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-[42%] bg-[radial-gradient(ellipse_at_center,var(--surface-muted),transparent_73%)] max-sm:opacity-80 max-sm:bottom-auto max-sm:top-1 max-sm:h-32 max-sm:w-[32%] sm:w-[38%]">
          <SignalField compact paused={paused}/>
        </div>}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-[-.045em]">Portfolio</h1>
          {stamp && <Badge className="hidden bg-surface sm:inline-flex">{stamp}</Badge>}
        </div>
        <motion.div className="mt-5 sm:max-w-[62%]" initial={reduced ? false : {opacity:0,y:12}} animate={{opacity:1,y:0}} transition={{duration:.35}}>
          {totals?.value != null && overview?.has_holdings ? <>
            <p className="text-sm text-muted">{totals.has_sample ? 'Sample included / ' : ''}{totals.missing_quotes ? 'Priced holdings only' : 'Portfolio value'}</p>
            <p className="num mt-1 text-[clamp(1.7rem,4.5vw,3.9rem)] font-semibold leading-tight tracking-[-.04em] [overflow-wrap:anywhere]">{formatRs(totals.value, {compact:false})}</p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              {totals.day_change != null && <><span className="text-muted">Day change</span><Delta value={totals.day_change} kind="rs" /></>}
              {totals.day_change_pct != null && <Delta value={totals.day_change_pct}/>}
            </div>
          </> : <p className="signal-serif max-w-sm text-4xl leading-tight">Your year on the PSX.</p>}
        </motion.div>
        {art && !reduced && <Button size="md" className="mt-3 px-3 sm:absolute sm:right-3 sm:bottom-3" onClick={() => setPaused(!paused)}>
          {paused ? <Play size={15} aria-hidden/> : <Pause size={15} aria-hidden/>}{paused ? 'Play art' : 'Pause art'}
        </Button>}
      </section>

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
            action={<div className="flex flex-wrap gap-3">
              <Button asChild size="lg" variant="primary"><Link to="/holdings" state={{upload:true}}><Upload size={18} aria-hidden/>Import CSV</Link></Button>
              <Button asChild size="lg"><Link to="/holdings">Go to Holdings</Link></Button>
            </div>}
          >
            Add a few stocks, or try the sample portfolio, and the treemap, sector bars and table appear here.
          </EmptyState>
        </Card>
      ) : (
        <Stagger className={cn('grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]', report.refreshing && '[&_svg]:opacity-60')}>
          {portfolioInsights.length > 0 && (
            <StaggerItem>
              <Card className="h-full" aria-labelledby="facts-title">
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
            <Card className="h-full" aria-labelledby="treemap-title">
              <CardTitle id="treemap-title">Where your money is</CardTitle>
              <div className="mt-4">
                <Treemap items={items} />
              </div>
            </Card>
          </StaggerItem>
          <StaggerItem className="xl:col-span-2">
            <Card aria-labelledby="sector-title">
              <CardTitle id="sector-title">Your sectors</CardTitle>
              <div className="mt-4">
                <SectorBars sectors={report.data.portfolio.state.sectors ?? []} notes={sectorNotes} />
              </div>
            </Card>
          </StaggerItem>
          <StaggerItem className="xl:col-span-2">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted">Your stocks</h2>
            <StockTable positions={positions} series={history.data?.series ?? null} insights={report.data.holdings} />
          </StaggerItem>
        </Stagger>
      )}
    </>
  )
}
