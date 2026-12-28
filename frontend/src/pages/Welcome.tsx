import { motion } from 'motion/react'
import { ArrowRight, AudioLines, Moon, Sun, Pause, Play, Upload, Plus } from 'lucide-react'
import { useState, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { SignalField } from '@/components/SignalField'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { Delta } from '@/components/Delta'
import { Disclaimer } from '@/components/Disclaimer'
import { Button } from '@/components/ui/button'
import { useAppSettings } from '@/hooks/useAppSettings'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useResource } from '@/hooks/useResource'
import { useTheme } from '@/hooks/useTheme'
import { getMarket } from '@/lib/api'
import { introSeen, readStored, writeStored } from '@/lib/briefingSettings'
import { formatDay } from '@/lib/format'
import { markWelcomePassed } from '@/lib/profile'

function LiveStrip() {
  const market = useResource(getMarket)
  const st = market.data?.state
  if (market.error || (market.data && !st?.available)) {
    return <p className="text-sm text-muted" data-testid="welcome-live">Today&rsquo;s market figures appear here once the app&rsquo;s data service has saved them.</p>
  }
  if (!st || st.change_pct == null) return <p className="h-6 text-sm text-muted" data-testid="welcome-live" aria-busy="true" />
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm" data-testid="welcome-live">
      <span className="font-semibold">KSE-100{market.data?.session_date ? `, ${formatDay(market.data.session_date)}` : ''}</span>
      <Delta value={st.change_pct} />
      {st.advancers != null && st.decliners != null && (
        <span className="text-muted">
          {st.advancers} of {st.count} stocks rose, {st.decliners} fell
        </span>
      )}

    </p>
  )
}


const features = [
  ['Listen to your day', 'Play the market summary and hear which shares changed your total most. Follow along with the transcript.'],
  ['Ask in your own words', 'Type or say a question about a company, your portfolio or the KSE-100.'],
  ['Explore the market', 'Move from a sector to a company on the map, or rotate the 3D view to compare company sizes.'],
  ['Trace a move', 'Compare a stock with the market and its sector. Open a company notice for context.'],
  ['Choose your controls', 'Use the keyboard, voice or optional camera gestures. Every chart has a table.'],
  ['No sign-up required', 'Your browser saves your holdings. The server checks entries and calculates results. Export a CSV to take them with you.'],
]

