import { CircleDot, Square } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { RatingDialog } from '@/components/study/RatingDialog'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { useStudy } from '@/hooks/useStudy'
import { orderedTasks, STUDY_TASKS, stopSession, type Outcome } from '@/lib/study'

/**
 * The always-visible "Study running" strip (visibility of system status). It lives inside the sticky header, so it takes
 * its own room instead of covering a control, and it is not one of Home's four blocks. Shown only while a session runs.
 */
export function StudyBar() {
  const { session } = useStudy()
  const navigate = useNavigate()
  const [ending, setEnding] = useState<Outcome | null>(null)
  const [stopping, setStopping] = useState(false)
  const [promptOpen, setPromptOpen] = useState(false)
  if (!session) return null

  const order = orderedTasks(session)
  const task = session.currentTask ? STUDY_TASKS.find((t) => t.id === session.currentTask) : null
  const position = task ? order.findIndex((t) => t.id === task.id) + 1 : 0

  return (
    <div role="region" aria-label="Study running" data-testid="study-bar" className="border-t border-border bg-surface-muted px-4 py-2 text-sm md:px-8">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1.5 font-semibold">
          <CircleDot aria-hidden="true" size={16} className="text-accent" />
          Study running
          <span className="num font-medium text-muted">· {session.participant}</span>
        </span>
        {task ? (
          <>
            <span className="font-medium" data-testid="study-task-label">
              Task {position} of {order.length}: {task.title}
            </span>
            <span className="ml-auto flex flex-wrap gap-2">
              <Button size="md" variant="primary" onClick={() => setEnding('done')} data-testid="study-done">
                I&rsquo;m done
              </Button>
              <Button size="md" onClick={() => setEnding('gave_up')} data-testid="study-giveup">
                Give up
              </Button>
            </span>
          </>
        ) : (
          <Link to="/study" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-2" data-testid="study-choose">
            Choose the next task
          </Link>
        )}
        <Button size="md" variant="ghost" className={task ? '' : 'ml-auto'} onClick={() => setStopping(true)} data-testid="study-stop">
          <Square aria-hidden="true" size={14} fill="currentColor" />
          Stop study
        </Button>
      </div>
      {task && (
        <div className="pb-1">
          <button
            type="button"
            className="inline-flex min-h-11 cursor-pointer items-center text-xs font-semibold underline underline-offset-2 md:hidden"
            aria-expanded={promptOpen}
            aria-controls="study-prompt"
            onClick={() => setPromptOpen((v) => !v)}
          >
            {promptOpen ? 'Hide the task' : 'Show the task'}
          </button>
          <p id="study-prompt" className={promptOpen ? 'text-sm' : 'hidden text-sm md:block'} data-testid="study-prompt">
            {task.prompt}
          </p>
        </div>
      )}

      <RatingDialog
        outcome={ending}
        onClose={() => setEnding(null)}
        onSaved={() => {
          setEnding(null)
          void navigate('/study')
        }}
      />
      <Dialog
        open={stopping}
        onOpenChange={setStopping}
        title="Stop the study session?"
        description="Recording ends for this participant. What was recorded stays on this device until you export or delete it on the study page."
      >
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button size="lg" onClick={() => setStopping(false)}>Keep going</Button>
          <Button
            size="lg"
            variant="primary"
            data-testid="study-stop-confirm"
            onClick={() => {
              stopSession()
              setStopping(false)
              void navigate('/study')
            }}
          >
            Stop the study
          </Button>
        </div>
      </Dialog>
    </div>
  )
}
