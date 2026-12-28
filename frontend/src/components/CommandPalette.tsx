import * as Radix from '@radix-ui/react-dialog'
import { Camera, CalendarDays, ChartPie, CornerDownLeft, Grid3x3, House, Info, Keyboard, LineChart, MessageCircle, Play, Plus, Search, Settings, Wallet, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAsk } from '@/components/ask/AskProvider'
import { useGesturesOptional } from '@/components/gestures/GestureProvider'
import { useHoldings } from '@/hooks/useHoldings'
import { searchSymbols, type SymbolResult } from '@/lib/api'
import { arrange, GROUP_ORDER, moveActive, type PaletteItem } from '@/lib/palette'
import { cn } from '@/lib/utils'

const ICONS: Record<string, LucideIcon> = {
  gestures: Camera,
  about: Info,
  home: House, market: LineChart, portfolio: ChartPie, relations: Grid3x3, calendar: CalendarDays, holdings: Wallet, settings: Settings, play: Play, ask: MessageCircle, keys: Keyboard, add: Plus, stock: LineChart,
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onPlay: () => void
  onShowShortcuts: () => void
}

/**
 * Ctrl+K: jump to a page, run an action or open a stock, by typing a few letters (Shneiderman: shortcuts for
 * frequent users; Hick's law: one box instead of a menu).
 * This is the ARIA "combobox with a listbox popup" pattern: the text box keeps focus the whole time, the arrow
 * keys move a highlight (aria-activedescendant), Enter runs it, Esc closes. Hovering never runs anything.
 */
export function CommandPalette({ open, onOpenChange, onPlay, onShowShortcuts }: Props) {
  const opener = useRef<HTMLElement | null>(null)
  return (
    <Radix.Root open={open} onOpenChange={onOpenChange}>
      <Radix.Portal>
        <Radix.Overlay className="dialog-overlay fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-[2px]" />
        <Radix.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement as HTMLElement | null
          }}
          onCloseAutoFocus={(e) => {
            // Give focus back to what opened the palette (or the page content when a shortcut did), unless a
            // command already moved it somewhere else (the new page's heading).
            e.preventDefault()
            const from = opener.current
            const back = from?.isConnected && from !== document.body ? from : document.getElementById('main')
            if (document.activeElement === document.body || document.activeElement === null) back?.focus({ preventScroll: true })
          }}
          className="dialog-content fixed left-1/2 top-[max(1rem,8vh)] z-50 w-[min(36rem,calc(100vw-1.5rem))] -translate-x-1/2 overflow-hidden rounded-2xl border border-border bg-surface shadow-card"
        >
          <Radix.Title className="sr-only">Search pages, actions and stocks</Radix.Title>
          {/* Mounted only while open: nothing is fetched, and the typed text is forgotten, when it closes. */}
          <PaletteBody onOpenChange={onOpenChange} onPlay={onPlay} onShowShortcuts={onShowShortcuts} />
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  )
}

