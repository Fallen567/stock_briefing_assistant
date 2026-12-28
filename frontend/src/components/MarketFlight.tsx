import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import type { SeriesPoint } from '@/lib/api'

gsap.registerPlugin(ScrollTrigger)

const points = new Intl.NumberFormat('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2})
const day = new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
const date = (d:string) => day.format(new Date(d+'T00:00:00Z'))

// Project parallel copies of the saved line towards a vanishing point.
// Only the front edge encodes closes. The copies give the ridge depth.
function Ridge({heights}: {heights:number[]}) {
  const line = heights.map((y,i) => `${1000*i/(heights.length-1)},${y}`).join(' ')
  return <>
    <defs>
      <linearGradient id="ridge-face" x2="0" y2="1">
        <stop stopColor="#f59e0b" stopOpacity=".85"/>
        <stop offset=".62" stopColor="#a65619" stopOpacity=".36"/>
        <stop offset="1" stopColor="#152538" stopOpacity="0"/>
      </linearGradient>
      <linearGradient id="ridge-ink">
        <stop stopColor="#f59e0b"/><stop offset=".46" stopColor="#fff5d5"/><stop offset="1" stopColor="#ffa252"/>
      </linearGradient>
      <pattern id="ridge-hatch" width="3" height="5" patternUnits="userSpaceOnUse">
        <path d="M0 0V5" stroke="#ffd995" opacity=".17" strokeWidth=".45"/>
      </pattern>
    </defs>
    <g className="ridge-depth">
      {Array.from({length:23},(_,n)=>{
        const depth = (23-n)/23
        return <polyline key={n} points={line} transform={`translate(${depth*27} ${-depth*68}) scale(${1-depth*.055} ${1-depth*.16})`}
          fill="none" stroke="#ffaf48" strokeOpacity={.14+(1-depth)*.51} strokeWidth="1.2" vectorEffect="non-scaling-stroke"/>
      })}
    </g>
    <polygon points={`0,670 ${line} 1000,670`} fill="url(#ridge-face)"/>
    <polygon points={`0,670 ${line} 1000,670`} fill="url(#ridge-hatch)" opacity=".6"/>
    <polyline fill="none" points={line} stroke="url(#ridge-ink)" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
    {heights.map((y,i)=><path key={i} d={`M${1000*i/(heights.length-1)} ${y}V600`} stroke="#ffeebb" strokeOpacity=".22" strokeWidth=".8" vectorEffect="non-scaling-stroke"/>)}
  </>
}

export function MarketFlight({series,still}: {series:SeriesPoint[];still:boolean}) {
  const frame = useRef<HTMLDivElement>(null)
  const [selected,setSelected] = useState(0)
  const end = series.length-1
  const index = Math.min(end,selected)
  const heights = useMemo(()=>{
    const prices=series.map(s=>s.close)
    const low=Math.min(...prices), high=Math.max(...prices)
    return prices.map(price=> high===low ? 310 : 470-280*(price-low)/(high-low))
  },[series])
  const ridge = useMemo(()=><Ridge heights={heights}/>,[heights])
  // Interpolate camera coordinates only. The readout always snaps to a real saved observation.
  const draw = useMemo(()=> (progress:number) => {
    const el=frame.current
    if (!el) return
    const pos=progress*end
    const i=Math.floor(pos)
    const y=heights[i]+(heights[Math.min(i+1,end)]-heights[i])*(pos-i)
    const shift=still ? 0 : (310-y)*.32
    const span=still ? 1 : 3.4
    const left=(1-span)*progress
    el.style.setProperty('--pan',left*100+'%')
    el.style.setProperty('--pitch',shift/10+'%')
    el.style.setProperty('--px',progress*100+'%')
    el.style.setProperty('--py',(shift+y)/10+'%')
    el.parentElement?.style.setProperty('--lift',still ? '0px' : (y-310)*.022+'svh')
    setSelected(Math.round(pos))
  },[end,heights,still])

  useLayoutEffect(()=>{
    const node=frame.current
    if(!node) return
    if(still) {draw(1);return}
    const camera={progress:0}
    const tween=gsap.to(camera,{progress:1,ease:'none',onUpdate:()=>draw(camera.progress),
      scrollTrigger:{trigger:node.parentElement,start:'top top',end:'bottom bottom',scrub:.35}})
    draw(camera.progress)
    return ()=>{tween.scrollTrigger?.kill(); tween.kill()}
  },[draw,still])

  const point=series[index]
  return <div className="flight" ref={frame} data-testid="flight">
    <div className="flight-space" role="img" aria-label={`KSE-100 closing levels, ${series.length} saved sessions from ${date(series[0].date)} to ${date(series[end].date)}. Each step is one saved session. Some dates may be missing.`}>
      <div className="flight-floor"/>
      <div className="ridge-track">
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden>{ridge}</svg>
      </div>
      <div className="flight-guide"/><div className="flight-orb"/>
    </div>
    <div className="flight-panel front-width">
      <div><span className="edition">KSE-100 &nbsp; / &nbsp; Close</span><strong>{points.format(point.close)}</strong></div>
      <label>{date(point.date)}
        <input type="range" min="0" max={end} value={index} aria-label="Saved KSE-100 session"
          aria-valuetext={`${date(point.date)}, ${points.format(point.close)} points`}
          onChange={e=>draw(Number(e.target.value)/end)}/>
      </label>
    </div>
  </div>
}

export function MarketTable({series}: {series:SeriesPoint[]}) {
  return <details className="front-width flight-data">
    <summary>KSE-100 saved sessions &middot; Show as table</summary>
    <p>Each step represents one saved close. Some trading dates may be missing.</p>
    <div tabIndex={0} role="region" aria-label="KSE-100 closing levels">
      <table><thead><tr><th scope="col">Session</th><th scope="col">Close (points)</th></tr></thead>
        <tbody>{series.map(p=><tr key={p.date}><th scope="row">{date(p.date)}</th><td>{points.format(p.close)}</td></tr>)}</tbody>
      </table>
    </div>
  </details>
}
