import { preference, period, useLearning } from '@/lib/learning'
import { useState } from 'react'
import { MagicArt } from '@/components/ascii/MagicArt'
import { NeedsAttention } from '@/components/home/NeedsAttention'
import { PortfolioCard } from '@/components/home/PortfolioCard'
import { RecentNotices } from '@/components/home/RecentNotices'
import { PageHeader } from '@/components/PageHeader'
import { Stagger, StaggerItem } from '@/components/Stagger'
import { useAppSettings } from '@/hooks/useAppSettings'
import { greeting, useProfileName } from '@/lib/profile'
import { useResource } from '@/hooks/useResource'
import { HERO_CROP, heroForTime } from '@/lib/ascii/magic/catalog'
import { getMarket, getOverview, getPortfolioHistory } from '@/lib/api'

const loadTrend = () => getPortfolioHistory(30)

/*
  Hick's law: Home has exactly FOUR things: (1) Play / Ask (the dock, on every screen), (2) the portfolio
  card, (3) Needs attention, (4) Recent notices. The market summary lives inside the portfolio card; all
  other detail is one step deeper (Portfolio, Stock). Everything on this page comes from the backend.
  The Expressive art style adds a slim animated banner to the page header (decoration, not a fifth block: it holds no
  information and no controls apart from its own Pause button). It follows the trading day: see heroForTime.
*/
export default function Home() {
  const overview = useResource(getOverview)
  const market = useResource(getMarket)
  const trend = useResource(loadTrend)
  const { settings } = useAppSettings()
  const art = settings.accents && settings.ambient && settings.motion !== 'off' ? settings.art : 'off'
  const [hero] = useState(() => heroForTime(new Date()))
  const name = useProfileName()
  const usual = preference(useLearning()?.time)
  return (
    <>
      {/* A personal greeting (Make it yours, PLAN phase A). The page's heading stays "Today". */}
      <p className="mb-1 text-sm font-semibold text-accent" data-testid="greeting">
        {greeting()}
        {name ? `, ${name}` : ''}.
      </p>
      <PageHeader title="Today">{usual === period() ? `You often listen in the ${usual}. Choose Play briefing to hear the daily update.` : 'Your holdings, the KSE-100 and the events worth a closer look.'}</PageHeader>
      {art === 'expressive' && <MagicArt piece={hero} maxHeight={168} maxFontPx={20} keepRows={HERO_CROP[hero]?.keepRows} align={HERO_CROP[hero]?.align} className="mb-4 w-full" testId="magic-hero" />}
      {/* Bento layout on wide screens: the portfolio across the top, attention and notices side by side below. */}
      <Stagger className="grid gap-4 lg:grid-cols-2">
        <StaggerItem className="lg:col-span-2">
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