function PaletteBody({ onOpenChange, onPlay, onShowShortcuts }: Omit<Props, 'open'>) {
  const navigate = useNavigate()
  const { openAsk } = useAsk()
  const gestures = useGesturesOptional()
  const cameraOn = gestures?.status === 'on' || gestures?.status === 'starting'
  const holdings = useHoldings()
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<SymbolResult[]>([])
  const [active, setActive] = useState(0)
  const listId = useId()
  const optionId = (i: number) => `${listId}-opt-${i}`
  const listRef = useRef<HTMLDivElement>(null)

  const go = (to: string, state?: unknown) => () => void navigate(to, { state })
  const base: PaletteItem[] = useMemo(
    () => [
      { id: 'home', group: 'Pages', label: 'Go to Home', keywords: 'today overview', keys: 'G H', run: go('/') },
      { id: 'portfolio', group: 'Pages', label: 'Go to Portfolio', keywords: 'treemap sectors stocks', keys: 'G P', run: go('/portfolio') },
      { id: 'market', group: 'Pages', label: 'Go to Market', keywords: 'breadth movers KSE terrain', run: go('/market') },
      { id: 'relations', group: 'Pages', label: 'Go to Relationships', keywords: 'correlation heatmap risk return scatter volatility move together', run: go('/portfolio?view=relationships') },
      { id: 'calendar', group: 'Pages', label: 'Go to Notices calendar', keywords: 'earnings board meeting dividend results announcements', run: go('/portfolio?view=notices') },
      { id: 'holdings', group: 'Pages', label: 'Go to Holdings', keywords: 'add shares lots import', keys: 'G O', run: go('/holdings') },
      { id: 'about', group: 'Pages', label: 'About this app', keywords: 'welcome landing what is features help intro', run: go('/welcome') },
      { id: 'settings', group: 'Pages', label: 'Go to Settings', keywords: 'theme voice speed shortcuts text size contrast motion sensitivity', keys: 'G S', run: go('/settings') },
      { id: 'play', group: 'Actions', label: 'Play the briefing', keywords: 'listen audio', keys: 'B', run: onPlay },
      { id: 'ask', group: 'Actions', label: 'Ask a question', keywords: 'voice speak type mic', keys: 'A', run: openAsk },
      { id: 'add', group: 'Actions', label: 'Add a holding', keywords: 'purchase shares new stock', run: go('/holdings', { add: true }) },
      { id: 'keys', group: 'Actions', label: 'Show keyboard shortcuts', keywords: 'help keys', keys: '?', run: onShowShortcuts },
      ...(gestures
        ? [{ id: 'gestures', group: 'Actions' as const, label: cameraOn ? 'Turn camera gestures off' : 'Turn camera gestures on', keywords: 'camera hand webcam gesture palm swipe', run: cameraOn ? gestures.stop : gestures.start }]
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onPlay, onShowShortcuts, openAsk, navigate, gestures, cameraOn],
  )

  // Stocks: the ones you hold when nothing is typed, otherwise a search of every PSX listing.
  const heldStocks = useMemo(() => {
    const seen = new Set<string>()
    return (holdings.data?.holdings ?? []).filter((l) => !seen.has(l.symbol) && seen.add(l.symbol)).slice(0, 6)
  }, [holdings.data])
  useEffect(() => {
    const q = query.trim()
    if (!q) {
      setFound([])
      return
    }
    const ctrl = new AbortController()
    const t = window.setTimeout(() => {
      searchSymbols(q, ctrl.signal)
        .then((r) => setFound(r.slice(0, 6)))
        .catch(() => undefined) // a failed search just shows no stocks; pages and actions still work
    }, 150)
    return () => {
      window.clearTimeout(t)
      ctrl.abort()
    }
  }, [query])

  const stockItems: PaletteItem[] = useMemo(() => {
    const rows = query.trim() ? found.map((s) => ({ symbol: s.symbol, name: s.name })) : heldStocks.map((l) => ({ symbol: l.symbol, name: l.name }))
    return rows.map((s) => ({ id: `stock-${s.symbol}`, group: 'Stocks' as const, label: `${s.symbol}  ${s.name}`, hint: 'Open stock page', run: go(`/stock/${s.symbol}`) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, found, heldStocks, navigate])

  const items = useMemo(() => arrange([...base, ...stockItems], query), [base, stockItems, query])
  useEffect(() => setActive(0), [query, items.length])
  useEffect(() => {
    listRef.current?.querySelector(`[id="${optionId(active)}"]`)?.scrollIntoView?.({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  const run = (item: PaletteItem | undefined) => {
    if (!item) return
    onOpenChange(false)
    item.run()
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      setActive((a) => moveActive(a, items.length, e.key as 'ArrowDown'))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(items[active])
    }
  }

  const iconFor = (item: PaletteItem): LucideIcon => (item.group === 'Stocks' ? ICONS.stock : (ICONS[item.id] ?? Search))
  let index = -1
  return (
    <>
          <div className="flex items-center gap-3 border-b border-border px-4">
            <Search aria-hidden="true" size={20} className="shrink-0 text-muted" />
            <input
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={items.length ? optionId(active) : undefined}
              aria-autocomplete="list"
              aria-label="Search pages, actions and stocks"
              placeholder="Search pages, actions and stocks"
              value={query}
              maxLength={60}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={onKeyDown}
              autoComplete="off"
              spellCheck={false}
              className="min-h-14 w-full bg-transparent text-base outline-none placeholder:text-muted"
              data-testid="palette-input"
            />
            <kbd aria-hidden="true" className="shrink-0 rounded-md border border-border px-1.5 text-xs text-muted">Esc</kbd>
          </div>
          <div ref={listRef} id={listId} role="listbox" aria-label="Results" className="max-h-[min(24rem,60dvh)] overflow-y-auto p-2">
            {GROUP_ORDER.map((group) => {
              const rows = items.filter((i) => i.group === group)
              if (rows.length === 0) return null
              const headId = `${listId}-${group}`
              return (
                <div key={group} role="group" aria-labelledby={headId} className="mb-1">
                  <p id={headId} className="px-3 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted">
                    {group === 'Stocks' && !query.trim() ? 'Your stocks' : group}
                  </p>
                  {rows.map((item) => {
                    index += 1
                    const i = index
                    const Icon = iconFor(item)
                    return (
                      <div
                        key={item.id}
                        id={optionId(i)}
                        role="option"
                        aria-selected={i === active}
                        onClick={() => run(item)}
                        onMouseMove={() => i !== active && setActive(i)}
                        className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 text-sm', i === active ? 'bg-surface-muted ring-1 ring-border' : 'hover:bg-surface-muted')}
                      >
                        <Icon aria-hidden="true" size={18} className="shrink-0 text-muted" />
                        <span className="min-w-0 flex-1 break-words font-medium sm:truncate">{item.label}</span>
                        {item.hint && <span className="hidden text-xs text-muted sm:inline">{item.hint}</span>}
                        {item.keys && (
                          <span aria-hidden="true" className="flex gap-1">
                            {item.keys.split(' ').map((k) => (
                              <kbd key={k} className="rounded-md border border-border px-1.5 text-xs text-muted">{k}</kbd>
                            ))}
                          </span>
                        )}
                        {i === active && <CornerDownLeft aria-hidden="true" size={16} className="shrink-0 text-muted" />}
                      </div>
                    )
                  })}
                </div>
              )
            })}
            {items.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted">Nothing matches. Try a company name, a symbol, or a page name.</p>}
          </div>
          <p role="status" className="sr-only">
            {items.length === 0 ? 'No results' : `${items.length} result${items.length === 1 ? '' : 's'}. Use the arrow keys, then Enter.`}
          </p>
          <p className="border-t border-border px-4 py-2 text-xs text-muted">Arrow keys to move, Enter to open, Esc to close.</p>
    </>
  )
}
