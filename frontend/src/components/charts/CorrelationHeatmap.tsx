import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { DataTableToggle } from '@/components/charts/DataTableToggle'
import { useMode } from '@/hooks/useChartHooks'
import type { Relations } from '@/lib/api'
import { readableInk } from '@/lib/chart'
import { corrFill, describeCell, formatCorr, GRID_KEYS, moveInGrid, type GridKey } from '@/lib/relations'
import { cn } from '@/lib/utils'

type Heat = Relations['heatmap']

/** The colour key: the same two colours and grey the cells use, from −1 to +1. */
function Key({ mode }: { mode: 'light' | 'dark' }) {
  const stops = [-1, -0.5, 0, 0.5, 1].map((v) => corrFill(v, mode)).join(', ')
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted" data-testid="heatmap-legend">
      <span className="font-medium text-foreground">Correlation</span>
      <span className="num">−1 moved in opposite directions</span>
      <span aria-hidden="true" className="h-3 w-32 rounded-full" style={{ background: `linear-gradient(to right, ${stops})` }} />
      <span className="num">+1 moved together</span>
      <span>Grey = no pattern. Hatched = not enough saved days yet.</span>
    </div>
  )
}

function Table({ heat }: { heat: Heat }) {
  const rows = heat.matrix.flatMap((r, i) => r.filter((_, j) => j > i))
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={"Correlation table"}>
      <table className="num w-full text-sm">
        <caption className="sr-only">Correlation between each pair of holdings, from saved daily changes</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted">
            <th scope="col" className="py-2 pr-3 font-medium">Pair</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Correlation</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Daily changes used</th>
            <th scope="col" className="hidden py-2 pl-3 font-medium lg:table-cell">In words</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((c) => (
            <tr key={`${c.a}-${c.b}`} className="border-b border-border last:border-0">
              <th scope="row" className="whitespace-nowrap py-2 pr-3 text-left font-medium">{c.a} and {c.b}</th>
              <td className="whitespace-nowrap px-3 py-2 text-right font-semibold">{c.ready && c.r != null ? formatCorr(c.r) : '—'}</td>
              <td className="whitespace-nowrap px-3 py-2 text-right">{c.n}{c.ready ? '' : ` of ${heat.min_required}`}</td>
              <td className="hidden py-2 pl-3 text-muted lg:table-cell">{c.ready && c.r != null ? describeCell(c, heat.min_required).split(': ')[1] : (c.note ?? 'Collecting')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Grid({ heat }: { heat: Heat }) {
  const mode = useMode()
  const size = heat.labels.length
  const cells = useRef(new Map<string, HTMLDivElement>())
  const [stop, setStop] = useState<[number, number]>([0, Math.min(1, size - 1)])
  const [hot, setHot] = useState<[number, number] | null>(null)
  const [spoken, setSpoken] = useState('')
  const hintId = useId()
  const cell = heat.matrix[(hot ?? stop)[0]][(hot ?? stop)[1]]
  const cellSize = size > 9 ? 44 : 52

  const goTo = (r: number, c: number) => {
    setStop([r, c])
    cells.current.get(`${r},${c}`)?.focus()
    setSpoken(describeCell(heat.matrix[r][c], heat.min_required))
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>, r: number, c: number) => {
    if (!GRID_KEYS.has(e.key)) return
    e.preventDefault()
    const [nr, nc] = moveInGrid(r, c, size, e.key as GridKey)
    goTo(nr, nc)
  }

  return (
    <div>
      {/* Horizontally scrollable on a phone so every cell stays at least 44 px wide. */}
      <div className="overflow-x-auto pb-2">
        <div
          role="grid"
          aria-label={heat.summary ?? 'Correlation between your holdings'}
          aria-describedby={hintId}
          aria-rowcount={size + 1}
          aria-colcount={size + 1}
          className="num inline-grid gap-0.5 text-xs"
          style={{ gridTemplateColumns: `3.5rem repeat(${size}, minmax(${cellSize}px, 1fr))`, minWidth: `${56 + size * cellSize}px` }}
          data-testid="heatmap-grid"
        >
          <div role="row" className="contents">
            <div role="columnheader"><span className="sr-only">Stock</span></div>
            {heat.labels.map((l) => (
              <div key={l} role="columnheader" className="flex items-end justify-center pb-1 text-center font-semibold">{l}</div>
            ))}
          </div>
          {heat.matrix.map((row, r) => (
            <div key={heat.labels[r]} role="row" className="contents">
              <div role="rowheader" className="flex items-center pr-1 font-semibold">{heat.labels[r]}</div>
              {row.map((c, k) => {
                const fill = c.self ? 'var(--surface-muted)' : corrFill(c.r, mode)
                const isStop = stop[0] === r && stop[1] === k
                return (
                  <div
                    key={c.b}
                    ref={(el) => {
                      if (el) cells.current.set(`${r},${k}`, el)
                      else cells.current.delete(`${r},${k}`)
                    }}
                    role="gridcell"
                    tabIndex={isStop ? 0 : -1}
                    aria-label={describeCell(c, heat.min_required)}
                    onKeyDown={(e) => onKeyDown(e, r, k)}
                    onFocus={() => setHot([r, k])}
                    onBlur={() => setHot(null)}
                    onMouseEnter={() => setHot([r, k])}
                    onMouseLeave={() => setHot(null)}
                    onClick={() => goTo(r, k)}
                    data-ready={c.ready}
                    data-testid="heat-cell"
                    className={cn(
                      'flex min-h-11 cursor-default items-center justify-center rounded-md font-semibold outline-offset-2',
                      !c.ready && !c.self && 'border border-dashed border-border bg-[repeating-linear-gradient(135deg,transparent_0_5px,var(--border)_5px_6px)] text-muted',
                    )}
                    style={c.ready && !c.self ? { background: fill, color: readableInk(fill) } : c.self ? { background: fill } : undefined}
                  >
                    {c.self ? <span className="text-muted" aria-hidden="true">—</span> : c.ready && c.r != null ? formatCorr(c.r) : <span className="text-[10px] font-medium">{c.n}/{heat.min_required}</span>}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>
      <p id={hintId} className="mt-1 text-xs text-muted">Use the arrow keys to move between cells. Each cell says which two stocks it compares. On a narrow screen, swipe sideways to see every column.</p>
      <p className="mt-3 min-h-10 rounded-xl bg-surface-muted px-3 py-2 text-sm" data-testid="heat-readout">{describeCell(cell, heat.min_required)}</p>
      <p role="status" aria-live="polite" className="sr-only">{spoken}</p>
      <Key mode={mode} />
    </div>
  )
}

/** The correlation matrix: values printed in every cell, a diverging colour scale (teal / grey / magenta), a data table twin. */
export function CorrelationHeatmap({ heat }: { heat: Heat }) {
  return <DataTableToggle chart={<Grid heat={heat} />} table={<Table heat={heat} />} noun="heatmap" />
}
