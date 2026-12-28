import { Download, Play, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { PageHeader } from '@/components/PageHeader'
import { SusForm, SUS_EXPLANATION } from '@/components/study/SusForm'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { useToast } from '@/components/Toast'
import { useStudy } from '@/hooks/useStudy'
import {
  buildCsv, CSV_COLUMNS, deleteAllStudyData, giveConsent, isParticipantCode, orderedTasks, saveSus, startSession, startTask, stopSession,
  type Condition, type Order, type Session,
} from '@/lib/study'
import { cn } from '@/lib/utils'

const seconds = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`)

function Consent() {
  return (
    <Card aria-labelledby="consent-title" data-testid="study-consent">
      <CardTitle id="consent-title">Before you start: what this records</CardTitle>
      <div className="mt-3 max-w-prose space-y-3 text-sm">
        <p>
          This is a short usability study of this app. You will do a few small tasks and answer a few questions about how easy they were. It tests the app, not you:
          there are no right or wrong answers, and you can stop at any time.
        </p>
        <p className="font-semibold">What is recorded</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Which screen you opened and which control you used (for example &ldquo;Play briefing&rdquo;), how (voice, keyboard or touch/mouse) and when.</li>
          <li>How long each task took, your ease rating and the number of mistakes.</li>
          <li>Your answers to the usability questionnaire.</li>
          <li>A participant code such as P01. <strong>Never your name.</strong></li>
        </ul>
        <p className="font-semibold">What is never recorded</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Your holdings, amounts, or which company you looked at.</li>
          <li>What you type or say to the app, transcripts, or any audio.</li>
        </ul>
        <p>
          Everything stays in this browser on this device. Nothing is sent anywhere. You can export it as a file or delete all of it on this page whenever you like.
          Recording only happens while the &ldquo;Study running&rdquo; bar is showing.
        </p>
      </div>
      <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row">
        <Button asChild size="lg">
          <Link to="/settings">No thanks, go back</Link>
        </Button>
        <Button size="lg" variant="primary" onClick={giveConsent} data-testid="study-consent-yes">
          I agree, continue
        </Button>
      </div>
    </Card>
  )
}

function Setup() {
  const [code, setCode] = useState('')
  const [condition, setCondition] = useState<Condition>('quiet')
  const [order, setOrder] = useState<Order>('listed')
  const [problem, setProblem] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!isParticipantCode(code)) {
      setProblem('Use a participant code such as P01 (one or two letters, then 1 to 3 digits). Please do not use a name.')
      document.getElementById('study-code')?.focus()
      return
    }
    startSession({ participant: code, condition, order })
  }
  const radio = (name: string, value: string, checked: boolean, onChange: () => void, label: string, hint: string) => (
    <label className={cn('flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border border-border p-3 has-[:checked]:border-accent has-[:checked]:ring-2 has-[:checked]:ring-accent has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent')}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="mt-1 size-5 accent-[var(--accent)]" />
      <span className="text-sm">
        <span className="font-semibold">{label}</span>
        <span className="block text-xs text-muted">{hint}</span>
      </span>
    </label>
  )
  return (
    <Card aria-labelledby="setup-title">
      <CardTitle id="setup-title">Start a session</CardTitle>
      <form onSubmit={submit} noValidate className="mt-4 grid max-w-xl gap-5">
        <div>
          <label htmlFor="study-code" className="text-sm font-semibold">Participant code</label>
          <p id="study-code-hint" className="text-xs text-muted">For example P01. A code, never a name.</p>
          <input
            id="study-code"
            className="field num mt-1 w-40 uppercase"
            autoComplete="off"
            maxLength={5}
            value={code}
            onChange={(e) => {
              setCode(e.target.value)
              setProblem('')
            }}
            aria-invalid={!!problem}
            aria-describedby={problem ? 'study-code-hint study-code-problem' : 'study-code-hint'}
            placeholder="P01"
          />
          {problem && (
            <p id="study-code-problem" role="alert" className="mt-2 text-sm font-medium text-error" data-testid="code-problem">
              {problem}
            </p>
          )}
        </div>
        <fieldset className="grid gap-2">
          <legend className="text-sm font-semibold">Room</legend>
          {radio('condition', 'quiet', condition === 'quiet', () => setCondition('quiet'), 'Quiet room', 'The normal condition')}
          {radio('condition', 'noisy', condition === 'noisy', () => setCondition('noisy'), 'Background noise', 'For the voice task: repeat it with noise playing')}
        </fieldset>
        <fieldset className="grid gap-2">
          <legend className="text-sm font-semibold">Task order</legend>
          {radio('order', 'listed', order === 'listed', () => setOrder('listed'), 'As listed', 'Task 1 first')}
          {radio('order', 'reversed', order === 'reversed', () => setOrder('reversed'), 'Reversed', 'Use for every second participant, so order effects balance out')}
        </fieldset>
        <div>
          <Button type="submit" size="lg" variant="primary" data-testid="study-start-session">
            <Play aria-hidden="true" size={18} fill="currentColor" />
            Start the study session
          </Button>
        </div>
      </form>
    </Card>
  )
}

function SessionView({ session }: { session: Session }) {
  const { data } = useStudy()
  const navigate = useNavigate()
  const tasks = orderedTasks(session)
  const results = data.results.filter((r) => r.session === session.id)
  const sus = data.sus.find((r) => r.session === session.id)
  const running = session.currentTask
  return (
    <>
      <Card aria-labelledby="tasks-title">
        <CardTitle id="tasks-title">Tasks for {session.participant}</CardTitle>
        <p className="mt-2 max-w-prose text-sm text-muted">
          Read the task, press Start, then use the app as you normally would. Press &ldquo;I&rsquo;m done&rdquo; or &ldquo;Give up&rdquo; in the bar at the top when you finish.
          Task 4 changes holdings, so use the sample portfolio and practice values.
        </p>
        <p className="mt-4 text-sm font-semibold">{tasks.filter(t => results.some(r => r.task === t.id)).length} of {tasks.length} tasks recorded</p>
        <ol className="study-steps mt-4 grid gap-3">
          {tasks.map((t, i) => {
            const r = results.find((x) => x.task === t.id)
            const isRunning = running === t.id
            return (
              <li key={t.id} className="rounded-xl border border-border p-4" data-testid={`study-task-${t.id}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 max-w-prose">
                    <h3 className="font-semibold">
                      {i + 1}. {t.title}
                    </h3>
                    <p className="mt-1 text-sm text-muted">{t.prompt}</p>
                    {r && (
                      <p className="num mt-2 text-sm font-medium" data-testid={`study-result-${t.id}`}>
                        {r.outcome === 'done' ? 'Finished' : 'Gave up'} in {seconds(r.durationMs)}
                        {r.seq !== null && `, ease ${r.seq} of 7`}, {r.errors} {r.errors === 1 ? 'mistake' : 'mistakes'}
                      </p>
                    )}
                    {isRunning && <p className="mt-2 text-sm font-medium">Running now. Use the bar at the top of the page to finish.</p>}
                  </div>
                  {!r && !isRunning && (
                    <Button
                      variant="primary"
                      disabled={running !== null}
                      onClick={() => {
                        if (startTask(t.id)) void navigate('/')
                      }}
                      data-testid={`study-start-${t.id}`}
                    >
                      <Play aria-hidden="true" size={16} fill="currentColor" />
                      Start task {i + 1}
                    </Button>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      </Card>

      <Card aria-labelledby="sus-title">
        <CardTitle id="sus-title">Usability questionnaire (SUS)</CardTitle>
        <p className="mb-4 mt-2 max-w-prose text-sm text-muted">
          Ten standard statements, asked once at the end, after all tasks.
        </p>
        <SusForm saved={sus ? { score: sus.score } : null} onSubmit={(a) => saveSus(a)} />
      </Card>

      <Card aria-labelledby="finish-title">
        <CardTitle id="finish-title">Finish</CardTitle>
        <p className="mt-2 max-w-prose text-sm text-muted">Stopping ends recording. The data stays on this device until you export or delete it below.</p>
        <Button size="lg" className="mt-4" onClick={stopSession} disabled={running !== null} data-testid="study-finish">
          Finish this session
        </Button>
      </Card>
    </>
  )
}

function SavedData() {
  const { data, persistent } = useStudy()
  const notify = useToast()
  const [confirm, setConfirm] = useState(false)
  const has = data.events.length + data.results.length + data.sus.length + data.sessions.length > 0
  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([buildCsv(data)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'psx-briefing-study.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    notify('Study data exported as a CSV file.')
  }
  return (
    <Card aria-labelledby="data-title">
      <CardTitle id="data-title">Saved study data</CardTitle>
      <p className="num mt-2 text-sm" data-testid="study-counts">
        {data.sessions.length} {data.sessions.length === 1 ? 'session' : 'sessions'}, {data.results.length} task {data.results.length === 1 ? 'result' : 'results'}, {data.sus.length}{' '}
        {data.sus.length === 1 ? 'questionnaire' : 'questionnaires'}, {data.events.length} events
        {data.dropped > 0 && ` (${data.dropped} oldest events were dropped to keep the log small)`}.
      </p>
      <p className="mt-1 max-w-prose text-sm text-muted">Stored only in this browser. Nothing is sent to any server.</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <Button size="lg" onClick={exportCsv} disabled={!has} data-testid="study-export">
          <Download aria-hidden="true" size={18} />
          Export as CSV
        </Button>
        <Button size="lg" onClick={() => setConfirm(true)} disabled={!has && data.consentAt === null} data-testid="study-delete">
          <Trash2 aria-hidden="true" size={18} />
          Delete all study data
        </Button>
      </div>
      {!persistent && (
        <p role="alert" className="mt-4 rounded-xl border border-error bg-warning-bg px-4 py-3 text-sm font-medium" data-testid="study-storage-warning">
          This browser is blocking storage, so study data is kept only in memory. It will be lost when you reload or close this tab. Export the CSV before you leave.
        </p>
      )}
      <details className="mt-4 text-sm">
        <summary className="min-h-11 cursor-pointer py-2 font-semibold">What the CSV file contains</summary>
        <p className="mt-1 max-w-prose text-muted">
          One row per record, with these columns in this order: <span className="num">{CSV_COLUMNS.join(', ')}</span>. Row types: <em>event</em> (a coarse UI event),{' '}
          <em>task</em> (outcome, time, ease rating, mistakes), <em>sus_item</em> (one answer) and <em>sus_total</em> (the score). Text that starts with = + - or @ is
          prefixed with an apostrophe so a spreadsheet cannot run it as a formula.
        </p>
        <p className="mt-2 max-w-prose text-muted">{SUS_EXPLANATION}</p>
      </details>
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Delete all study data?"
        description="This removes every session, task result, questionnaire and event stored in this browser, and stops any session that is running. It cannot be undone. Export first if you need the data."
      >
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button size="lg" onClick={() => setConfirm(false)}>Keep the data</Button>
          <Button
            size="lg"
            variant="primary"
            data-testid="study-delete-confirm"
            onClick={() => {
              deleteAllStudyData()
              setConfirm(false)
              notify('All study data was deleted.')
            }}
          >
            Delete everything
          </Button>
        </div>
      </Dialog>
    </Card>
  )
}

export default function Study() {
  const { data, session } = useStudy()
  return (
    <>
      <PageHeader title="Usability study">A small tool for running a study of this app with a few people. It is off unless a session is running.</PageHeader>
      <div className="grid gap-4">
        {data.consentAt === null ? <Consent /> : session ? <SessionView session={session} /> : <Setup />}
        <SavedData />
      </div>
    </>
  )
}
