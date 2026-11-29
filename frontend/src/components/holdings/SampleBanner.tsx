import { FlaskConical } from 'lucide-react'
import { useState } from 'react'
import { useToast } from '@/components/Toast'
import { Button } from '@/components/ui/button'
import { errorMessage, removeSample, restoreLot, type Lot } from '@/lib/api'

/** Says plainly that these holdings are a sample, and how the buy prices were obtained. */
export function SampleBanner({ lots }: { lots: Lot[] }) {
  const notify = useToast()
  const [busy, setBusy] = useState(false)
  const sample = lots.filter((l) => l.is_sample)
  if (!sample.length) return null
  const mixed = sample.length < lots.length
  const estimated = sample.some((l) => l.price_basis === 'year_change')

  const remove = () => {
    const ids = sample.map((l) => l.id)
    setBusy(true)
    removeSample()
      .then(() =>
        notify('Sample holdings removed.', {
          action: {
            label: 'Undo',
            onClick: () => {
              Promise.all(ids.map(restoreLot)).catch((err: unknown) => notify(errorMessage(err)))
            },
          },
          focusAction: true,
        }),
      )
      .catch((err: unknown) => notify(errorMessage(err)))
      .finally(() => setBusy(false))
  }

  return (
    <aside aria-label="Sample portfolio" className="flex flex-col gap-3 rounded-card border border-accent/50 bg-accent/10 p-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex gap-3">
        <FlaskConical aria-hidden="true" size={22} className="mt-0.5 shrink-0 text-accent" />
        <div className="text-sm">
          <p className="font-semibold">{mixed ? 'Some of these are sample holdings' : 'Sample portfolio'}</p>
          <p className="mt-0.5 text-muted">
            Real PSX companies and prices; the share counts are made up.
            {estimated &&
              ' Buy prices are estimates worked back from PSX’s published 1-year price change, not adjusted for dividends or stock splits.'}
          </p>
        </div>
      </div>
      <Button size="lg" disabled={busy} onClick={remove} className="shrink-0">
        {mixed ? 'Remove sample holdings' : 'Replace with my own'}
      </Button>
    </aside>
  )
}
