import { lazy, Suspense, useRef } from 'react'
import { Link } from 'react-router-dom'
import { motion, useInView, useScroll, useTransform } from 'motion/react'
import { ArrowUpRightIcon } from '@phosphor-icons/react/dist/ssr/ArrowUpRight'
import { useAppSettings } from '@/hooks/useAppSettings'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { Button } from './ui/button'

const ObjectView=lazy(()=>import('./FolioObject'))

// The lower navigation doubles as a scroll-controlled still life.
// Load Three only near the viewport and never run a continuous animation loop.
export function FolioBridge({holdings=false,paused=false}: {holdings?:boolean;paused?:boolean}) {
  const target=useRef<HTMLElement>(null)
  const art=useAppSettings().settings.art !== 'off'
  const still=useReducedMotion() || paused || !art
  const near=useInView(target,{margin:'300px',once:true})
  const {scrollYProgress}=useScroll({target,offset:['start end','end 75%']})
  const y=useTransform(scrollYProgress,[0,.75],[32,0])
  return <section ref={target} className="folio-bridge" data-testid="folio-bridge">
    <motion.div className="bridge-copy" style={still ? undefined : {y}}>
      <p className="folio-label">{holdings ? 'Portfolio' : 'Holdings'}</p>
      <h2>{holdings ? 'See the whole picture.' : 'From totals to shares.'}</h2>
      <Button asChild size="lg"><Link to={holdings ? '/portfolio' : '/holdings'}>
        {holdings ? 'View portfolio' : 'View holdings'}<ArrowUpRightIcon aria-hidden size={21}/>
      </Link></Button>
    </motion.div>
    {art && <div className="bridge-art" aria-hidden>
      {near && <Suspense fallback={null}><ObjectView coins={holdings} progress={scrollYProgress} still={still}/></Suspense>}
    </div>}
  </section>
}
