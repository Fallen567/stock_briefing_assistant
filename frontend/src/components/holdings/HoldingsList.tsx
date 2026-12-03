import { AnimatePresence, motion } from 'motion/react'
import { ChevronRight, Pencil, Trash2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Delta } from '@/components/Delta'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import type { Lot } from '@/lib/api'
import { formatDate, formatRs, formatShares } from '@/lib/format'
import { DURATION } from '@/lib/motion'

interface Props {
  lots: Lot[]
  onEdit: (lot: Lot) => void
  onDelete: (lot: Lot) => void
}

const money = (n: number) => formatRs(n, { compact: false })
const fade = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: DURATION.base } }

function Company({ lot }: { lot: Lot }) {
  return (
    <Link to={`/stock/${lot.symbol}`} className="group flex min-h-11 min-w-0 items-center gap-1 rounded-lg">
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-2 font-bold group-hover:underline">
          {lot.symbol}
          {lot.is_sample && <Badge className="px-2 py-0">Sample</Badge>}
        </span>
        <span className="block break-words text-xs text-muted sm:truncate">{lot.name}</span>
      </span>
      <ChevronRight aria-hidden="true" size={18} className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5" />
    </Link>
  )
}

function Price({ lot }: { lot: Lot }) {
  if (lot.price === null) return <span className="text-muted">Fetching price…</span>
  return (
    <>
      <span className="block font-semibold">{money(lot.price)}</span>
      {lot.change_pct !== null && <Delta value={lot.change_pct} className="text-xs" />}
    </>
  )
}

function Value({ lot }: { lot: Lot }) {
  if (lot.value === null) return <span className="text-muted">&mdash;</span>
  return (
    <>
      <span className="block font-semibold">{money(lot.value)}</span>
      {lot.day_change !== null && <Delta kind="rs" value={lot.day_change} className="text-xs" />}
    </>
  )
}

function Profit({ lot }: { lot: Lot }) {
  if (lot.pl === null) return <span className="text-muted">&mdash;</span>
  return (
    <>
      <Delta kind="rs" value={lot.pl} />
      {lot.pl_pct !== null && (
        <span className="block">
          <Delta value={lot.pl_pct} className="text-xs" />
        </span>
      )}
    </>
  )
}

function Actions({ lot, onEdit, onDelete }: { lot: Lot } & Omit<Props, 'lots'>) {
  const which = `${lot.symbol}, ${formatShares(lot.shares)} shares bought ${formatDate(lot.buy_date)}`
  return (
    <div className="flex justify-end gap-2">
      <Button onClick={() => onEdit(lot)} aria-label={`Edit ${which}`} className="px-3">
        <Pencil aria-hidden="true" size={16} /> Edit
      </Button>
      <Button onClick={() => onDelete(lot)} aria-label={`Delete ${which}`} className="px-3">
        <Trash2 aria-hidden="true" size={16} /> Delete
      </Button>
    </div>
  )
}

/** A table on wide screens, one card per purchase on narrower ones. Same facts, same order. */
export function HoldingsList({ lots, onEdit, onDelete }: Props) {
  return (
    <>
      <Card aria-label="Your holdings" className="hidden overflow-hidden p-0 sm:p-0 xl:block">
        <table className="num w-full text-sm">
          <caption className="sr-only">Your holdings, one row per purchase</caption>
          <thead>
            <tr className="border-b border-border bg-surface-muted text-xs uppercase tracking-wide text-muted">
              <th scope="col" className="py-3 pl-5 text-left font-semibold">Company</th>
              <th scope="col" className="whitespace-nowrap px-3 text-right font-semibold">You bought</th>
              <th scope="col" className="whitespace-nowrap px-3 text-right font-semibold">Price now</th>
              <th scope="col" className="whitespace-nowrap px-3 text-right font-semibold">Value</th>
              <th scope="col" className="whitespace-nowrap px-3 text-right font-semibold">Profit / loss</th>
              <th scope="col" className="pr-5 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            <AnimatePresence initial={false}>
              {lots.map((lot) => (
                <motion.tr key={lot.id} {...fade} className="border-b border-border transition-colors last:border-0 hover:bg-surface-muted/60">
                  <th scope="row" className="w-full max-w-0 py-2.5 pl-5 text-left font-normal">
                    <Company lot={lot} />
                  </th>
                  <td className="whitespace-nowrap px-3 text-right">
                    <span className="block font-semibold">{formatShares(lot.shares)} at {money(lot.buy_price)}</span>
                    <span className="text-xs text-muted">{formatDate(lot.buy_date)}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 text-right"><Price lot={lot} /></td>
                  <td className="whitespace-nowrap px-3 text-right"><Value lot={lot} /></td>
                  <td className="whitespace-nowrap px-3 text-right"><Profit lot={lot} /></td>
                  <td className="whitespace-nowrap pr-5"><Actions lot={lot} onEdit={onEdit} onDelete={onDelete} /></td>
                </motion.tr>
              ))}
            </AnimatePresence>
          </tbody>
        </table>
      </Card>

      <ul aria-label="Your holdings" className="grid gap-3 lg:grid-cols-2 xl:hidden">
        <AnimatePresence initial={false}>
          {lots.map((lot) => (
            <motion.li key={lot.id} {...fade} className="flex flex-col rounded-card border border-border bg-surface p-4 shadow-card">
              <Company lot={lot} />
              <p className="num mt-1 text-xs text-muted">
                {formatShares(lot.shares)} shares at {money(lot.buy_price)} on {formatDate(lot.buy_date)}
              </p>
              <dl className="num my-3 grid grid-cols-2 gap-x-3 gap-y-3 text-sm">
                <div><dt className="text-xs text-muted">Price now</dt><dd><Price lot={lot} /></dd></div>
                <div className="text-right"><dt className="text-xs text-muted">Value</dt><dd><Value lot={lot} /></dd></div>
                <div className="col-span-2 flex items-center justify-between gap-3 rounded-lg bg-surface-muted px-3 py-2">
                  <dt className="text-xs text-muted">Profit / loss</dt>
                  <dd className="flex flex-wrap items-center justify-end gap-x-3"><Profit lot={lot} /></dd>
                </div>
              </dl>
              <div className="mt-auto"><Actions lot={lot} onEdit={onEdit} onDelete={onDelete} /></div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </>
  )
}
