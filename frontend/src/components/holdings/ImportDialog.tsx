import { CircleAlert, CircleCheck, Download, FileUp } from 'lucide-react'
import { useState } from 'react'
import { useToast } from '@/components/Toast'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { errorMessage, importCsv, TEMPLATE_URL, type ImportResult } from '@/lib/api'
import { formatDate, formatRs, formatShares } from '@/lib/format'

const MAX_BYTES = 200_000

export function ImportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Import from CSV"
      description="Copy your holdings from a broker or CDC statement into a spreadsheet, save it as CSV, and check it here before anything is added."
      className="sm:w-[min(40rem,calc(100vw-2rem))]"
    >
      <ImportBody done={() => onOpenChange(false)} />
    </Dialog>
  )
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

function ImportBody({ done }: { done: () => void }) {
  const notify = useToast()
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<ImportResult | null>(null)
  const [failure, setFailure] = useState('')
  const [busy, setBusy] = useState(false)

  const run = async (csv: string, dryRun: boolean) => {
    setBusy(true)
    setFailure('')
    try {
      const result = await importCsv(csv, dryRun)
      if (dryRun) setPreview(result)
      else {
        notify(`Imported ${plural(result.imported, 'holding')}.`)
        done()
      }
    } catch (err) {
      setPreview(null)
      setFailure(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const readFile = async (file: File | undefined) => {
    if (!file) return
    if (file.size > MAX_BYTES) {
      setPreview(null)
      setFailure('That file is larger than 200 KB. A holdings list should be much smaller.')
      return
    }
    const content = await file.text()
    setText(content)
    await run(content, true)
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        {/* A real file input kept invisible but focusable; the label is the big visible button. */}
        <label className="flex min-h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-surface-muted px-4 font-semibold hover:border-accent has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
          <FileUp aria-hidden="true" size={20} />
          Choose a CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(e) => {
              void readFile(e.target.files?.[0])
              e.target.value = '' // so choosing the same (fixed) file again re-checks it
            }}
          />
        </label>
        <Button asChild size="lg">
          <a href={TEMPLATE_URL} download>
            <Download aria-hidden="true" size={20} />
            Download template
          </a>
        </Button>
      </div>

      <div>
        <label htmlFor="csv-text" className="mb-1.5 block text-sm font-semibold">
          Or paste the rows
        </label>
        <textarea
          id="csv-text"
          className="field num min-h-28 py-3 font-mono text-sm"
          spellCheck={false}
          placeholder={'symbol,shares,buy_price,buy_date\nOGDC,100,250.00,2025-01-15'}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setPreview(null)
            setFailure('')
          }}
        />
      </div>

      {failure && (
        <p role="alert" className="rounded-xl bg-warning-bg px-4 py-3 text-sm font-medium">
          {failure}
        </p>
      )}

      {preview && (
        <section aria-label="Import preview">
          <p role="status" className="mb-2 text-sm font-semibold">
            {plural(preview.valid, 'row')} ready to import
            {preview.invalid > 0 && `, ${plural(preview.invalid, 'row')} with problems (these will be skipped)`}.
          </p>
          <ul className="max-h-60 divide-y divide-border overflow-y-auto rounded-xl border border-border">
            {preview.rows.map((r) => {
              const ok = r.errors.length === 0
              const Icon = ok ? CircleCheck : CircleAlert
              return (
                <li key={r.line} className="flex items-start gap-3 px-3 py-2.5 text-sm">
                  <Icon aria-hidden="true" size={18} className={ok ? 'mt-0.5 shrink-0 text-gain' : 'mt-0.5 shrink-0 text-error'} />
                  <div className="min-w-0">
                    <p className="num">
                      <span className="text-muted">Line {r.line}: </span>
                      <strong>{r.symbol || '(no symbol)'}</strong>
                      {r.shares !== null && ` · ${formatShares(r.shares)} shares`}
                      {r.buy_price !== null && ` at ${formatRs(r.buy_price, { compact: false })}`}
                      {r.buy_date && ` · ${formatDate(r.buy_date)}`}
                    </p>
                    <p className={ok ? 'sr-only' : 'font-medium text-error'}>{ok ? 'Ready' : `Skipped: ${r.errors.join(' ')}`}</p>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button size="lg" onClick={done}>
          Cancel
        </Button>
        {preview ? (
          <Button variant="primary" size="lg" disabled={busy || preview.valid === 0} onClick={() => void run(text, false)}>
            {busy ? 'Importing…' : `Import ${plural(preview.valid, 'holding')}`}
          </Button>
        ) : (
          <Button variant="primary" size="lg" disabled={busy || !text.trim()} onClick={() => void run(text, true)}>
            {busy ? 'Checking…' : 'Check rows'}
          </Button>
        )}
      </div>
    </div>
  )
}
