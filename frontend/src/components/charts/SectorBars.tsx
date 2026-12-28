import { motion } from 'motion/react'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { Info } from 'lucide-react'
import { DataTableToggle } from '@/components/charts/DataTableToggle'
import { InfoPopover } from '@/components/charts/InfoPopover'
import type { Insight } from '@/lib/api'
import { formatRs } from '@/lib/format'
import { DURATION, EASE } from '@/lib/motion'

export interface SectorWeight {
  sector: string
  value: number
  weight_pct: number
}

/**
 * Sector weights as thin horizontal bars that grow from zero. One quiet colour: the length carries the
 * amount, the number sits at the tip. A sector the backend flagged as a big share gets a written note
 * (never only a colour change).
 */
export function SectorBars({ sectors, notes }: { sectors: SectorWeight[]; notes: Record<string, Insight> }) {
  const reduced = useReducedMotion('tickers')
  const max = Math.max(...sectors.map((s) => s.weight_pct), 1)
  const chart = (
    <ul aria-label="Share of your portfolio by sector" className="grid gap-4">
      {sectors.map((s, i) => {
        const note = notes[s.sector]
        return (
          <li key={s.sector}>
            <div className="flex items-center gap-3">
              <span className="w-28 shrink-0 text-sm sm:w-56">{s.sector}</span>
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <div className="h-4 min-w-1 rounded-r-[4px]" style={{ width: `${(s.weight_pct / max) * 82}%` }}>
                  <motion.div
                    className="h-full w-full rounded-r-[4px] bg-[var(--chart-bar)]"
                    style={{ transformOrigin: 'left' }}
                    initial={reduced ? false : { scaleX: 0 }}
                    animate={{ scaleX: 1 }}
                    transition={{ duration: DURATION.slow, ease: EASE, delay: reduced ? 0 : i * 0.04 }}
                  />
                </div>
                <span className="num text-sm font-semibold">{s.weight_pct.toFixed(0)}%</span>
              </div>
            </div>
            {note && (
              <p className="mt-1.5 flex flex-wrap items-center gap-x-1 text-xs sm:pl-[15rem]">
                <Info aria-hidden="true" size={14} className="shrink-0" />
                <span className="font-medium">{note.text}</span>
                <InfoPopover>{note.how_we_know}</InfoPopover>
              </p>
            )}
          </li>
        )
      })}
    </ul>
  )
  const table = (
    <table className="num w-full text-sm">
      <caption className="sr-only">Share of your portfolio by sector</caption>
      <thead>
        <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
          <th scope="col" className="py-2 font-semibold">Sector</th>
          <th scope="col" className="py-2 text-right font-semibold">Value</th>
          <th scope="col" className="py-2 text-right font-semibold">Share</th>
        </tr>
      </thead>
      <tbody>
        {sectors.map((s) => (
          <tr key={s.sector} className="border-b border-border last:border-0">
            <th scope="row" className="py-2 text-left font-normal">{s.sector}</th>
            <td className="py-2 text-right">{formatRs(s.value, { compact: false })}</td>
            <td className="py-2 text-right font-semibold">{s.weight_pct.toFixed(1)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
  return <DataTableToggle chart={chart} table={table} />
}
