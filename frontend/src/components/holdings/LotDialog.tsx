import { CircleAlert } from 'lucide-react'
import { useCallback, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { SymbolCombobox, type Pick } from '@/components/holdings/SymbolCombobox'
import { useToast } from '@/components/Toast'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { addLot, ApiError, errorMessage, updateLot, type Lot } from '@/lib/api'
import { formatRs, formatShares, todayPkt } from '@/lib/format'
import { validateLot, type LotErrors, type LotField } from '@/lib/lotForm'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The lot being edited, or null to add a new one. */
  lot: Lot | null
  /** True when this will be the user's very first holding (Peak-End: celebrate it a little). */
  isFirst: boolean
}

export function LotDialog({ open, onOpenChange, lot, isFirst }: Props) {
  const listOpen = useRef(false)
  const setListOpen = useCallback((v: boolean) => {
    listOpen.current = v
  }, [])
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={lot ? `Edit ${lot.symbol}` : 'Add a holding'}
      description={lot ? 'Correct the details of this purchase.' : 'One purchase at a time. Bought the same stock twice? Add it twice.'}
      // Esc closes the suggestion list first, and the dialog only on a second press.
      onEscapeKeyDown={(e) => listOpen.current && e.preventDefault()}
    >
      <LotForm lot={lot} isFirst={isFirst} done={() => onOpenChange(false)} setListOpen={setListOpen} />
    </Dialog>
  )
}

function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-note`} className="mt-1.5 flex items-start gap-1.5 text-sm font-medium text-error">
          <CircleAlert aria-hidden="true" size={16} className="mt-0.5 shrink-0" />
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-note`} className="num mt-1.5 text-xs text-muted">
            {hint}
          </p>
        )
      )}
    </div>
  )
}

const IDS: Record<LotField, string> = { symbol: 'lot-symbol', shares: 'lot-shares', buy_price: 'lot-price', buy_date: 'lot-date' }

function LotForm({ lot, isFirst, done, setListOpen }: { lot: Lot | null; isFirst: boolean; done: () => void; setListOpen: (open: boolean) => void }) {
  const notify = useToast()
  const today = todayPkt()
  const [company, setCompany] = useState<Pick | null>(lot ? { symbol: lot.symbol, name: lot.name, price: lot.price } : null)
  const [shares, setShares] = useState(lot ? String(lot.shares) : '')
  const [price, setPrice] = useState(lot ? String(lot.buy_price) : '')
  const [date, setDate] = useState(lot?.buy_date ?? '')
  const [touched, setTouched] = useState<Partial<Record<LotField, boolean>>>({})
  const [serverErrors, setServerErrors] = useState<LotErrors>({})
  const [failure, setFailure] = useState('')
  const [saving, setSaving] = useState(false)

  const checked = validateLot({ symbol: company?.symbol ?? '', shares, price, date }, today)
  const errorFor = (f: LotField) => (touched[f] ? checked.errors[f] : undefined) ?? serverErrors[f]
  const touch = (f: LotField) => () => setTouched((t) => ({ ...t, [f]: true }))
  const edited = (f: LotField) => {
    setServerErrors((e) => ({ ...e, [f]: undefined }))
    setFailure('')
  }
  const describe = (f: LotField, hasHint = false) => (errorFor(f) || hasHint ? `${IDS[f]}-note` : undefined)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!checked.lot) {
      setTouched({ symbol: true, shares: true, buy_price: true, buy_date: true })
      const first = (Object.keys(IDS) as LotField[]).find((f) => checked.errors[f])
      if (first) document.getElementById(IDS[first])?.focus()
      return
    }
    setSaving(true)
    setFailure('')
    try {
      if (lot) await updateLot(lot.id, checked.lot)
      else await addLot(checked.lot)
      const what = `${formatShares(checked.lot.shares)} ${checked.lot.symbol} shares`
      notify(lot ? `Saved ${what}.` : isFirst ? `Your first holding is in: ${what}. You’re set up.` : `Added ${what}.`)
      done()
    } catch (err) {
      if (err instanceof ApiError) setServerErrors(err.fields)
      setFailure(errorMessage(err))
      setSaving(false)
    }
  }

  const priceHint = company?.price != null ? `Latest price: ${formatRs(company.price, { compact: false })}. Enter what you paid.` : 'What you paid for one share.'

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <Field id={IDS.symbol} label="Company" error={errorFor('symbol')}>
        <SymbolCombobox
          id={IDS.symbol}
          value={company}
          onChange={(c) => {
            setCompany(c)
            edited('symbol')
          }}
          onOpenChange={setListOpen}
          onBlur={() => {
            if (company) touch('symbol')()
          }}
          invalid={!!errorFor('symbol')}
          describedBy={describe('symbol')}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id={IDS.shares} label="Number of shares" error={errorFor('shares')}>
          <input
            id={IDS.shares}
            className="field num"
            inputMode="numeric"
            autoComplete="off"
            placeholder="100"
            value={shares}
            onChange={(e) => {
              setShares(e.target.value)
              edited('shares')
            }}
            onBlur={() => shares && touch('shares')()}
            aria-invalid={!!errorFor('shares')}
            aria-describedby={describe('shares')}
          />
        </Field>
        <Field id={IDS.buy_date} label="Buy date" error={errorFor('buy_date')}>
          <input
            id={IDS.buy_date}
            className="field num"
            type="date"
            min="1990-01-01"
            max={today}
            value={date}
            onChange={(e) => {
              setDate(e.target.value)
              edited('buy_date')
            }}
            onBlur={() => date && touch('buy_date')()}
            aria-invalid={!!errorFor('buy_date')}
            aria-describedby={describe('buy_date')}
          />
        </Field>
      </div>
      <Field id={IDS.buy_price} label="Buy price per share (Rs)" error={errorFor('buy_price')} hint={priceHint}>
        <input
          id={IDS.buy_price}
          className="field num"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.00"
          value={price}
          onChange={(e) => {
            setPrice(e.target.value)
            edited('buy_price')
          }}
          onBlur={() => price && touch('buy_price')()}
          aria-invalid={!!errorFor('buy_price')}
          aria-describedby={describe('buy_price', true)}
        />
      </Field>
      {failure && (
        <p role="alert" className="rounded-xl bg-warning-bg px-4 py-3 text-sm font-medium">
          {failure}
        </p>
      )}
      <div className="mt-1 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button type="button" size="lg" onClick={done}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="lg" disabled={saving}>
          {saving ? 'Saving…' : lot ? 'Save changes' : 'Add holding'}
        </Button>
      </div>
    </form>
  )
}
