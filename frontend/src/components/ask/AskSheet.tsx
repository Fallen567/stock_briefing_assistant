import { learn, preference, readLearning, topics } from '@/lib/learning'
import { ArrowRight, ExternalLink, Mic, MicOff, Pencil, RotateCcw, Send, Square, Volume2, VolumeX } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type RefObject } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { useAsk } from '@/components/ask/AskProvider'
import { useToast } from '@/components/Toast'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { askQuestion, errorMessage, type AskReply } from '@/lib/api'
import { useAppSettings } from '@/hooks/useAppSettings'
import { Switch } from '@/components/ui/switch'
import { getAppSettings, voiceFirst } from '@/lib/appSettings'
import { MAX_QUESTION, SUGGESTED_QUESTIONS } from '@/lib/askSettings'
import { formatDay } from '@/lib/format'
import { parseNavigation } from '@/lib/nav'
import { safeHttpUrl } from '@/lib/url'
import { sonifier } from '@/lib/sonify'
import { logStudyEvent } from '@/lib/study'
import { browserVoiceDeps, VoiceInput, voiceSupported, type VoiceDeps } from '@/lib/voiceInput'
import { cn } from '@/lib/utils'

type Source = 'typed' | 'voice' | 'chip'
type View =
  | { kind: 'idle' }
  | { kind: 'loading'; q: string; source: Source }
  | { kind: 'answer'; q: string; source: Source; reply: AskReply }
  | { kind: 'error'; q: string; source: Source; message: string; symbol?: string }

/** The ring around the mic grows with the REAL input level (PLAN 5c). It says "Listening" in words too. */
function MicButton({ voice, onStart, onStop }: { voice: VoiceInput; onStart: () => void; onStop: () => void }) {
  const state = useSyncExternalStore(voice.subscribe, voice.getState)
  const busy = state.status === 'starting' || state.status === 'listening'
  const blocked = !state.supported
  const label = blocked ? 'Voice input unavailable' : state.status === 'starting' ? 'Starting the microphone' : busy ? 'Stop listening' : 'Speak a question'
  return (
    <div className="flex items-center gap-6 py-2">
      <div className="relative grid size-14 shrink-0 place-items-center">
        {busy && (
          <span
            aria-hidden="true"
            data-testid="mic-ring"
            data-level={state.level.toFixed(2)}
            data-metering={state.metering}
            className="absolute inset-0 rounded-full border-2 border-accent transition-[transform,opacity] duration-100"
            style={{ transform: `scale(${1 + state.level * 0.4})`, opacity: state.metering ? 0.35 + state.level * 0.65 : 0.55 }}
          />
        )}
        <Button
          variant={busy ? 'primary' : 'secondary'}
          size="icon"
          aria-label={label}
          aria-pressed={busy}
          aria-disabled={blocked || undefined} // stays focusable, so the reason below can be reached
          onClick={blocked ? undefined : busy ? onStop : onStart}
          className={cn('relative size-14 rounded-full', blocked && 'opacity-50')}
        >
          {blocked ? <MicOff aria-hidden="true" size={24} /> : busy ? <Square aria-hidden="true" size={20} fill="currentColor" /> : <Mic aria-hidden="true" size={24} />}
        </Button>
      </div>
      <div className="min-w-0 text-sm" role="status" aria-live="polite">
        {blocked ? (
          <p className="text-muted">Voice input isn&rsquo;t available in this browser (Chrome and Edge have it). You can type your question below.</p>
        ) : state.status === 'listening' ? (
          <>
            <p className="font-semibold">Listening&hellip; speak now, then tap the square to finish.</p>
            {state.interim && <p className="mt-0.5 text-muted">{state.interim}</p>}
            {!state.metering && <p className="mt-0.5 text-xs text-muted">The sound level is not available, but the microphone is on.</p>}
          </>
        ) : state.status === 'starting' ? (
          <p className="font-semibold">Starting the microphone&hellip;</p>
        ) : (
          <p className="text-muted">Tap the microphone, then ask. It only turns on when you tap it.</p>
        )}
      </div>
    </div>
  )
}

