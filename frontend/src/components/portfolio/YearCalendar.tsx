import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { DataTableToggle } from '@/components/charts/DataTableToggle'
import { Delta } from '@/components/Delta'
import { useMode } from '@/hooks/useChartHooks'
import { COLOR_RANGE_PCT, tileFill } from '@/lib/chart'
import { formatDay, formatRs } from '@/lib/format'
import { monthStarts, WEEKDAYS, yearGrid, type CalendarCell, type PortfolioCalendar } from '@/lib/market'
import { cn } from '@/lib/utils'

const CELL = 13
const GAP = 3

const describe = (c: CalendarCell) =>
  c.change_pct == null
    ? `${formatDay(c.date)}: no saved move${c.future ? ' (not yet)' : ''}.`
    : `${formatDay(c.date)}: ${c.change_pct > 0.005 ? '▲ up' : c.change_pct < -0.005 ? '▼ down' : 'unchanged'} ${Math.abs(c.change_pct).toFixed(2)}%, ${formatRs(c.change ?? 0, { signed: true, compact: false })}.`

/**
 * The portfolio's year as a calendar (like a GitHub contribution graph): one square per trading day, blue for a rise
 * and orange for a fall, deeper for bigger moves, with ▲/▼ in the readout and the table. As on screen, Left/Right move a
 * week and Up/Down move a trading day; the selected day is read out.
 */
