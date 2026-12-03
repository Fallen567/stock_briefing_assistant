import { Check, Search } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Delta } from '@/components/Delta'
import { Badge } from '@/components/ui/badge'
import { errorMessage, searchSymbols, type SymbolResult } from '@/lib/api'
import { formatRs } from '@/lib/format'
import { cn } from '@/lib/utils'

export type Pick = { symbol: string; name: string; price?: number | null }

interface Props {
  id: string
  value: Pick | null
  onChange: (value: Pick | null) => void
  onOpenChange: (open: boolean) => void
  onBlur?: () => void
  invalid: boolean
  describedBy?: string
}

const label = (p: Pick) => `${p.symbol} · ${p.name}`

/**
 * Recognition over recall: type part of a company's name or symbol and pick from real PSX listings.
 * Follows the ARIA combobox pattern: arrows move, Enter picks, Esc closes the list.
 */
export function SymbolCombobox({ id, value, onChange, onOpenChange, onBlur, invalid, describedBy }: Props) {
  const listId = useId()
  const [text, setText] = useState(value ? label(value) : '')
  const [open, setOpenState] = useState(false)
  const [found, setFound] = useState<{ query: string; results: SymbolResult[]; error: string | null }>({ query: '', results: [], error: null })
  const [active, setActive] = useState(0)
  const activeRef = useRef<HTMLLIElement>(null)

  const query = value ? '' : text.trim()
  const searching = query !== '' && found.query !== query
  const results = query ? found.results : []
  const expanded = open && query !== ''

  // Braces matter: an effect must return nothing, and newer browsers return a promise from scrollIntoView.
  useEffect(() => {
    onOpenChange(expanded)
  }, [expanded, onOpenChange])
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [active, expanded])

  useEffect(() => {
    if (!query) return
    const ctrl = new AbortController()
    const timer = window.setTimeout(() => {
      searchSymbols(query, ctrl.signal)
        .then((r) => {
          setFound({ query, results: r, error: null })
          setActive(0)
        })
        .catch((err: unknown) => {
          if (!ctrl.signal.aborted) setFound({ query, results: [], error: errorMessage(err) })
        })
    }, 150)
    return () => {
      ctrl.abort()
      window.clearTimeout(timer)
    }
  }, [query])

  const pick = (r: SymbolResult) => {
    onChange({ symbol: r.symbol, name: r.name, price: r.price })
    setText(label(r))
    setOpenState(false)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!expanded) return setOpenState(true)
      if (!results.length) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((i) => (i + step + results.length) % results.length)
    } else if (e.key === 'Enter' && expanded) {
      e.preventDefault() // picking a company must not submit the form
      if (results[active] && !searching) pick(results[active])
    } else if (e.key === 'Escape' && expanded) {
      e.preventDefault()
      setOpenState(false)
    }
  }

  const status = !expanded
    ? ''
    : found.error && !searching
      ? found.error
      : searching
        ? 'Searching…'
        : results.length
          ? `${results.length} matches. Use the arrow keys to choose.`
          : 'No company matches. Try part of the name, such as “lucky” or “bank”.'

  return (
    <div className="relative">
      <Search aria-hidden="true" size={18} className="pointer-events-none absolute left-3.5 top-[15px] text-muted" />
      <input
        id={id}
        className="field pl-10"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-activedescendant={expanded && results[active] ? `${listId}-${results[active].symbol}` : undefined}
        aria-invalid={invalid}
        aria-describedby={describedBy}
        autoComplete="off"
        spellCheck={false}
        placeholder="Type a company name or symbol"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          if (value) onChange(null)
          setOpenState(true)
        }}
        onFocus={(e) => e.target.select()}
        onBlur={() => {
          setOpenState(false)
          onBlur?.()
        }}
        onKeyDown={onKeyDown}
      />
      {value && <Check aria-hidden="true" size={18} className="pointer-events-none absolute right-3.5 top-[15px] text-gain" />}

      <p role="status" className={cn(expanded && (searching || !results.length) ? 'mt-2 text-sm text-muted' : 'sr-only')}>
        {status}
      </p>

      {/* In the page flow (not floating) so it can never be cut off inside the dialog on a phone. */}
      <ul id={listId} role="listbox" aria-label="Matching companies" hidden={!expanded || !results.length} className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-border bg-surface p-1">
        {results.map((r, i) => (
          <li
            key={r.symbol}
            id={`${listId}-${r.symbol}`}
            ref={i === active ? activeRef : undefined}
            role="option"
            aria-selected={i === active}
            // mousedown would blur the input and close the list before the click lands
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => setActive(i)}
            onClick={() => pick(r)}
            className={cn('flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2', i === active && 'bg-surface-muted ring-1 ring-accent')}
          >
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-sm font-bold">
                {r.symbol}
                {r.shariah_compliant && <Badge className="px-2 py-0 font-medium">KMI-30 index member</Badge>}
              </p>
              <p className="break-words text-xs text-muted sm:truncate">{r.name}</p>
            </div>
            {r.price !== null && (
              <div className="shrink-0 text-right text-sm">
                <p className="num font-semibold">{formatRs(r.price, { compact: false })}</p>
                {r.change_pct !== null && <Delta value={r.change_pct} className="text-xs" />}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
