import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ComfortButton } from '@/components/Comfort'
import { Check, FileSpreadsheet } from 'lucide-react'
import { ArrowDownIcon as ArrowDown } from '@phosphor-icons/react/dist/ssr/ArrowDown'
import { ArrowRightIcon as ArrowRight } from '@phosphor-icons/react/dist/ssr/ArrowRight'
import { ArrowUpRightIcon as ArrowUpRight } from '@phosphor-icons/react/dist/ssr/ArrowUpRight'
import { WaveformIcon as AudioLines } from '@phosphor-icons/react/dist/ssr/Waveform'
import { HandWavingIcon as Hand } from '@phosphor-icons/react/dist/ssr/HandWaving'
import { HeadphonesIcon as Headphones } from '@phosphor-icons/react/dist/ssr/Headphones'
import { StackIcon as Layers } from '@phosphor-icons/react/dist/ssr/Stack'
import { LockKeyIcon as LockKeyhole } from '@phosphor-icons/react/dist/ssr/LockKey'
import { ChatCircleDotsIcon as MessageCircle } from '@phosphor-icons/react/dist/ssr/ChatCircleDots'
import { MoonStarsIcon as Moon } from '@phosphor-icons/react/dist/ssr/MoonStars'
import { PauseIcon as Pause } from '@phosphor-icons/react/dist/ssr/Pause'
import { PlayIcon as Play } from '@phosphor-icons/react/dist/ssr/Play'
import { PlusCircleIcon as Plus } from '@phosphor-icons/react/dist/ssr/PlusCircle'
import { IntersectIcon as ScanLine } from '@phosphor-icons/react/dist/ssr/Intersect'
import { SunIcon as Sun } from '@phosphor-icons/react/dist/ssr/Sun'
import { UploadSimpleIcon as Upload } from '@phosphor-icons/react/dist/ssr/UploadSimple'
import { SplitText } from 'gsap/SplitText'
import { TourPrint } from '@/components/TourPrint'
import { motion, AnimatePresence } from 'motion/react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { BriefingSculpture } from '@/components/BriefingSculpture'
import './welcome.css'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { Delta } from '@/components/Delta'
import { Disclaimer } from '@/components/Disclaimer'
import { useAppSettings } from '@/hooks/useAppSettings'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useResource } from '@/hooks/useResource'
import { useTheme } from '@/hooks/useTheme'
import { MarketFlight, MarketTable } from '@/components/MarketFlight'
import { getHistory, getMarket } from '@/lib/api'
import { introSeen, readStored, writeStored } from '@/lib/briefingSettings'
import { formatDay } from '@/lib/format'
import { markWelcomePassed } from '@/lib/profile'

// Bound geometry and keep the same saved sessions in the readout and table.
const loadTrack = async () => (await getHistory(['KSE100'],120)).series.KSE100?.slice(-36) ?? []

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

gsap.registerPlugin(ScrollTrigger, SplitText)

const chapters = [
  {icon:Headphones, name:'Listen', title:'Hear the day in a minute.', text:'Play your market and portfolio briefing. Follow the transcript, skip a section or replay what matters.'},
  {icon:MessageCircle, name:'Ask', title:'Ask in your own words.', text:'Type or say "How did my portfolio do?" or ask about one company. Read the answer or hear it aloud.'},
  {icon:Layers, name:'Explore', title:'See the whole exchange.', text:'Start with a sector, then open a company. Turn the 3D market view to compare company sizes. Hear a stock trend as a sequence of notes.'},
  {icon:ScanLine, name:'Compare', title:'Put a move in context.', text:'Compare each share with the KSE-100 and its sector. Check company notices alongside the numbers.'},
  {icon:Hand, name:'Control', title:'Choose how to navigate.', text:'Use keys, voice or optional hand gestures. Switch from a chart to its data table whenever you like.'},
  {icon:LockKeyhole, name:'Privacy', title:'Skip the sign-up.', text:'This browser saves your holdings. The server processes them for each calculation. Export a CSV to move devices.'},
]
const steps = [
  ['Add your holdings', 'Choose a CSV file or enter a company, share count, price and date.'],
  ['Review the rows', 'Check the preview and correct any flagged entries before saving.'],
  ['Play your briefing', 'Open Home to read the summary or press Play briefing to listen.'],
]

