import { exportCsv, onDevice } from '@/lib/devicePortfolio'
import { ListPlus } from 'lucide-react'
import { DownloadSimpleIcon as Download } from '@phosphor-icons/react/dist/ssr/DownloadSimple'
import { FileArrowUpIcon as FileUp } from '@phosphor-icons/react/dist/ssr/FileArrowUp'
import { PlusCircleIcon as Plus } from '@phosphor-icons/react/dist/ssr/PlusCircle'
import { FolioBridge } from '@/components/FolioBridge'
import './folio.css'
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { EmptyState } from '@/components/EmptyState'
import { HoldingsList } from '@/components/holdings/HoldingsList'
import { ImportDialog } from '@/components/holdings/ImportDialog'
import { LotDialog } from '@/components/holdings/LotDialog'
import { SampleBanner } from '@/components/holdings/SampleBanner'
import { SampleButton } from '@/components/holdings/SampleButton'
import { ProfitTile, TodayTile, ValueTile } from '@/components/holdings/SummaryTiles'
import { PageHeader } from '@/components/PageHeader'
import { Stagger, StaggerItem } from '@/components/Stagger'
import { useToast } from '@/components/Toast'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useHoldings } from '@/hooks/useHoldings'
import { Dialog } from '@/components/ui/dialog'
import { saveStore } from '@/lib/lastVisit'
import { deleteLot, erasePortfolio, errorMessage, restoreLot, type Lot } from '@/lib/api'
import { formatShares } from '@/lib/format'

const TILE = 'rounded-card border border-border bg-surface shadow-card'

type Open = { kind: 'add' } | { kind: 'edit'; lot: Lot } | { kind: 'import' } | null

/** Same shapes as the real content, so nothing jumps when it arrives. */
function Loading() {
  return (
    <div role="status" className="grid gap-4">
      <span className="sr-only">Loading your holdings</span>
      <div className="grid gap-4 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-[108px] rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-card" />
    </div>
  )
}

