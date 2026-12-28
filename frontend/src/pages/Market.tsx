import { lazy, Suspense } from 'react'
import { BreadthChart } from '@/components/market/BreadthChart'
import { Movers } from '@/components/market/Movers'
import { SectorHeatmap } from '@/components/market/SectorHeatmap'
import { PageHeader } from '@/components/PageHeader'
import { Stagger, StaggerItem } from '@/components/Stagger'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useResource } from '@/hooks/useResource'
import { errorMessage, getMarketBreadth, getMarketMovers, getMarketSectors, getMarketTerrain } from '@/lib/api'

// three.js (about 150 KB gzipped) loads only when this card is shown.
const MarketTerrain = lazy(() => import('@/components/terrain/MarketTerrain').then((m) => ({ default: m.MarketTerrain })))

const MoveComparison = lazy(() => import('@/components/market/MoveComparison'))
const loadBreadth = () => getMarketBreadth(365)

function Failed({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div role="alert" className="text-sm">
      <p>{errorMessage(error)}</p>
      <Button className="mt-2" onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

/**
 * The whole Pakistan Stock Exchange today, not just your holdings (PLAN phase 13b): every sector as a heatmap you can
 * open, the same market as a 3D terrain (phase 10), the KSE-100's biggest movers, and how broad the market's moves
 * have been over the past year. Facts only.
 */
export default function Market() {
  const sectors = useResource(getMarketSectors)
  const movers = useResource(getMarketMovers)
  const breadth = useResource(loadBreadth)
  const terrain = useResource(getMarketTerrain)
  return (
    <>
      <PageHeader title="Market">Explore the whole exchange, then compare the largest moves in the KSE-100.</PageHeader>
      <nav className="jump-links" aria-label="Market sections">
        <a href="#mk-sectors">Sectors</a><a href="#mk-terrain">3D terrain</a><a href="#mk-movers">Movers</a><a href="#mk-breadth">Breadth</a>
      </nav>
      <Stagger className="grid gap-4">
        <StaggerItem>
          <Card aria-labelledby="mk-sectors">
            <CardTitle id="mk-sectors">Sectors today</CardTitle>
            {sectors.data?.sentences.length ? (
              <ul className="mt-2 space-y-1 text-sm" data-testid="market-facts">
                {sectors.data.sentences.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            ) : null}
            <div className="mt-4">
              {sectors.error ? <Failed error={sectors.error} retry={sectors.retry} /> : sectors.data ? (
                sectors.data.sectors.length ? <SectorHeatmap sectors={sectors.data.sectors} /> : <p className="text-sm text-muted">No prices are saved yet.</p>
              ) : (
                <Skeleton className="h-[420px] rounded-xl" />
              )}
            </div>
          </Card>
        </StaggerItem>
        <StaggerItem>
          <Card aria-labelledby="mk-terrain">
            <CardTitle id="mk-terrain">The market in 3D</CardTitle>
            <p className="mt-1 max-w-prose text-sm text-muted">
              Every company is a block in its sector&rsquo;s neighbourhood: taller means a larger company, and the colour is today&rsquo;s move, blue up and
              orange down.
            </p>
            <div className="mt-4">
              {terrain.error ? <Failed error={terrain.error} retry={terrain.retry} /> : terrain.data ? (
                <Suspense fallback={<Skeleton className="h-[480px] rounded-xl" />}>
                  <MarketTerrain data={terrain.data} />
                </Suspense>
              ) : (
                <Skeleton className="h-[480px] rounded-xl" />
              )}
            </div>
          </Card>
        </StaggerItem>
        <StaggerItem>
          <Card aria-labelledby="mk-movers">
            <CardTitle id="mk-movers">KSE-100 movers today</CardTitle>
            <p className="mt-1 max-w-prose text-sm text-muted">
              Two lists, because they differ: a stock&rsquo;s own % move, and how many points it added to or took from the index (a big company moving a
              little can count for more). A big move today says nothing about tomorrow.
            </p>
            <div className="mt-4">
              {movers.error ? <Failed error={movers.error} retry={movers.retry} /> : movers.data ? <>
                <Suspense fallback={<Skeleton className="h-48"/>}><MoveComparison data={movers.data}/></Suspense>
                <Movers movers={movers.data} />
              </> : <Skeleton className="h-64 rounded-xl" />}
            </div>
          </Card>
        </StaggerItem>
        <StaggerItem>
          <Card aria-labelledby="mk-breadth">
            <CardTitle id="mk-breadth">How broad the moves were</CardTitle>
            {breadth.data?.sentences.length ? <p className="mt-2 text-sm" data-testid="breadth-facts">{breadth.data.sentences[0]}</p> : null}
            <div className="mt-4">
              {breadth.error ? <Failed error={breadth.error} retry={breadth.retry} /> : breadth.data ? <BreadthChart points={breadth.data.points} /> : <Skeleton className="h-56 rounded-xl" />}
            </div>
          </Card>
        </StaggerItem>
      </Stagger>
    </>
  )
}
