import { learn } from '@/lib/learning'
import { ChevronDown, ChevronUp, CircleAlert, Pause, Play, RotateCcw, SkipBack, SkipForward, Square, type LucideIcon } from 'lucide-react'
import { useState, type KeyboardEvent } from 'react'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { SpeakingBars } from '@/components/briefing/SpeakingBars'
import { Transcript } from '@/components/briefing/Transcript'
import { AsciiArt } from '@/components/ascii/AsciiArt'
import { MagicArt } from '@/components/ascii/MagicArt'
import { useAppSettings } from '@/hooks/useAppSettings'
import { Button } from '@/components/ui/button'
import { LETTERING } from '@/lib/ascii/lettering'
import { RATES } from '@/lib/briefingSettings'
import type { PlayerStatus } from '@/lib/briefingPlayer'
import { formatUtcAsPkt } from '@/lib/format'
import { cn } from '@/lib/utils'

export const PLAY_BUTTON_ID = 'play-briefing'

const STATUS_TEXT: Record<PlayerStatus, string> = {
  idle: 'Ready',
  loading: 'Loading today’s briefing…',
  starting: 'Starting…',
  playing: 'Playing',
  paused: 'Paused',
  ended: 'Finished',
  error: 'Can’t play',
}

function Control({ icon: Icon, label, onClick, disabled, shown }: { icon: LucideIcon; label: string; onClick: () => void; disabled?: boolean; shown?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={disabled || undefined} // not `disabled`: that would drop keyboard focus when the last section is reached
      onClick={disabled ? undefined : onClick}
      className="flex min-h-14 min-w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border border-border bg-surface text-xs font-semibold transition duration-[120ms] hover:bg-surface-muted active:scale-[0.97] aria-disabled:cursor-default aria-disabled:opacity-40"
    >
      <Icon aria-hidden="true" size={20} />
      {shown ?? label}
    </button>
  )
}

/**
 * The audio player, shown inside the dock (so it is always in the same place, above Play / Ask).
 * Controls: previous / next section, play-pause, replay, stop, speed. Each has an icon AND a word.
 * Esc inside the player: first hides the transcript, then stops the briefing.
 */