function VisitorNotice({ lots }: { lots: Lot[] }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const erase = async () => {
    setBusy(true)
    try {
      await erasePortfolio()
      saveStore({})
      window.location.replace('/holdings')
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }
  return (
    <Card className="mb-4 flex flex-wrap items-center justify-between gap-3" aria-labelledby="visitor-title">
      <div className="max-w-prose">
        <h2 id="visitor-title" className="font-semibold">Saved in this browser</h2>
        <p className="mt-1 text-sm text-muted">
          The server checks your entries and calculates your briefing. Your holdings stay saved in this browser.
          Export a CSV before clearing site data or switching devices. Sample entries are excluded.
        </p>
      </div>
      {lots.length > 0 && <div className="flex flex-wrap gap-2">
        {lots.some(l => !l.is_sample) && <Button onClick={() => exportCsv(lots)}><Download aria-hidden size={18} />Export CSV</Button>}
        <Button variant="ghost" onClick={() => { setError(''); setOpen(true) }}>Delete my portfolio</Button>
      </div>}
      <Dialog open={open} onOpenChange={v => { if (!busy) setOpen(v) }} title="Delete this portfolio?"
        description="This permanently removes all holdings, including deleted lots, and clears the portfolio history in this browser. Your settings stay. This cannot be undone.">
        {error && <p role="alert" className="mb-3">{error}</p>}
        <div className="flex flex-wrap justify-end gap-3">
          <Button disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
          <Button disabled={busy} onClick={erase}>{busy ? 'Deleting...' : 'Delete permanently'}</Button>
        </div>
      </Dialog>
    </Card>
  )
}

export default function Holdings() {
  const { data, error, refresh, hide } = useHoldings()
  const notify = useToast()
  const location = useLocation()
  const navigate = useNavigate()
  const [chosen, setOpen] = useState<Open>(() => location.state?.upload ? {kind:'import'} : null)

  // Other screens (and the "/" shortcut) can ask for the add dialog when they send the user here.
  const wantsAdd = (location.state as { add?: boolean } | null)?.add === true
  const open: Open = chosen ?? (wantsAdd ? { kind: 'add' } : null)

  const remove = (lot: Lot) => {
    hide(lot.id)
    deleteLot(lot.id)
      .then(() =>
        notify(`Deleted ${formatShares(lot.shares)} ${lot.symbol} shares.`, {
          action: {
            label: 'Undo',
            onClick: () => {
              restoreLot(lot.id)
                .then(() => notify(`${lot.symbol} is back.`))
                .catch((err: unknown) => notify(errorMessage(err)))
            },
          },
          focusAction: true,
        }),
      )
      .catch((err: unknown) => {
        notify(errorMessage(err))
        refresh()
      })
  }

  const hasAny = (data?.holdings.length ?? 0) > 0
  const close = () => {
    setOpen(null)
    // Forget the request, so the dialog doesn't come back.
    if (wantsAdd || location.state?.upload) void navigate(location.pathname, { replace: true, state: null })
  }

  return (
    <div className="folio positions">
      <PageHeader
        title="Holdings"
        actions={
          hasAny && (
            <>
              <Button size="lg" onClick={() => setOpen({ kind: 'import' })}>
                <FileUp weight="duotone" aria-hidden="true" size={20} /> Import CSV
              </Button>
              <Button className="folio-manage" size="lg" onClick={() => setOpen({ kind: 'add' })}>
                <Plus weight="duotone" aria-hidden="true" size={20} /> Add holding
              </Button>
            </>
          )
        }
      >
        Enter share counts, dates and purchase prices or import a broker statement. Market values use saved PSX quotes.
      </PageHeader>
      {data && onDevice && <VisitorNotice lots={data.holdings} />}

      {error && (
        <Card role="alert" className="mb-4 border-error">
          <h2 className="font-semibold">{data ? 'Showing the last holdings we loaded' : 'Your holdings didn’t load'}</h2>
          <p className="mt-1 text-sm text-muted">{error}</p>
          <Button className="mt-3" onClick={refresh}>
            Try again
          </Button>
        </Card>
      )}

      {!data ? (
        !error && <Loading />
      ) : !hasAny ? (
        <Stagger>
          <StaggerItem>
            <Card>
              <EmptyState
                icon={ListPlus}
                art="emptyBox"
                title="No holdings yet"
                action={
                  <div className="mt-1 flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:flex-wrap">
                    <Button className="folio-manage" size="lg" onClick={() => setOpen({ kind: 'add' })}>
                      <Plus weight="duotone" aria-hidden="true" size={20} /> Add holding
                    </Button>
                    <Button size="lg" onClick={() => setOpen({ kind: 'import' })}>
                      <FileUp weight="duotone" aria-hidden="true" size={20} /> Import CSV
                    </Button>
                    <SampleButton variant="ghost" />
                  </div>
                }
              >
                Add a stock by picking its company name, or import a list copied from your broker statement. Just looking? The sample
                portfolio uses real companies and prices.
              </EmptyState>
            </Card>
          </StaggerItem>
        </Stagger>
      ) : (
        <Stagger className="grid gap-4">
          <StaggerItem>
            <SampleBanner lots={data.holdings} />
          </StaggerItem>
          <StaggerItem className="@container">
            <dl className="grid gap-4 @2xl:grid-cols-3">
              <ValueTile totals={data.totals} className={TILE} />
              <TodayTile totals={data.totals} sessionDate={data.session_date} className={TILE} />
              <ProfitTile totals={data.totals} className={TILE} />
            </dl>
            {data.totals.missing_quotes > 0 && (
              <p role="status" className="mt-2 text-sm text-muted">
                Waiting for a price on {data.totals.missing_quotes} holding(s). The totals leave them out until it arrives.
              </p>
            )}
          </StaggerItem>
          <StaggerItem>
            <HoldingsList lots={data.holdings} onEdit={(lot) => setOpen({ kind: 'edit', lot })} onDelete={remove} />
          </StaggerItem>
        </Stagger>
      )}

      {hasAny && <FolioBridge holdings/>}
      <LotDialog
        open={open?.kind === 'add' || open?.kind === 'edit'}
        onOpenChange={(v) => !v && close()}
        lot={open?.kind === 'edit' ? open.lot : null}
        isFirst={data !== null && !hasAny}
      />
      <ImportDialog open={open?.kind === 'import'} onOpenChange={(v) => !v && close()} />
    </div>
  )
}
