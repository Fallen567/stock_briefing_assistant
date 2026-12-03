import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { endTask, SEQ_LABELS, type Outcome } from '@/lib/study'

/**
 * After each task: the Single Ease Question ("Overall, how easy or difficult was this task?", 1 to 7) and the number of
 * mistakes (wrong turns, taps that did nothing). The observer can fill the count in. "I gave up" may skip the rating.
 */
export function RatingDialog({ outcome, onClose, onSaved }: { outcome: Outcome | null; onClose: () => void; onSaved: () => void }) {
  return (
    <Dialog
      open={outcome !== null}
      onOpenChange={(o) => !o && onClose()}
      title={outcome === 'gave_up' ? 'You gave up on this task' : 'Task finished'}
      description="Two quick questions, then the next task."
    >
      {/* Mounted only while the dialog is open, so every task starts with an empty form. */}
      {outcome && <RatingForm outcome={outcome} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  )
}

function RatingForm({ outcome, onClose, onSaved }: { outcome: Outcome; onClose: () => void; onSaved: () => void }) {
  // The form is mounted when the participant says they finished: this is when the task's timer stops.
  const [endedAt] = useState(() => Date.now())
  const [seq, setSeq] = useState<number | null>(null)
  const [errors, setErrors] = useState('0')
  const [problem, setProblem] = useState('')

  const save = () => {
    if (outcome === 'done' && seq === null) {
      setProblem('Please choose how easy or difficult the task was, from 1 to 7.')
      return
    }
    const n = Number(errors)
    if (!Number.isInteger(n) || n < 0 || n > 99) {
      setProblem('Mistakes must be a whole number from 0 to 99.')
      return
    }
    if (endTask(outcome, { seq, errors: n }, endedAt)) onSaved()
  }

  return (
    <>
      <fieldset>
        <legend className="text-sm font-semibold">
          Overall, how easy or difficult was this task?{outcome === 'gave_up' && <span className="font-normal text-muted"> (optional)</span>}
        </legend>
        <div className="mt-2 grid grid-cols-7 gap-1">
          {SEQ_LABELS.map((label, i) => {
            const v = i + 1
            return (
              <label
                key={v}
                className={cn(
                  'flex min-h-14 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border border-border text-center text-xs has-[:checked]:border-accent has-[:checked]:bg-surface-muted has-[:checked]:ring-2 has-[:checked]:ring-accent has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
                )}
              >
                <input
                  type="radio"
                  name="seq"
                  value={v}
                  checked={seq === v}
                  onChange={() => {
                    setSeq(v)
                    setProblem('')
                  }}
                  className="size-4 accent-[var(--accent)]"
                />
                <span className="num text-sm font-semibold">{v}</span>
                <span className="sr-only">{label}</span>
              </label>
            )
          })}
        </div>
        <p className="mt-1 flex justify-between text-xs text-muted" aria-hidden="true">
          <span>1 = very difficult</span>
          <span>7 = very easy</span>
        </p>
      </fieldset>
      <div className="mt-4">
        <label htmlFor="study-errors" className="text-sm font-semibold">
          Mistakes during this task
        </label>
        <p id="study-errors-hint" className="text-xs text-muted">Wrong turns or taps that did nothing. The observer can enter this.</p>
        <input
          id="study-errors"
          className="field num mt-1 w-28"
          type="number"
          min={0}
          max={99}
          inputMode="numeric"
          value={errors}
          onChange={(e) => setErrors(e.target.value)}
          aria-describedby="study-errors-hint"
        />
      </div>
      {problem && (
        <p role="alert" className="mt-4 rounded-xl border border-error bg-warning-bg px-4 py-3 text-sm font-medium" data-testid="rating-problem">
          {problem}
        </p>
      )}
      <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button size="lg" onClick={onClose}>Back to the task</Button>
        <Button size="lg" variant="primary" onClick={save} data-testid="rating-save">Save and continue</Button>
      </div>
    </>
  )
}
