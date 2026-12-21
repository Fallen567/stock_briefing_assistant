import { CalendarDays, ChevronLeft, ChevronRight, ExternalLink, List } from 'lucide-react'
import { useCallback, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useResource } from '@/hooks/useResource'
import { getCalendar, type CalendarNotice } from '@/lib/api'
import { formatDay } from '@/lib/format'
import { groupByDay, monthGrid, monthTitle, NOTICE_LABELS, shiftMonth, type DayCell } from '@/lib/relations'
import { cn } from '@/lib/utils'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const currentMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }).slice(0, 7)

function NoticeLine({ n }: { n: CalendarNotice }) {
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-1 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm">
          <Link to={`/stock/${n.symbol}`} className="inline-flex min-h-11 min-w-11 items-center justify-center font-semibold underline underline-offset-2">{n.symbol}</Link>{' '}
          <span className="rounded-md border border-border px-1.5 py-0.5 text-xs font-medium">{NOTICE_LABELS[n.label]}</span>
        </p>
        <p className="mt-1 text-sm text-muted">{n.title}</p>
      </div>
      {n.url && (
        <a href={n.url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline underline-offset-2">
          Open the PSX notice <ExternalLink aria-hidden="true" size={14} />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      )}
    </li>
  )
}

function ListView({ items }: { items: CalendarNotice[] }) {
  const days = groupByDay(items)
  if (days.length === 0) return null
  return (
    <div className="grid gap-5" data-testid="notice-list">
      {days.map((d) => (
        <section key={d.date} aria-label={`Published ${formatDay(d.date)}`}>
          <h3 className="text-sm font-semibold">Published {formatDay(d.date)}</h3>
          <ul className="mt-2 divide-y divide-border">{d.items.map((n, i) => <NoticeLine key={`${n.symbol}-${n.title}-${n.url ?? i}`} n={n} />)}</ul>
        </section>
      ))}
    </div>
  )
}

