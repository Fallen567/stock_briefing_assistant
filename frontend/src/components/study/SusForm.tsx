import { useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { listNumbers, SUS_ITEMS, SUS_SCALE, susMissing, susScore } from '@/lib/sus'
import { cn } from '@/lib/utils'

/** The plain explanation shown with every score (it is a score, not a percentage). */
export const SUS_EXPLANATION =
  'The SUS score runs from 0 to 100, but it is not a percentage: a score of 70 does not mean "70% usable". It is only meaningful next to other scores. Many studies report an average of about 68, so a result above that is better than typical and one below it is worse. One person\u2019s score says little: look at the average of several people.'

/**
 * The ten SUS statements as radio groups (a fieldset and legend per statement, so a screen reader says the statement
 * with every option; arrow keys move within a group). No answer is pre-selected. Submitting with gaps names the
 * missing statements and moves focus to the first one.
 */
export function SusForm({ onSubmit, saved }: { onSubmit: (answers: number[]) => void; saved?: { score: number } | null }) {
  const [answers, setAnswers] = useState<(number | null)[]>(() => SUS_ITEMS.map(() => null))
  const [missing, setMissing] = useState<number[]>([])
  const form = useRef<HTMLFormElement>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const gaps = susMissing(answers)
    setMissing(gaps)
    if (gaps.length > 0) {
      form.current?.querySelector<HTMLInputElement>(`input[name="sus-${gaps[0]}"]`)?.focus()
      return
    }
    onSubmit(answers as number[])
  }

  if (saved) {
    return (
      <div role="status" data-testid="sus-result" className="rounded-xl border border-border bg-surface-muted p-4">
        <p className="text-sm text-muted">Questionnaire saved. SUS score</p>
        <p className="num text-3xl font-bold" data-testid="sus-score">{saved.score}</p>
        <p className="mt-2 max-w-prose text-sm text-muted">{SUS_EXPLANATION}</p>
      </div>
    )
  }

  const preview = susScore(answers)
  return (
    <form ref={form} onSubmit={submit} noValidate aria-describedby={missing.length ? 'sus-problem' : undefined} data-testid="sus-form">
      <p className="mb-4 max-w-prose text-sm text-muted">
        Choose how much you agree with each statement, from 1 (strongly disagree) to 5 (strongly agree). Answer every statement, based on what you just used.
      </p>
      <div className="grid gap-4">
        {SUS_ITEMS.map((text, i) => {
          const n = i + 1
          const gap = missing.includes(n)
          return (
            <fieldset key={n} className={cn('rounded-xl border p-3', gap ? 'border-2 border-error' : 'border-border')} data-testid={`sus-item-${n}`}>
              <legend className="px-1 text-sm font-semibold">
                {n}. {text}
              </legend>
              <div className="mt-1 grid grid-cols-5 gap-1.5 sm:gap-2">
                {SUS_SCALE.map((label, k) => {
                  const v = k + 1
                  return (
                    <label
                      key={v}
                      className={cn(
                        'flex min-h-14 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border border-border px-0.5 py-1 text-center text-xs has-[:checked]:border-accent has-[:checked]:bg-surface-muted has-[:checked]:ring-2 has-[:checked]:ring-accent has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent',
                      )}
                    >
                      <input
                        type="radio"
                        name={`sus-${n}`}
                        value={v}
                        checked={answers[i] === v}
                        onChange={() => {
                          setAnswers((a) => a.map((x, j) => (j === i ? v : x)))
                          setMissing((m) => m.filter((x) => x !== n))
                        }}
                        className="size-5 accent-[var(--accent)]"
                        aria-describedby={gap ? 'sus-problem' : undefined}
                      />
                      <span className="num text-sm font-semibold">{v}</span>
                      <span className="hidden text-[0.7rem] leading-tight text-muted sm:block">{label}</span>
                      <span className="sr-only sm:hidden">{label}</span>
                    </label>
                  )
                })}
              </div>
            </fieldset>
          )
        })}
      </div>
      {missing.length > 0 && (
        <p id="sus-problem" role="alert" className="mt-4 rounded-xl border border-error bg-warning-bg px-4 py-3 text-sm font-medium" data-testid="sus-problem">
          {missing.length === 1 ? `Statement ${missing[0]} has no answer yet.` : `Statements ${listNumbers(missing)} have no answer yet.`} Please choose one for each, then save again.
        </p>
      )}
      <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
        <Button type="submit" variant="primary" size="lg" data-testid="sus-save">
          Save questionnaire
        </Button>
        <p className="text-sm text-muted" aria-live="polite">
          {preview === null ? `${SUS_ITEMS.length - susMissing(answers).length} of ${SUS_ITEMS.length} answered` : 'All answered'}
        </p>
      </div>
    </form>
  )
}
