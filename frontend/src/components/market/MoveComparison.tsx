import { useEffect, useRef, useState } from 'react'
import { init, use as register } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent } from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import { Link } from 'react-router-dom'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { formatPercent } from '@/lib/format'
import { Delta } from '@/components/Delta'
import type { MarketMovers } from '@/lib/market'
import { Button } from '@/components/ui/button'

register([BarChart, GridComponent, SVGRenderer])

// A shared zero baseline compares percentage moves. The ranked lists below also show index points.
export default function MoveComparison({ data }: { data: MarketMovers }) {
  const [table, setTable] = useState(false)
  const [active, setActive] = useState(0)
  const plot = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion('tickers')
  const rows = [...data.risers, ...data.fallers]
  const selected = rows[active] ?? rows[0]
  useEffect(() => {
    const el = plot.current
    if (!el) return
    const chart = init(el, undefined, {renderer:'svg'})
    const items = [...data.risers, ...data.fallers]
    const draw = () => {
      const css = getComputedStyle(el)
      const color = (name:string) => css.getPropertyValue('--'+name).trim()
      chart.setOption({
        animation: !reduced, animationDuration: 320, animationDurationUpdate: 120,
        grid: {left:0,right:0,top:0,bottom:0},
        xAxis: {type:'value',show:false,scale:false},
        yAxis: {type:'category',inverse:true,data:items.map(r=>r.symbol),
          axisLabel:{show:false},axisTick:{show:false},axisLine:{lineStyle:{color:color('muted')}}},
        series:[{type:'bar', barWidth:12, silent:true, data:items.map(r=>({
          value:r.change_pct,itemStyle:{color:color(r.change_pct < 0 ? 'loss':'gain'),borderRadius:3,
            opacity:1}
        }))}]
      })
    }
    draw()
    const resize = new ResizeObserver(() => chart.resize())
    resize.observe(el)
    const theme = new MutationObserver(draw)
    theme.observe(document.documentElement,{attributes:true,attributeFilter:['class','data-contrast']})
    return () => {resize.disconnect(); theme.disconnect(); chart.dispose()}
  }, [data, reduced, table])
  if (!selected) return null
  return <section className="compare" aria-label="Daily percentage comparison">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold">Daily change (%)</h3>
      <Button aria-pressed={table} onClick={()=>setTable(!table)}>{table ? 'Show as chart' : 'Show as table'}</Button>
    </div>
    {table ? <table className="w-full text-sm"><caption className="sr-only">Daily percentage changes for KSE-100 movers</caption>
      <thead><tr><th scope="col">Stock</th><th scope="col">Change</th></tr></thead>
      <tbody>{rows.map(r=><tr key={r.symbol}><th scope="row"><Link className="inline-flex min-h-11 items-center" to={'/stock/'+r.symbol}>{r.symbol}</Link></th><td className="text-center"><Delta value={r.change_pct}/></td></tr>)}</tbody>
    </table> : <>
      <p className="text-sm text-muted" id="comparison-help">Bars start at zero. Falls extend left and rises right. Use the arrow keys to compare, then Enter to open a stock.</p>
      <div className="comparison-bars" role="group" aria-describedby="comparison-help" aria-label="KSE-100 risers and fallers by daily percentage">
        <div ref={plot} aria-hidden="true" className="comparison-plot"/>
        {rows.map((r,i)=><Link key={r.symbol} to={'/stock/'+r.symbol} tabIndex={r === selected ? 0 : -1} aria-label={r.symbol+' '+formatPercent(r.change_pct)+' '+r.name}
          onFocus={()=>setActive(i)} onMouseEnter={()=>setActive(i)} data-current={r===selected}
          onKeyDown={e=>{
            if (!['ArrowDown','ArrowUp'].includes(e.key)) return
            e.preventDefault()
            e.currentTarget.parentElement?.querySelectorAll('a')[(i+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length].focus()
          }}>
          <strong>{r.symbol}</strong><Delta value={r.change_pct}/>
        </Link>)}
      </div>
      <p className="text-sm"><strong>{selected.symbol}</strong> &middot; {selected.name}</p>
    </>}
  </section>
}