function Grid({ month, items, onPick, picked }: { month: string; items: CalendarNotice[]; onPick: (d: DayCell | null) => void; picked: string | null }) {
  const weeks = monthGrid(month, items)
  const cells = useRef(new Map<string, HTMLButtonElement>())
  const firstWithNotice = weeks.flat().find((c) => c.notices.length > 0)
  const [stop, setStop] = useState<string>(picked ?? firstWithNotice?.date ?? weeks.flat().find((c) => c.inMonth)!.date)
  const flat = weeks.flat()
  const index = Math.max(0, flat.findIndex((c) => c.date === stop))
  const hintId = useId()

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const delta: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    let to = index
    if (e.key in delta) to = index + delta[e.key]
    else if (e.key === 'Home') to = index - (index % 7)
    else if (e.key === 'End') to = index - (index % 7) + 6
    else return
    e.preventDefault()
    const next = flat[to]
    if (!next?.inMonth) return // the grey days of other months are not stops
    setStop(next.date)
    cells.current.get(next.date)?.focus()
  }

  return (
    <div>
      <div role="grid" aria-label={`Notices published in ${monthTitle(month)}`} aria-describedby={hintId} className="grid grid-cols-7 gap-1" data-testid="notice-grid">
        <div role="row" className="contents">
          {WEEKDAYS.map((w) => <div key={w} role="columnheader" className="pb-1 text-center text-xs font-semibold text-muted">{w}</div>)}
        </div>
        {weeks.map((week) => (
          <div key={week[0].date} role="row" className="contents">
            {week.map((c) => {
              const count = c.notices.length
              // WCAG 2.5.3: the name starts with the words drawn in the cell (day number, count, symbols), then the full sentence.
              const syms = [...new Set(c.notices.map((n) => n.symbol))] // each company once, however many notices it published
              const shown = count > 0 ? `${c.day} ${count} notice${count === 1 ? '' : 's'} ${syms.slice(0, 2).join(' ')}${syms.length > 2 ? ` +${syms.length - 2}` : ''}, ` : `${c.day}, `
              const label = `${shown}${formatDay(c.date)}: ${count === 0 ? 'no notices published' : `${count} notice${count === 1 ? '' : 's'} published: ${syms.join(', ')}`}`
              return (
                <div key={c.date} role="gridcell" aria-selected={picked === c.date || undefined}>
                  {c.inMonth ? (
                    <button
                      ref={(el) => {
                        if (el) cells.current.set(c.date, el)
                        else cells.current.delete(c.date)
                      }}
                      type="button"
                      tabIndex={c.date === stop ? 0 : -1}
                      aria-label={label}
                      aria-pressed={picked === c.date}
                      onClick={() => {
                        setStop(c.date)
                        onPick(picked === c.date ? null : c)
                      }}
                      onKeyDown={onKeyDown}
                      data-testid="day-cell"
                      data-count={count}
                      className={cn(
                        'flex min-h-16 w-full flex-col items-start rounded-lg border border-border p-1.5 text-left transition-colors hover:bg-surface-muted',
                        count > 0 && 'bg-surface-muted',
                        picked === c.date && 'border-accent ring-2 ring-accent',
                      )}
                    >
                      <span className="num text-xs font-semibold">{c.day}</span>{' '}
                      {count > 0 && (
                        <span className="mt-auto text-[11px] font-semibold leading-tight">
                          {count} notice{count === 1 ? '' : 's'}{' '}
                          <span className="block truncate font-medium text-muted">{syms.slice(0, 2).join(' ')}{syms.length > 2 ? ` +${syms.length - 2}` : ''}</span>
                        </span>
                      )}
                    </button>
                  ) : (
                    <div aria-hidden="true" className="min-h-16 rounded-lg bg-surface-muted/40" />
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <p id={hintId} className="mt-2 text-xs text-muted">Use the arrow keys to move between days, and Enter to see that day&rsquo;s notices. Each day shows when PSX published a notice.</p>
    </div>
  )
}

/**
 * A calendar of NOTICES, not of events. PSX notices carry the day they were PUBLISHED; the date of the meeting or payout
 * they mention is not in the data we read, so this page never claims one. Month grid on a wide screen, list on a phone,
 * and a list button for anyone who prefers it.
 */
export function NoticeCalendar() {
  const [month, setMonth] = useState(currentMonth)
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [picked, setPicked] = useState<string | null>(null)
  const load = useCallback((signal?: AbortSignal) => getCalendar(month, signal), [month])
  const cal = useResource(load)
  const data = cal.data
  const ready = !!data && data.month === month
  const items = ready ? data.items : []
  const pickedItems = picked ? items.filter((n) => n.date === picked) : []

  return (
    <div className="grid gap-4">
      <Card aria-labelledby="cal-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle id="cal-title">Notices from PSX</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-2">
            <Button size="icon" aria-label="Previous month" onClick={() => { setMonth(shiftMonth(month, -1)); setPicked(null) }}><ChevronLeft aria-hidden="true" size={20} /></Button>
            <h2 className="min-w-0 text-center text-base font-semibold sm:min-w-28" aria-live="polite" data-testid="cal-month">{monthTitle(month)}</h2>
            <Button size="icon" aria-label="Next month" onClick={() => { setMonth(shiftMonth(month, 1)); setPicked(null) }}><ChevronRight aria-hidden="true" size={20} /></Button>
            </div>
            <Button size="md" onClick={() => { setMonth(currentMonth()); setPicked(null) }}>This month</Button>
          </div>
        </div>
        <p className="mt-3 max-w-prose rounded-xl bg-surface-muted px-3 py-2 text-sm" data-testid="cal-honesty">
          <span className="font-semibold">What the dates mean:</span> each date is the day PSX <em>published</em> the notice. A results or board-meeting
          notice may refer to a meeting on a later day; this app does not read that day, so it does not show one.
        </p>

        {/* The grid needs width; on a phone the list is the main view. The button lets anyone choose the other. */}
        <div role="group" aria-label="Calendar view" className="mt-4 hidden gap-2 md:flex">
          <Button size="md" aria-pressed={view === 'grid'} onClick={() => setView('grid')} className={cn(view === 'grid' && 'border-accent ring-2 ring-accent')}>
            <CalendarDays aria-hidden="true" size={18} /> Month grid
          </Button>
          <Button size="md" aria-pressed={view === 'list'} onClick={() => setView('list')} className={cn(view === 'list' && 'border-accent ring-2 ring-accent')}>
            <List aria-hidden="true" size={18} /> List
          </Button>
        </div>

        <div className="mt-4">
          {!ready && cal.error ? (
            <div role="alert">
              <p className="text-sm">{cal.error}</p>
              <Button className="mt-3" onClick={cal.retry}>Try again</Button>
            </div>
          ) : !data || !ready ? (
            <div role="status"><span className="sr-only">Loading notices</span><Skeleton className="h-64 rounded-xl" /></div>
          ) : data.held_count === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted" data-testid="cal-no-holdings">
              Notices are read for the companies you hold. <Link to="/holdings" className="font-semibold text-foreground underline underline-offset-2">Add a holding</Link> and its notices appear here.
            </p>
          ) : (
            <>
              <div className={cn(view === 'grid' ? 'hidden md:block' : 'hidden')}>
                <Grid key={month} month={month} items={items} onPick={(d) => setPicked(d ? d.date : null)} picked={picked} />
                {picked && (
                  <div className="mt-4 rounded-xl border border-border p-4" data-testid="day-detail">
                    <h3 className="text-sm font-semibold">Published {formatDay(picked)}</h3>
                    {pickedItems.length === 0 ? <p className="mt-1 text-sm text-muted">No notices were published on this day.</p> : <ul className="mt-2 divide-y divide-border">{pickedItems.map((n, i) => <NoticeLine key={`${n.symbol}-${n.title}-${n.url ?? i}`} n={n} />)}</ul>}
                  </div>
                )}
              </div>
              <div className={cn(view === 'grid' ? 'md:hidden' : 'block')}>
                {items.length === 0 ? null : <ListView items={items} />}
              </div>
              {items.length === 0 && (
                <p className="mt-1 rounded-xl border border-dashed border-border p-5 text-sm text-muted" data-testid="cal-empty">
                  No notices were published in {monthTitle(month)} for your {data.held_count} holding{data.held_count === 1 ? '' : 's'}.
                  {data.latest ? ` The app has notices saved from ${formatDay(data.earliest!)} to ${formatDay(data.latest)}.` : ' The app has not saved any notices yet.'}
                  {data.latest && data.latest.slice(0, 7) !== month && (
                    <Button size="md" className="mt-3 flex" data-testid="cal-jump-latest" onClick={() => { setMonth(data.latest!.slice(0, 7)); setPicked(null) }}>
                      Show {monthTitle(data.latest.slice(0, 7))}, the latest month with notices
                    </Button>
                  )}
                </p>
              )}
              <p className="mt-4 text-xs text-muted">{items.length} notice{items.length === 1 ? '' : 's'} in {monthTitle(month)} · read for {data.held_count} holding{data.held_count === 1 ? '' : 's'} · from the PSX data portal</p>
            </>
          )}
        </div>
      </Card>
    </div>
  )
}
