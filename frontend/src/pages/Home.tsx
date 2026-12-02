import { NeedsAttention } from '@/components/home/NeedsAttention'
import { PortfolioCard } from '@/components/home/PortfolioCard'
import { RecentNotices } from '@/components/home/RecentNotices'
import { PageHeader } from '@/components/PageHeader'
import { Stagger, StaggerItem } from '@/components/Stagger'
import { useResource } from '@/hooks/useResource'
import { getMarket, getOverview, getPortfolioHistory } from '@/lib/api'

const loadTrend = () => getPortfolioHistory(30)

/*
  Hick's law: Home has exactly FOUR things: (1) Play / Ask (the dock, on every screen), (2) the portfolio
  card, (3) Needs attention, (4) Recent notices. The market summary lives inside the portfolio card; all
  other detail is one step deeper (Portfolio, Stock). Everything on this page comes from the backend.
*/
export default function Home() {
  const overview = useResource(getOverview)
  const market = useResource(getMarket)
  const trend = useResource(loadTrend)
  return (
    <>
      <PageHeader title="Today">How your money did, why, and whether anything needs your attention.</PageHeader>
      <Stagger className="grid gap-4">
        <StaggerItem>
          <PortfolioCard
            overview={overview.data}
            market={market.data}
            trend={trend.data}
            error={overview.error}
            refreshing={overview.refreshing}
            retry={overview.retry}
          />
        </StaggerItem>
        <StaggerItem>
          <NeedsAttention overview={overview.data} />
        </StaggerItem>
        <StaggerItem>
          <RecentNotices overview={overview.data} />
        </StaggerItem>
      </Stagger>
    </>
  )
}