function SetupPreview({frozen}: {frozen:boolean}) {
  const [step,setStep] = useState(0)
  return <div className="setup-grid">
    <div>
      <p className="edition">Getting started</p>
      <h2>Three <em>steps</em></h2>
      <ol>{steps.map(([title,text],i) =>
        <li key={title}>
          <button aria-expanded={step===i} aria-controls={`step-${i}`} onClick={() => setStep(i)}>
            <span className="edition" aria-hidden>0{i+1}</span>{title}
            <ArrowRight aria-hidden size={21}/>
          </button>
          <div id={`step-${i}`} hidden={step!==i}><p>{text}</p></div>
        </li>)}</ol>
    </div>
    <div className="proof" aria-hidden>
      <div className="proof-back" />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} className="proof-paper" initial={frozen ? false : {opacity:0,rotate:7,y:28}} animate={{opacity:1,rotate:-4,y:0}} exit={{opacity:0,x:frozen ? 0 : -24}} transition={{duration:frozen ? 0 : .24}}>
          <div className="proof-heading"><AudioLines/>PSX Briefing<span>0{step+1} / 03</span></div>
          {step===2 ? <>
            <p className="proof-title">Daily briefing</p>
            <div className="proof-sound">{Array.from({length:38},(_,i)=><i key={i} style={{height:(12+68*Math.abs(Math.sin(i*1.83)*Math.sin(i*.17)))+'%',animationDelay:(-.08*i)+'s'}}/>)}</div>
            <div className="proof-track"><Play fill="currentColor" size={16}/>Market &nbsp; / &nbsp; Portfolio</div>
          </> : <>
            <p className="proof-title">{step===0 ? 'Holdings.csv' : 'Review entries'}</p>
            {['Company','Shares','Price per share','Purchase date'].map(label=><div key={label} className="proof-row">{label}{step===1 ? <Check size={18}/> : <span/>}</div>)}
            <span className="proof-stamp">{step===0 ? <FileSpreadsheet/> : <Check/>}</span>
          </>}
        </motion.div>
      </AnimatePresence>
    </div>
  </div>
}

