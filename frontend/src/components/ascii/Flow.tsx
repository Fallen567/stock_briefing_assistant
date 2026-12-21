import { useEffect, useRef } from 'react'

// Sample traveling waves on a character grid. The slope selects the wind glyph,
// and constructive interference creates bright crests on the water.
export function Flow({kind,moving}:{kind:'wind'|'water';moving:boolean}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const phase = useRef(0)
  useEffect(()=>{
    const el = canvas.current
    if (!el || /jsdom/i.test(navigator.userAgent)) return
    const ctx = el.getContext('2d')
    if (!ctx) return
    const sea = kind==='water'
    function draw() {
      if (!el || !ctx) return
      const t = phase.current
      ctx.clearRect(0,0,el.width,el.height)
      ctx.font='bold 14px monospace'
      ctx.fillStyle=sea?'#389bea':'#0eab91'
      for(let y=0;y<el.height;y+=16) {
        const swell=Math.sin(y/57+t*.6)
        for(let x=0;x<el.width;x+=10) {
          const angle=x/103-t+swell
          const wave=y/26+Math.sin(angle)*1.6+Math.cos(x/175+y/80-t*.4)
          const crest=Math.cos(wave)+(sea ? .65*Math.sin(x/39+t*1.4+y/26):0)
          if(crest<.38) continue
          ctx.globalAlpha=Math.min(1,crest*.8)
          const glyph=sea?(crest>1.3?'=':crest>.95?'~':crest>.68?'-':'.'):
            crest<.72?'.':Math.abs(Math.cos(angle))<.45?'-':Math.cos(angle)>0?'/':'\\'
          ctx.fillText(glyph,x,y)
        }
      }
    }
    function resize(){
      if(!el) return
      el.width=Math.min(1920,innerWidth)
      el.height=Math.min(1440,innerHeight)
      draw()
    }
    resize()
    window.addEventListener('resize',resize)
    const timer=moving?window.setInterval(()=>{
      if(!document.hidden){phase.current+=.045;draw()}
    },83):undefined
    return ()=>{window.clearInterval(timer);window.removeEventListener('resize',resize)}
  },[kind,moving])
  return <><canvas ref={canvas} className="h-full w-full" data-flow={kind} />
    <div className="absolute inset-0 bg-background/80 dark:bg-background/70"/></>
}
