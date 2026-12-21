import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAppSettings } from '@/hooks/useAppSettings'
import type { Overview } from '@/lib/api'
import { Delta } from '@/components/Delta'
import { formatRs } from '@/lib/format'

export function Impact({data}: {data: NonNullable<Overview['impact']>}) {
  const {settings: {depth, art}, set} = useAppSettings()
  const [sector, group] = useState(false)
  const [all, expand] = useState(false)
  const simple = depth === 'Beginner'
  const rows: (typeof data.sectors[number] & Partial<typeof data.stocks[number]>)[] = sector ? data.sectors : data.stocks
  const limit = simple ? 1 : data.preview
  return <section aria-label="Daily impact" className="mt-5 border-t border-border pt-4 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-base font-semibold">{art === 'expressive' && <span aria-hidden="true" className="mr-2 font-mono text-accent">~/^</span>}What moved your portfolio?</h3>
      <div role="group" aria-label="Impact detail" className="flex flex-wrap rounded-xl border border-border bg-background p-1">
        {(['Beginner','Standard','Advanced'] as const).map(d =>
          <button key={d} aria-pressed={depth===d} onClick={()=>{set({depth:d});expand(false)}}
            className="min-h-11 rounded-lg px-2 text-xs font-semibold text-muted hover:text-foreground aria-pressed:bg-accent aria-pressed:text-accent-foreground sm:px-4">{d}</button>)}
      </div>
    </div>
    {data.partial && <p className="mt-2 font-medium">Partial results. Some prices or daily changes are missing.</p>}
    {!rows.length ? <p>Waiting for daily changes.</p> : <>
      <div className="my-2 flex flex-wrap items-center justify-between gap-x-3">
        <p className="max-w-prose text-muted">{simple ? 'The largest change in your money comes first. Even a small price change matters when you own many shares.' :
          depth==='Standard' ? 'Ranked by the size of each gain or loss in rupees.' :
          'Daily contribution = shares × price change since the previous close. Weight uses current market value.'}</p>
        <button className="min-h-11 font-semibold text-accent underline-offset-4 hover:underline" onClick={()=>{group(!sector);expand(false)}}>{sector?'Group by stock':'Group by sector'}</button>
      </div>
      <ul className="divide-y divide-border rounded-xl border border-border bg-background/60 px-4">
        {rows.slice(0,all ? undefined : limit).map(r=>
          <li key={r.label} className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 py-1">
            {sector ? <span className="py-2 font-medium">{r.label}</span> :
              <Link className="inline-flex min-h-11 min-w-11 items-center font-semibold hover:underline" to={'/stock/'+r.label}>{r.label}</Link>}
            {depth==='Advanced' && r.shares != null && <span className="flex flex-wrap gap-3 text-xs text-muted">
              {r.shares.toLocaleString("en-PK")} shares · {r.weight?.toFixed(2)}% weight {r.move!=null && <Delta value={r.move}/>}</span>}
            <span className={'num font-semibold '+(r.amount>0?'text-gain':r.amount<0?'text-loss':'text-muted')}>
              {r.amount>0?'▲ ':r.amount<0?'▼ ':''}{formatRs(r.amount,{signed:true,compact:false})}
            </span>
          </li>)}
      </ul>
      {rows.length>limit && <button aria-expanded={all} className="min-h-11 font-medium text-accent" onClick={()=>expand(!all)}>{all?'Show fewer':sector?'Show all sectors':'Show all stocks'}</button>}
    </>}
  </section>
}