export default function Welcome() {
  const navigate = useNavigate()
  const from = useLocation().state?.from
  const destination = typeof from === 'string' && /^\/(portfolio|stock|market|settings|study|holdings)([/?]|$)/.test(from) ? from : '/'
  const { intro } = useBriefing()
  const theme = useTheme()
  const reduced = useReducedMotion()
  const art = useAppSettings().settings.art
  const returning = introSeen()
  const [paused, setPaused] = useState(() => readStored('welcome.art') === 'off')
  const dark = theme.pref === 'dark' || (theme.pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => { document.title = 'PSX Briefing | Your portfolio, explained' }, [])
  function enter(action: 'add' | 'upload' | 'open') {
    intro.close()
    markWelcomePassed()
    void navigate(action === 'open' ? destination : '/holdings', {state: {[action]:true}})
  }
  const primary = () => enter(returning ? 'open' : 'upload')
  const cta = returning ? 'Open my portfolio' : 'Import portfolio CSV'
  return <div className="min-h-dvh bg-surface text-foreground">
    <a href="#welcome-main" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-surface focus:p-4">Skip to main content</a>
    <header className="sticky top-0 z-20 border-b border-border bg-surface">
      <div className="mx-auto flex min-h-18 max-w-7xl flex-wrap items-center justify-between gap-2 px-4 sm:px-10">
        <div className="flex items-center gap-2 text-lg font-bold tracking-[-.045em] sm:text-xl">
          <AudioLines size={28} strokeWidth={2.5} className="text-accent" aria-hidden />PSX Briefing
        </div>
        <div className="flex items-center gap-1">
          {art !== 'off' && !reduced && <Button data-testid="welcome-art-pause" variant="ghost" className="px-2" onClick={() => {
            writeStored('welcome.art', paused ? 'on' : 'off')
            setPaused(!paused)
          }}>{paused ? <Play size={16} aria-hidden /> : <Pause size={16} aria-hidden />}{paused ? 'Play' : 'Pause'}<span className="hidden sm:inline">art</span></Button>}
          <Button variant="ghost" className="px-2 sm:px-4" onClick={() => theme.set(dark ? 'light' : 'dark')} aria-label={dark ? 'Use light theme' : 'Use dark theme'}>
            {dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}<span className="hidden sm:inline">{dark ? 'Light' : 'Dark'}</span>
          </Button>
          <Button className="ml-3 hidden md:inline-flex" onClick={() => enter('open')} data-testid="welcome-enter-top">{destination === '/' ? 'Open dashboard' : 'Continue'} <ArrowRight size={16} aria-hidden /></Button>
        </div>
      </div>
    </header>
    <main id="welcome-main" tabIndex={-1} className="outline-none">
      <section aria-labelledby="welcome-title" className="signal-hero relative isolate flex min-h-[min(73svh,52rem)] flex-col items-center overflow-hidden px-4 pt-16 pb-36 text-center md:pt-20 md:pb-48">
        {art !== 'off' && <div className="signal-veil absolute inset-0 -z-10"><SignalField paused={paused}/></div>}
        <p className="flex items-center gap-3 font-mono text-xs font-medium tracking-[.14em] text-muted uppercase">
          <span className="h-px w-6 bg-accent"/>Pakistan Stock Exchange<span className="h-px w-6 bg-accent"/>
        </p>
        <h1 id="welcome-title" className="signal-heading mt-7 text-balance">
          {['Your portfolio,', 'explained in a minute.'].map((line,i) =>
            <motion.span className="block" key={line} initial={reduced ? false : {opacity:0,y:22,rotateX:30}} animate={{opacity:1,y:0,rotateX:0}}
              transition={{duration:0.5,delay:i*0.085,ease:[0.2,0.7,0.2,1]}}>{line}</motion.span>)}
        </h1>
        <p className="mt-6 max-w-[32rem] text-balance leading-relaxed text-muted sm:text-lg">See what moved your money, compare it with the KSE-100 and hear the day in plain language.</p>
        <div className="mt-8 flex w-full max-w-sm flex-col justify-center gap-3 sm:w-auto sm:max-w-none sm:flex-row">
          <Button size="xl" variant="primary" onClick={primary} data-testid="welcome-enter">
            {returning ? <ArrowRight size={19} aria-hidden/> : <Upload size={19} aria-hidden/>}{cta}
          </Button>
          <Button size="xl" onClick={() => enter(returning ? 'upload' : 'add')}>
            {returning ? <Upload size={18} aria-hidden /> : <Plus size={18} aria-hidden />}{returning ? 'Import CSV' : 'Enter manually'}
          </Button>
        </div>
        <p className="mt-4 text-xs text-muted">Information only, not investment advice.</p>
      </section>
      <div className="border-y border-border bg-background px-4 py-5"><LiveStrip /></div>
      <section id="features" className="mx-auto max-w-6xl px-5 py-20 sm:px-10" aria-labelledby="features-title">
        <h2 id="features-title" className="mb-12 text-balance text-4xl font-semibold tracking-[-.055em] sm:text-6xl">One brief. <em className="signal-serif">Six ways in.</em></h2>
        <div className="grid gap-x-12 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(([title,body],i) => <motion.article key={title} className="group border-t border-border py-8"
            initial={reduced ? false : {opacity:0,y:22}} whileInView={{opacity:1,y:0}} viewport={{once:true}} transition={{duration:0.4,delay:(i%3)*0.07}}>
            <div className="mb-6 flex items-center justify-between font-mono text-sm text-accent" aria-hidden>
              0{i+1}<div className="flex h-8 items-center gap-1">{Array.from({length:17},(_,k) =>
                <span key={k} className="w-0.5 bg-current motion-safe:transition-transform motion-safe:group-hover:scale-y-125"
                  style={{height:4+Math.abs(Math.sin(k*0.7+i)*Math.sin(k*0.21))*24,transitionDelay:k*10+'ms'}}/>)}</div>
            </div>
            <h3 className="text-xl font-semibold tracking-tight">{title}</h3>
            <p className="mt-3 text-[.95rem] leading-relaxed text-muted">{body}</p>
          </motion.article>)}
        </div>
      </section>
      <section className="border-t border-border bg-background px-5 py-16 text-center sm:px-10">
        <h2 className="text-4xl font-semibold tracking-tight">Three steps</h2>
        <ol className="mx-auto mt-10 grid max-w-5xl gap-6 text-left sm:grid-cols-3">
          {['Choose a CSV or enter your shares.', 'Check the rows and confirm.', 'Read or play your briefing.'].map((text,i) =>
            <motion.li key={text} initial={reduced ? false : {opacity:0,x:-16}} whileInView={{opacity:1,x:0}} transition={{duration:.35,delay:i*.08}} viewport={{once:true}}
              className="flex items-center gap-4 border-t border-border pt-4 text-sm font-medium"><span aria-hidden className="signal-serif text-4xl text-accent">{i+1}</span>{text}</motion.li>)}
        </ol>
        <Button className="mt-7" size="xl" variant="primary" onClick={primary} data-testid="welcome-enter-bottom">{cta}<ArrowRight size={18} aria-hidden /></Button>
        <div className="mx-auto max-w-6xl text-left"><Disclaimer/></div>
      </section>
    </main>
  </div>
}