function Sentences({ reply, speakingIndex }: { reply: AskReply; speakingIndex: number | null }) {
  return (
    <div className="space-y-2 text-base leading-relaxed" data-testid="answer-sentences">
      {reply.sentences.map((s, i) => (
        <p key={s.id} className={cn('rounded-lg px-2 py-0.5 -mx-2 transition-colors duration-150', speakingIndex === i && 'bg-accent/15')}>
          {s.text}
        </p>
      ))}
    </div>
  )
}

function Items({ reply }: { reply: AskReply }) {
  const items = reply.items.filter((i) => safeHttpUrl(i.url))
  if (items.length === 0) return null
  return (
    <div className="mt-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">Related, from other websites</p>
      <ul className="mt-1 divide-y divide-border">
        {items.map((i) => (
          <li key={i.url} className="py-1">
            <a
              href={safeHttpUrl(i.url) ?? undefined}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex min-h-11 items-start gap-2 rounded-lg py-2 text-sm"
            >
              <ExternalLink aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-muted" />
              <span>
                <span className="font-medium underline-offset-2 group-hover:underline">{i.title}</span>
                <span className="num block text-xs text-muted">
                  {i.kind === 'news' ? `${i.source ?? 'News'} · ` : 'PSX notice · '}
                  {formatDay(i.date)}
                </span>
                <span className="sr-only">(opens in a new tab)</span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

interface Props {
  /** Tests plug in a fake recogniser and microphone. */
  voiceDeps?: VoiceDeps
}

/**
 * The Ask sheet (PLAN 5d): speak, type, or tap a suggestion. Every way ends in the same answer card,
 * which is spoken (unless muted) AND written. The mic only ever opens from a tap, and is released on stop,
 * error and close. Late answers (from a question that was replaced or closed) are ignored.
 */
export function AskSheet({ voiceDeps }: Props) {
  const { open, closeAsk } = useAsk()
  const input = useRef<HTMLInputElement>(null)
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => (o ? undefined : closeAsk())}
      title="Ask"
      description="Facts from saved PSX data. Never advice."
      initialFocus={input}
      className="sm:w-[min(40rem,calc(100vw-2rem))]"
    >
      {/* Mounted only while open: closing forgets the question and lets go of the microphone and the voice. */}
      <AskBody inputRef={input} voiceDeps={voiceDeps} />
    </Dialog>
  )
}

function AskBody({ inputRef: input, voiceDeps }: { inputRef: RefObject<HTMLInputElement | null> } & Props) {
  const { closeAsk, speaker, speakerState, speakAnswers, setSpeakAnswers, contextSymbol, peekPendingQuestion, clearPendingQuestion } = useAsk()
  // The body mounts each time the sheet opens, so a handed-over question is read here (and cleared in an effect).
  const [initialQuestion] = useState(() => peekPendingQuestion())
  const { player, state: briefing } = useBriefing()
  const navigate = useNavigate()
  const notify = useToast()
  const [view, setView] = useState<View>({ kind: 'idle' })
  const {settings: preferences, set: setPreferences} = useAppSettings()
  const dictated = useRef(false)
  const [text, setText] = useState(initialQuestion ?? '')
  const request = useRef(0)
  const controller = useRef<AbortController | null>(null)

  const [voice] = useState(() => new VoiceInput(voiceDeps ?? browserVoiceDeps(), voiceDeps ? voiceDeps.createRecognition() !== null : voiceSupported()))
  const voiceState = useSyncExternalStore(voice.subscribe, voice.getState)
  // Start-up mode Voice or Hands-free: Ask listens as soon as it opens (opening it is the user's own act: a tap, the A key
  // or the point-up gesture). Not when a question was handed over, which is asked straight away instead.
  const [listenFirst] = useState(() => voiceFirst(getAppSettings().inputMode) && !initialQuestion)

  const ask = useCallback(
    (raw: string, source: Source, symbol?: string) => {
      const q = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_QUESTION)
      if (!q) return
      dictated.current = false
      // Study mode (only while a session runs): that a question was asked and how. Never its text.
      if (source !== 'chip') logStudyEvent('ask_submit', source === 'voice' ? 'ask-voice' : 'ask-typed', source === 'voice' ? 'voice' : 'keyboard')
      speaker.stop()
      controller.current?.abort()
      const mine = ++request.current
      // Moving around ("open portfolio") never needs the data service.
      const target = parseNavigation(q)
      if (target) {
        closeAsk()
        void navigate(target.to)
        notify(`Opened ${target.label}.`)
        return
      }
      const ctrl = new AbortController()
      controller.current = ctrl
      setView({ kind: 'loading', q, source })
      askQuestion({ q, symbol, context_symbol: contextSymbol ?? undefined }, ctrl.signal)
        .then((reply) => {
          if (mine !== request.current) return // a newer question, or the sheet was closed: ignore this answer
          if (reply.intent === 'navigate' && reply.link) {
            closeAsk()
            void navigate(reply.link.to)
            notify(`Opened ${reply.link.label.replace(/^Open /, '')}.`)
            return
          }
          if (topics.includes(reply.intent)) learn('topic', reply.intent)
          learn('input', source)
          setView({ kind: 'answer', q, source, reply })
          if (speakAnswers && speaker.supported) speaker.speak(reply.sentences.map((s) => s.speech))
        })
        .catch((err: unknown) => {
          if (mine !== request.current || (err instanceof DOMException && err.name === 'AbortError')) return
          setView({ kind: 'error', q, source, message: errorMessage(err), symbol })
        })
    },
    [speaker, closeAsk, navigate, notify, contextSymbol, speakAnswers],
  )

  // A question handed over when the sheet opened (a camera gesture's "tell me about this one"): asked once, on open.
  const handedOver = useRef(initialQuestion)
  useEffect(() => {
    const q = handedOver.current
    if (!q) return
    // One tick later, and cancelled by the cleanup: React's development double-mount then asks exactly once.
    const t = window.setTimeout(() => {
      handedOver.current = null
      clearPendingQuestion()
      ask(q, 'chip')
    }, 0)
    return () => window.clearTimeout(t)
  }, [ask, clearPendingQuestion])

  // The recogniser's final text goes straight to the same matcher as typing. "Heard" shows it, with Edit.
  useEffect(() => {
    voice.setOnFinal((heard) => {
      setText(heard.slice(0, MAX_QUESTION))
      if (preferences.reviewVoice) {
        dictated.current = true
        input.current?.focus()
      } else ask(heard, 'voice')
    })
  }, [voice, ask, preferences.reviewVoice, input])

  // Leaving (the sheet closes or the page goes): in-flight answers become stale, the microphone is released
  // and the voice stops.
  useEffect(
    () => () => {
      request.current += 1
      controller.current?.abort()
      voice.dispose()
      speaker.stop()
    },
    [voice, speaker],
  )

  const startMic = () => {
    // The microphone would hear the briefing or an answer being read: quiet them first.
    speaker.stop()
    sonifier.stop() // a chart sound would be picked up by the microphone
    const s = player.getState().status
    if (s === 'playing' || s === 'starting') player.pause()
    else if (s === 'loading') player.stop()
    // An answer still on its way would also be read out into the microphone: drop it.
    request.current += 1
    controller.current?.abort()
    setView((v) => (v.kind === 'loading' ? { kind: 'idle' } : v))
    voice.start()
  }

  const startMicRef = useRef(startMic)
  useLayoutEffect(() => {
    startMicRef.current = startMic
  })
  const autoMic = useRef(listenFirst)
  useEffect(() => {
    if (!autoMic.current || !voice.getState().supported) return
    // One tick later, and cancelled by the cleanup, so React's development double-mount opens the microphone once.
    const t = window.setTimeout(() => {
      autoMic.current = false
      startMicRef.current()
    }, 0)
    return () => window.clearTimeout(t)
  }, [voice])

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    voice.cancel()
    ask(text, dictated.current ? 'voice' : 'typed')
  }

  const speakingIndex = speakerState.status === 'speaking' ? speakerState.index : null
  const reply = view.kind === 'answer' ? view.reply : null
  const [favorite] = useState(() => preference(readLearning()?.topic))
  const first = favorite && SUGGESTED_QUESTIONS[topics.indexOf(favorite)]
  const suggestions = first ? [first, ...SUGGESTED_QUESTIONS.filter(c => c !== first)] : SUGGESTED_QUESTIONS
  const chips = contextSymbol ? [{ label: `How is ${contextSymbol} doing?`, q: `how is ${contextSymbol.toLowerCase()} doing` }, ...suggestions] : suggestions

  return (
      <div className="flex flex-col gap-5">
        {voiceState.supported && <Switch className="w-full" checked={preferences.reviewVoice} onChange={reviewVoice => setPreferences({reviewVoice})}>Review speech before sending</Switch>}
        <MicButton voice={voice} onStart={startMic} onStop={() => voice.stop()} />
        {listenFirst && voiceState.supported && (
          <p className="text-center text-xs text-muted" data-testid="voice-first-note">
            Listening straight away, because your start-up mode is voice (Settings). You can type instead at any time.
          </p>
        )}
        {voiceState.supported && (
          <p className="-mt-3 text-xs text-muted" data-testid="speech-privacy">
            Voice input uses your browser&rsquo;s speech service, which may send what you say to its maker&rsquo;s servers (Chrome and Edge do). Typing never does.
          </p>
        )}
        {voiceState.error && (
          <div role="alert" className="rounded-xl border border-error bg-warning-bg p-3 text-sm" data-testid="voice-error">
            <p className="font-semibold">Voice input didn&rsquo;t work</p>
            <p className="mt-0.5">{voiceState.error.message}</p>
          </div>
        )}

        {view.kind !== 'idle' && (
          <p className="text-sm" data-testid="heard">
            <span className="font-semibold">{view.source === 'voice' ? 'Heard:' : 'You asked:'}</span> &ldquo;{view.q}&rdquo;{' '}
            {view.source === 'voice' && (
              <Button
                variant="ghost"
                size="md"
                className="-my-1 ml-1 px-3"
                onClick={() => {
                  setText(view.q)
                  input.current?.focus()
                }}
              >
                <Pencil aria-hidden="true" size={16} /> Edit
              </Button>
            )}
          </p>
        )}

        <form onSubmit={onSubmit} className="flex gap-2">
          <label htmlFor="ask-input" className="sr-only">
            Type your question
          </label>
          <input
            id="ask-input"
            ref={input}
            className="field"
            value={text}
            maxLength={MAX_QUESTION}
            onChange={(e) => {
              setText(e.target.value)
              // Typing means the person chose the keyboard: stop listening so the two don't fight.
              const st = voice.getState().status
              if (st === 'listening' || st === 'starting') voice.cancel()
            }}
            placeholder={contextSymbol ? `Ask about ${contextSymbol}` : 'Type your question'}
            autoComplete="off"
            enterKeyHint="send"
          />
          <Button type="submit" variant="primary" size="lg" disabled={!text.trim()} className="shrink-0">
            <Send aria-hidden="true" size={18} /> Ask
          </Button>
        </form>

        {view.kind === 'idle' && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{first ? 'Frequently asked first' : 'Try asking'}</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {chips.map((c) => (
                <li key={c.q}>
                  <Button
                    onClick={() => {
                      setText(c.label)
                      ask(c.q, 'chip')
                    }}
                  >
                    {c.label}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {view.kind === 'loading' && (
          <div role="status" className="grid gap-2" data-testid="ask-loading">
            <span className="sr-only">Looking that up in the saved data</span>
            <Skeleton className="h-6 w-3/4 rounded-lg" />
            <Skeleton className="h-6 w-full rounded-lg" />
            <Skeleton className="h-6 w-2/3 rounded-lg" />
          </div>
        )}

        {view.kind === 'error' && (
          <div role="alert" className="rounded-xl border border-error p-4" data-testid="ask-error">
            <p className="font-semibold">That question didn&rsquo;t go through</p>
            <p className="mt-1 text-sm">{view.message}</p>
            <Button className="mt-3" onClick={() => ask(view.q, view.source, view.symbol)}>
              <RotateCcw aria-hidden="true" size={18} /> Try again
            </Button>
          </div>
        )}

        {reply && (
          <section aria-label="Answer" className="rounded-xl border border-border bg-surface-muted p-4" data-testid="ask-answer" data-intent={reply.intent}>
            <div aria-live="polite">
              <Sentences reply={reply} speakingIndex={speakingIndex} />
            </div>

            {reply.candidates.length > 0 && (
              <ul className="mt-4 grid gap-2" aria-label="Companies that fit">
                {reply.candidates.map((c) => (
                  <li key={c.symbol}>
                    <Button
                      className="w-full justify-between gap-3 text-left"
                      onClick={() => {
                        setText(`${c.name}`)
                        ask(`how is ${c.symbol.toLowerCase()} doing`, 'chip', c.symbol)
                      }}
                    >
                      <span className="min-w-0">
                        <span className="num font-bold">{c.symbol}</span> <span className="font-medium text-muted">{c.name}</span>
                      </span>
                      <ArrowRight aria-hidden="true" size={18} className="shrink-0" />
                    </Button>
                  </li>
                ))}
                {(reply.data?.total_candidates ?? 0) > reply.candidates.length && (
                  <li className="text-xs text-muted">And {(reply.data?.total_candidates ?? 0) - reply.candidates.length} more. Add more of the name to narrow it down.</li>
                )}
              </ul>
            )}

            <Items reply={reply} />

            <div className="mt-4 flex flex-wrap items-center gap-2">
              {reply.link && (
                <Button asChild variant="primary" size="lg" onClick={closeAsk}>
                  <Link to={reply.link.to}>
                    {reply.link.label} <ArrowRight aria-hidden="true" size={18} />
                  </Link>
                </Button>
              )}
              {speaker.supported &&
                (speakerState.status === 'speaking' || speakerState.status === 'starting' ? (
                  <Button onClick={() => speaker.stop()}>
                    <Square aria-hidden="true" size={16} fill="currentColor" /> Stop reading
                  </Button>
                ) : (
                  <Button onClick={() => speaker.speak(reply.sentences.map((s) => s.speech))}>
                    <Volume2 aria-hidden="true" size={18} /> Read aloud
                  </Button>
                ))}
            </div>
            {speakerState.note && (
              <p role="status" className="mt-2 text-sm text-muted">
                {speakerState.note}
              </p>
            )}
            {speakerState.pausedBriefing && briefing.status === 'paused' && (
              <p className="mt-2 text-xs text-muted">The briefing was paused for this answer. Press Play to continue it.</p>
            )}

            {reply.follow_ups.length > 0 && (
              <div className="mt-4 border-t border-border pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Ask next</p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {reply.follow_ups.map((f) => (
                    <li key={f.q + (f.symbol ?? '')}>
                      <Button
                        onClick={() => {
                          setText(f.label)
                          ask(f.q, 'chip', f.symbol)
                        }}
                      >
                        {f.label}
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <Button size="md" role="switch" aria-checked={speakAnswers} onClick={() => setSpeakAnswers(!speakAnswers)} className="gap-2">
            {speakAnswers ? <Volume2 aria-hidden="true" size={18} /> : <VolumeX aria-hidden="true" size={18} />}
            Spoken answers: {speakAnswers ? 'on' : 'off'}
          </Button>
          <p className="text-xs text-muted">Information only, not investment advice.</p>
        </div>
      </div>
  )
}