export function YearCalendar({ data, today }: { data: PortfolioCalendar; today: string }) {
  const mode = useMode()
  const cols = useMemo(() => yearGrid(data.days, today), [data.days, today])
  const months = useMemo(() => monthStarts(cols), [cols])
  const lastWithData = useMemo(() => {
    for (let c = cols.length - 1; c >= 0; c--) for (let r = 4; r >= 0; r--) if (cols[c][r].change_pct != null) return [c, r] as const
    return [cols.length - 1, 0] as const
  }, [cols])
  const [pos, setPos] = useState<readonly [number, number] | null>(null)
  const [hover, setHover] = useState<CalendarCell | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  const cur = pos ?? lastWithData
  // On narrow screens start at the latest prices and keep the keyboard selection in view.
  const column = cur[0]
  useLayoutEffect(() => {
    const scroller = grid.current?.parentElement
    if (!scroller) return
    const left = 38 + column * (CELL + GAP)
    if (left < scroller.scrollLeft) scroller.scrollLeft = left - 4
    else if (left + CELL + 4 > scroller.scrollLeft + scroller.clientWidth)
      scroller.scrollLeft = left + CELL + 4 - scroller.clientWidth
  }, [column])
  const selected = hover ?? (pos ? cols[pos[0]][pos[1]] : null)

  const move = (e: KeyboardEvent) => {
    const [c, r] = cur
    let n: readonly [number, number] = cur
    if (e.key === 'ArrowLeft') n = [Math.max(0, c - 1), r] // a week earlier
    else if (e.key === 'ArrowRight') n = [Math.min(cols.length - 1, c + 1), r] // a week later
    else if (e.key === 'ArrowUp') n = r > 0 ? [c, r - 1] : [Math.max(0, c - 1), 4] // the trading day before
    else if (e.key === 'ArrowDown') n = r < 4 ? [c, r + 1] : [Math.min(cols.length - 1, c + 1), 0] // the trading day after
    else if (e.key === 'Home') n = [0, 0]
    else if (e.key === 'End') n = lastWithData
    else return
    e.preventDefault()
    setPos(n)
  }

  const s = data.summary
  const summary = s
    ? `Your holdings over ${s.count} saved trading days: rose on ${s.up}, fell on ${s.down}. Best day ${formatDay(s.best.date)} (${s.best.change_pct.toFixed(2)}%), worst day ${formatDay(s.worst.date)} (${s.worst.change_pct.toFixed(2)}%).`
    : 'No saved days yet.'
  const width = cols.length * (CELL + GAP) + 34

  const chart = (
    <figure className="m-0">
      <div className="overflow-x-auto pb-2" tabIndex={-1}>
        <div
          ref={grid}
          tabIndex={0}
          role="grid"
          aria-label={`Calendar of daily moves. ${summary} Arrow keys move between days.`}
          aria-activedescendant={pos ? `cal-${cols[pos[0]][pos[1]].date}` : undefined}
          onKeyDown={move}
          onFocus={() => !pos && setPos(lastWithData)}
          className="relative inline-block rounded-lg p-1 outline-none focus-visible:ring-2 focus-visible:ring-accent"
          style={{ width, minWidth: width }}
          data-testid="year-calendar"
        >
          <div className="relative mb-1 ml-[34px] h-4 text-[11px] text-muted" aria-hidden="true">
            {months.map((m) => (
              <span key={`${m.col}-${m.label}`} className="absolute" style={{ left: m.col * (CELL + GAP) }}>
                {m.label}
              </span>
            ))}
          </div>
          <div className="flex">
            <div className="mr-1 flex w-[30px] flex-col text-[10px] text-muted" aria-hidden="true" style={{ gap: GAP }}>
              {WEEKDAYS.map((d, i) => (
                <span key={d} style={{ height: CELL, lineHeight: `${CELL}px` }}>
                  {i % 2 === 0 ? d : ''}
                </span>
              ))}
            </div>
            <div className="flex" style={{ gap: GAP }} role="rowgroup">
              {cols.map((col, ci) => (
                <div key={col[0].date} className="flex flex-col" style={{ gap: GAP }} role="row">
                  {col.map((cell, ri) => {
                    const isSel = pos != null && pos[0] === ci && pos[1] === ri
                    return (
                      <div
                        key={cell.date}
                        id={`cal-${cell.date}`}
                        role="gridcell"
                        aria-label={describe(cell)}
                        aria-selected={isSel}
                        onMouseEnter={() => setHover(cell)}
                        onMouseLeave={() => setHover(null)}
                        onClick={() => setPos([ci, ri])}
                        className={cn('rounded-[3px]', cell.change_pct == null && 'border border-border', isSel && 'ring-2 ring-accent ring-offset-1 ring-offset-surface')}
                        style={{
                          width: CELL,
                          height: CELL,
                          background: cell.change_pct == null ? 'transparent' : tileFill(cell.change_pct, mode),
                          opacity: cell.future ? 0.3 : 1,
                        }}
                      />
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <p className="mt-2 min-h-10 text-sm" aria-live="polite" data-testid="calendar-readout">
        {selected ? describe(selected) : <span className="text-muted">Point at a day, or focus the calendar and use the arrow keys.</span>}
      </p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
        <span>▼ −{COLOR_RANGE_PCT}%</span>
        {[-3, -1.5, 0, 1.5, 3].map((v) => (
          <span key={v} aria-hidden="true" className="inline-block size-3 rounded-[3px]" style={{ background: tileFill(v, mode) }} />
        ))}
        <span>▲ +{COLOR_RANGE_PCT}%</span>
        <span className="ml-2 inline-block size-3 rounded-[3px] border border-border" aria-hidden="true" /> <span>no saved move</span>
      </div>
    </figure>
  )

  const table = (
    <div className="max-h-96 overflow-auto" tabIndex={0} role="region" aria-label="Monthly moves table">
      <table className="num w-full text-sm" data-testid="calendar-table">
        <caption className="sr-only">Your holdings&rsquo; move in each month (daily moves compounded), newest first</caption>
        <thead className="sticky top-0 bg-surface">
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <th scope="col" className="py-2 pr-3 font-semibold">Month</th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">Move</th>
            <th scope="col" className="py-2 text-right font-semibold">Saved days</th>
          </tr>
        </thead>
        <tbody>
          {[...data.months].reverse().map((m) => (
            <tr key={m.month} className="border-b border-border last:border-0">
              <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                {new Date(`${m.month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
              </th>
              <td className="py-1.5 pr-3 text-right">
                <Delta value={m.change_pct} />
              </td>
              <td className="py-1.5 text-right">{m.days}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )

  return (
    <div>
      {data.sentences.length > 0 && (
        <ul className="mb-4 space-y-1 text-sm" data-testid="calendar-facts">
          {data.sentences.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      )}
      <DataTableToggle chart={chart} table={table} />
    </div>
  )
}