export function BriefingPanel() {
  const { player, state } = useBriefing()
  const { status, brief, index, error, note, speaking, charIndex, settings } = state
  const {settings: comfort} = useAppSettings()
  const artStyle = comfort.accents && comfort.ambient && comfort.motion !== 'off' ? comfort.art : 'off'
  const [pick, setPick] = useState<boolean | null>(null) // null = automatic: open when sound is impossible

  // When sound is impossible the text is the briefing, so show it without being asked.
  const failed = status === 'error' && !!brief
  const expanded = pick ?? failed

  if (!state.open) return null

  const section = brief?.sections.find((s) => index >= s.first && index < s.first + s.count)
  const lastSection = brief ? brief.sections.length - 1 : 0
  const inLast = !!brief && !!section && brief.sections.indexOf(section) >= lastSection
  const sounding = status === 'playing' || status === 'starting'
  const hasBrief = !!brief && brief.sentences.length > 0

  const stop = () => {
    if (brief && settings.length !== 'short' && (status === 'playing' || status === 'paused') && index < brief.sentences.length / 2) {
      learn('duration', 'early')
    }
    setPick(null)
    player.stop()
    document.getElementById(PLAY_BUTTON_ID)?.focus()
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return
    e.preventDefault()
    e.stopPropagation()
    if (expanded && !failed) {
      setPick(false)
      document.getElementById('transcript-toggle')?.focus()
    } else stop()
  }

  return (
    <section aria-label="Audio briefing" onKeyDown={onKeyDown} className="mb-2 border-b border-border pb-3">
      <div className="flex items-center gap-3 px-1 pt-1">
        <SpeakingBars active={speaking && status === 'playing'} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">
            {/* An Urdu section title is isolated (bdi) so it reads right-to-left without moving the header's layout. */}
            {section ? <bdi lang={brief?.lang === 'ur' ? 'ur' : undefined}>{section.title}</bdi> : 'Daily briefing'}
          </p>
          <p role="status" className="text-xs text-muted">
            {STATUS_TEXT[status]}
            {hasBrief && status !== 'error' ? ` · sentence ${index + 1} of ${brief.sentences.length}` : ''}
          </p>
          {hasBrief && comfort.briefingExtras && <p className="text-xs text-muted">About {brief.estimated_seconds} s at normal speed</p>}
        </div>
        {hasBrief && (
          <Button
            id="transcript-toggle"
            aria-expanded={expanded}
            aria-controls="briefing-transcript"
            onClick={() => setPick(!expanded)}
            className="shrink-0"
          >
            {expanded ? <ChevronDown aria-hidden="true" size={18} /> : <ChevronUp aria-hidden="true" size={18} />}
            Transcript
          </Button>
        )}
      </div>

      {hasBrief && !error && <>
        <progress className="brief-progress" aria-label="Briefing progress in sentences" value={status === 'ended' ? brief.sentences.length : index + 1} max={brief.sentences.length}/>
        {comfort.briefingExtras && <div className="chapters" aria-label="Briefing sections" role="group">
          {brief.sections.filter(s => s.count > 0).map(s => <button key={s.id} aria-current={s === section ? 'step' : undefined} onClick={() => player.seek(s.first)}><bdi>{s.title}</bdi></button>)}
        </div>}
      </>}
      {error && (
        <div role="alert" className="mx-1 mt-2 flex gap-2 rounded-xl border border-error bg-surface-muted p-3 text-sm">
          <CircleAlert aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-error" />
          <p>{error.message}</p>
        </div>
      )}
      {!error && note && <p className="mx-1 mt-2 text-sm text-muted">{note}</p>}
      {/* Peak-end rule: the briefing ends with a small, friendly flourish (decoration; the status already says Finished). */}
      {/* Expressive art: a soft pulse runs along a line while the briefing speaks (decoration; the status says Playing).
          The briefing's own Pause stops it, so it needs no Pause of its own; left out on phones, where the player is full. */}
      {artStyle === 'expressive' && status === 'playing' && !error && (
        <MagicArt piece="pulse-line" maxHeight={30} pausable={false} className="mx-1 mt-2 hidden border-0 sm:block" testId="magic-briefing" />
      )}
      {artStyle !== 'off' && status === 'ended' && !error && (
        <AsciiArt lines={LETTERING.thatsAll.lines} maxFontPx={11} tone="accent" className="mx-1 mt-2 max-w-[16rem]" testId="briefing-end-art" />
      )}
      {hasBrief && brief.data.stale && !error && (
        <p className="mx-1 mt-2 text-xs text-muted">These prices may be out of date{brief.data.as_of ? ` (saved ${formatUtcAsPkt(brief.data.as_of)})` : ''}.</p>
      )}

      <div className="mt-3 grid grid-cols-6 items-end gap-1.5 px-1 sm:gap-2">
        <Control icon={SkipBack} label="Previous section" shown="Previous" disabled={!hasBrief} onClick={() => player.prevSection()} />
        {sounding ? (
          <Control icon={Pause} label="Pause" onClick={() => player.pause()} />
        ) : (
          <Control
            icon={Play}
            label={status === 'paused' ? 'Resume' : status === 'ended' ? 'Play again' : 'Play'}
            shown={status === 'paused' ? 'Resume' : status === 'ended' ? 'Again' : 'Play'}
            disabled={status === 'loading'}
            onClick={() => player.play()}
          />
        )}
        <Control icon={SkipForward} label="Next section" shown="Next" disabled={!hasBrief || inLast} onClick={() => player.nextSection()} />
        <Control icon={RotateCcw} label="Replay from the start" shown="Replay" disabled={!hasBrief} onClick={() => player.replay()} />
        <Control icon={Square} label="Stop and close" shown="Stop" onClick={stop} />
        <label className="flex flex-col items-center gap-0.5 text-xs font-semibold">
          Speed
          <select
            aria-label="Speaking speed"
            value={settings.rate}
            onChange={(e) => player.setRate(Number(e.target.value))}
            className={cn('min-h-11 w-full cursor-pointer rounded-xl border border-border bg-surface px-1 text-center text-sm font-semibold')}
          >
            {RATES.map((r) => (
              <option key={r} value={r}>
                {r}×
              </option>
            ))}
          </select>
        </label>
      </div>

      {expanded && hasBrief && (
        <div id="briefing-transcript" className="px-1">
          <Transcript brief={brief} index={index} charIndex={charIndex} playing={status === 'playing'} onSeek={(i) => player.seek(i)} />
        </div>
      )}
    </section>
  )
}