export default function Welcome() {
  const navigate = useNavigate()
  const from = useLocation().state?.from
  const destination = typeof from === 'string' && /^\/(portfolio|stock|market|settings|study|holdings)([/?]|$)/.test(from) ? from : '/'
  const { intro } = useBriefing()
  const theme = useTheme()
  const reduced = useReducedMotion()
  const { settings } = useAppSettings()
  const art = settings.art !== 'off' && settings.accents
  const canvas = art && settings.ambient && settings.motion !== 'off'
  const returning = introSeen()
  const [paused,setPaused] = useState(() => readStored('welcome.art') === 'off')
  const [chapter,setChapter] = useState(0)
  const [small,setSmall] = useState(() => matchMedia('(max-width:760px)').matches)
  useEffect(() => {
    const mq = matchMedia('(max-width:760px)')
    const sync = () => setSmall(mq.matches)
    mq.addEventListener('change',sync)
    return () => mq.removeEventListener('change',sync)
  },[])
  const frozen = reduced || paused || !art || !settings.choreography
  const {data:sessions} = useResource(loadTrack)
  const track = sessions && sessions.length >= 2 ? sessions : null
  const flight = !!track && canvas && !frozen
  const root = useRef<HTMLDivElement>(null)
  const dark = theme.pref === 'dark' || (theme.pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => { document.title = 'PSX Briefing | Your portfolio, explained' }, [])
  useLayoutEffect(() => {
    if (frozen) return
    const context = gsap.context(() => {
      const lines = SplitText.create('.cover-word', {type:'words',aria:'none'})
      gsap.from(lines.words, {yPercent:110, rotate:4, opacity:0, stagger:.085, duration:.62, ease:'power4.out'})
      gsap.utils.toArray<HTMLElement>('.setup-grid h2,.last-call h2').forEach(el => {
        const split = SplitText.create(el,{type:'words',aria:'none'})
        gsap.from(split.words,{yPercent:65,opacity:0,stagger:.08,duration:.4,ease:'power3.out',
          scrollTrigger:{trigger:el,start:'top 94%',once:true}})
      })
      gsap.from('.cover-intro,.cover-actions', {y:14,opacity:0,duration:.4,delay:.2,stagger:.06})
      if (canvas) gsap.to('.cover-object', {scale:1.28,yPercent:14,ease:'none',scrollTrigger:{
        trigger:'.cover',start:'top top',end:'bottom top',scrub:.4,
      }})
      gsap.fromTo('.type-reel', {xPercent:-3}, {xPercent:-36,ease:'none',
        scrollTrigger:{trigger:'.reel-window',start:'top bottom',end:'bottom top',scrub:.55}})
      gsap.utils.toArray<HTMLElement>('.chapter').forEach((el,index) => {
        if (flight) {
          const title = SplitText.create(el.querySelector('h3')!,{type:'words',aria:'none'})
          const timeline = gsap.timeline({scrollTrigger:{trigger:el,start:'top 98%',end:'bottom 6%',scrub:.24}})
          timeline.fromTo(el,{opacity:0},{opacity:1,duration:.22},0)
            .from(title.words,{opacity:0,yPercent:75,rotationX:-50,stagger:.027,duration:.22},.04)
            .from(el.querySelector('p'),{opacity:0,y:18,duration:.17},.17)
            .to(el,{opacity:0,duration:.19},.81)
        } else {
          gsap.from(el.querySelector('.chapter-body'), {y:24,opacity:0,duration:.45,ease:'power2.out',
            scrollTrigger:{trigger:el,start:'top 97%',once:true}})
        }
        ScrollTrigger.create({trigger:el,start:'top 60%',end:'bottom 60%',onToggle:self=>{
          if (self.isActive) setChapter(index)
        }})
      })
      gsap.fromTo('.proof', {rotate:8,scale:.8,yPercent:5},{rotate:-3,scale:1.05,yPercent:-3,ease:'none',
        scrollTrigger:{trigger:'.proof',start:'top bottom',end:'bottom 30%',scrub:.5}})
    },root)
    return () => context.revert()
  },[frozen,small,flight,canvas])

  function enter(action: 'add' | 'upload' | 'open') {
    intro.close()
    markWelcomePassed()
    void navigate(action === 'open' ? destination : '/holdings', {state:{[action]:true}})
  }
  const primary = (bottom=false) => <motion.button whileTap={frozen || !settings.transitions ? undefined : {scale:.96}} className="go-brief" onClick={() => enter(returning ? 'open':'upload')}
    data-testid={bottom ? 'welcome-enter-bottom':'welcome-enter'}>
    <span>{returning ? 'Open my portfolio' : 'Import portfolio CSV'}</span>
    <span className="go-icon" aria-hidden>{returning ? <ArrowUpRight/> : <Upload/>}</span>
  </motion.button>

  return <div className="front" data-still={frozen} ref={root}>
    <a href="#welcome-main" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-surface focus:p-4">Skip to main content</a>
    <header className="front-nav">
      <div className="front-width">
        <span className="mast"><AudioLines weight="bold" aria-hidden/>PSX Briefing</span>
        <nav className="front-sections" aria-label="On this page">
          <a href="#features">Features</a><a href="#start">How it works</a>
        </nav>
        <div className="front-tools"><ComfortButton/>
          {art && settings.choreography && !reduced && <button data-testid="welcome-art-pause" aria-label={paused?'Play art':'Pause art'} onClick={()=>{
            writeStored('welcome.art',paused?'on':'off')
            setPaused(!paused)
          }}>{paused ? <Play weight="fill" size={17} aria-hidden/> : <Pause weight="fill" size={17} aria-hidden/>}{paused?'Play':'Pause'}</button>}
          <button aria-label={dark?'Use light theme':'Use dark theme'} onClick={()=>theme.set(dark?'light':'dark')}>{dark?<Sun weight="duotone" size={21}/>:<Moon weight="duotone" size={21}/>}</button>
          <button className="front-open" onClick={()=>enter('open')} data-testid="welcome-enter-top">{destination==='/'?'Dashboard':'Continue'} <ArrowUpRight size={16} aria-hidden/></button>
        </div>
      </div>
    </header>
    <main id="welcome-main" tabIndex={-1} className="outline-none">
      <section className="cover" aria-labelledby="welcome-title">
        <div className="front-width cover-layout" data-art={art}>
          <div className="cover-copy">
            <p className="edition"><span className="radio-mark" aria-hidden/>Pakistan Stock Exchange</p>
            <h1 id="welcome-title">
              <span><span className="cover-word">Your portfolio,</span></span>{' '}
              <span><em className="cover-word">out loud.</em></span>
            </h1>
            <p className="cover-intro">See how your shares moved against the KSE-100. Read the highlights or listen to your daily briefing.</p>
            <div className="cover-actions">
              {primary()}
              <button className="side-action" onClick={()=>enter(returning?'upload':'add')}>{returning?<Upload size={17} aria-hidden/>:<Plus weight="duotone" size={21} aria-hidden/>}{returning?'Import CSV':'Enter manually'}</button>
            </div>
            <p className="cover-note">Information only, not investment advice.</p>
          </div>
          {art && <div className="cover-plate" aria-hidden>
            <div className="plate-grid"/>{canvas ? <div className="cover-object"><BriefingSculpture frozen={frozen}/></div> : <div className="still-wave">{Array.from({length:33},(_,i)=><i key={i} style={{height:(20+65*Math.sin(i*.28)**2)+'%'}}/>)}</div>}
            <div className="plate-caption">PSX / AUDIO BRIEFING</div>
          </div>}
        </div>
      </section>
      <div className="market-line"><div className="front-width"><LiveStrip/>
        <a href="#features" className="edition">Explore <ArrowDown size={16} aria-hidden/></a>
      </div></div>
      <section id="features" className="tour">
        <div className="reel-window" aria-hidden>
          <div className="type-reel">{[0,1,2].map(i=><span key={i}>Listen. <em>Explore.</em> Understand. <AudioLines/></span>)}</div>
        </div>
        {flight && <h2 className="flight-title front-width">One brief. <em>Six ways in.</em></h2>}
        <div className="tour-run" data-flight={flight}>
        {track && <MarketFlight series={track} still={frozen}/>}
        <div className="front-width tour-grid">
          <div className="tour-hold">
            {!flight && <h2>One brief. <em>Six ways in.</em></h2>}
            {canvas && !small && !flight && <div className="tour-object" aria-hidden><TourPrint key={chapter} index={chapter} still={frozen}/></div>}
            {!frozen && <div className="tour-indicator edition" aria-hidden>0{chapter+1} &nbsp;/&nbsp; 06 <span/>{chapters[chapter].name}</div>}
          </div>
          <div>{chapters.map(({icon:Icon,title,text},i)=>
            <article key={title} className="chapter" data-active={!frozen && chapter===i}>
              <div className="chapter-copy">
              <div className="chapter-flag"><Icon weight="duotone" aria-hidden/><span className="edition">0{i+1} / {chapters[i].name}</span></div>
              {small && canvas && !flight && <TourPrint index={i} still={frozen}/>}
              <div className="chapter-body"><h3>{title}</h3><p>{text}</p></div>
              </div>
              {flight && <TourPrint index={i} still={false}/>}
            </article>)}</div>
        </div>
        </div>
        {track && <MarketTable series={track}/>}
      </section>
      <section id="start" className="front-width setup-section">
        <SetupPreview frozen={frozen || !settings.transitions}/>
        <div className="last-call"><h2>Ready to <em>listen?</em></h2>{primary(true)}</div>
        <Disclaimer/>
      </section>
    </main>
  </div>
}
