import { CalendarClock, Plus, ShieldCheck, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { EmptyState } from '@/components/EmptyState'
import { SampleButton } from '@/components/holdings/SampleButton'
import { Tile, TodayTile, ValueTile } from '@/components/holdings/SummaryTiles'
import { PageHeader } from '@/components/PageHeader'
import { Stagger, StaggerItem } from '@/components/Stagger'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useHoldings } from '@/hooks/useHoldings'
import type { Portfolio } from '@/lib/api'

/*
  Hick's law: Home has exactly FOUR things: (1) Play / Ask (the dock, on every screen), (2) the three KPI
  tiles, (3) Needs attention, (4) Upcoming. Everything else lives one step deeper (progressive disclosure).
  Value and the latest day are live; the market comparison and the last two cards arrive with the analytics.
*/
function PortfolioCard({ data, error, retry }: { data: Portfolio | null; error: string | null; retry: () => void }) {
  return (
    <Card aria-labelledby="kpi-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle id="kpi-title">Your portfolio</CardTitle>
        {data?.has_sample && <p className="text-xs font-medium text-muted">Includes sample holdings</p>}
      </div>
      {!data ? (
        error ? (
          <div role="alert" className="mt-4">
            <p className="text-sm text-muted">{error}</p>
            <Button className="mt-3" onClick={retry}>
              Try again
            </Button>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-[108px] rounded-xl" />
            ))}
          </div>
        )
      ) : data.holdings.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            icon={Wallet}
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
      ) : (
        <>
          <div className="@container mt-4">
          <dl className="grid gap-4 @xl:grid-cols-3">
            <ValueTile totals={data.totals} />
            <TodayTile totals={data.totals} />
            <Tile label="vs KSE-100" value="—" note="The market comparison comes in a later step" />
          </dl>
          </div>
          <Button asChild variant="ghost" size="lg" className="-mx-3 -mb-2 mt-3">
            <Link to="/holdings">
              <Wallet aria-hidden="true" size={20} /> View your holdings
            </Link>
          </Button>
        </>
      )}
    </Card>
  )
}

export default function Home() {
  const { data, error, refresh } = useHoldings()
  return (
    <>
      <PageHeader title="Today">How your money did, why, and whether anything needs your attention.</PageHeader>

      <Stagger className="grid gap-4">
        <StaggerItem>
          <PortfolioCard data={data} error={error} retry={refresh} />
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="attention-title">
            <CardTitle id="attention-title">Needs attention</CardTitle>
            <div className="mt-4">
              <EmptyState icon={ShieldCheck} title="Checks aren’t switched on yet">
                In a later step, only <em>unusual</em> moves in your stocks will show up here, at most three.
              </EmptyState>
            </div>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="upcoming-title">
            <CardTitle id="upcoming-title">Upcoming</CardTitle>
            <div className="mt-4">
              <EmptyState icon={CalendarClock} title="Nothing to show yet">
                In a later step, results announcements and board meetings for your companies will appear here.
              </EmptyState>
            </div>
          </Card>
        </StaggerItem>
      </Stagger>
    </>
  )
}
