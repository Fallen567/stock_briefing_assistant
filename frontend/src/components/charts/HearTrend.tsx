import { Square, Volume2 } from 'lucide-react'
import { useEffect, useId, useMemo, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { useAsk } from '@/components/ask/AskProvider'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { Button } from '@/components/ui/button'
import { useAppSettings } from '@/hooks/useAppSettings'
import { buildTrend, describeTrend, DURATION_S, sonifier } from '@/lib/sonify'

interface Props {
  symbol: string
  closes: { date: string; value: number }[]
  /** Called with the chart point that is sounding now (and null when it stops), so the chart can move its marker. */
  onPosition: (index: number | null) => void
}

/**
 * "Hear trend": plays the saved closes as a rising and falling tone. Only on a click or key press; the stop
 * button is always there while it plays; it can be switched off in Settings; the same trend is described in words.
 * Starting it pauses the briefing and any spoken answer, and leaving the page releases the audio.
 */
export function HearTrend({ symbol, closes, onPosition }: Props) {
  const { settings } = useAppSettings()
  const { player } = useBriefing()
  const { speaker } = useAsk()
  const id = useId()
  const state = useSyncExternalStore(sonifier.subscribe, sonifier.getState)
  const mine = state.owner === id && state.status === 'playing'
  const spec = useMemo(() => buildTrend(closes.map((c) => c.value)), [closes])
  const words = useMemo(() => describeTrend(symbol, closes), [symbol, closes])

  // The chart's position marker follows the note being played, and goes back when the sound ends.
  useEffect(() => {
    onPosition(mine ? state.position : null)
  }, [mine, state.position, onPosition])
  // Leaving the chart (route change, range change, unmount) releases the audio.
  useEffect(
    () => () => {
      if (sonifier.getState().owner === id) sonifier.stop()
    },
    [id],
  )

  if (!settings.sonify) {
    return (
      <p className="mt-3 text-sm text-muted" data-testid="hear-off">
        Hear trend is switched off. You can turn it on in <Link to="/settings" className="font-semibold text-foreground underline underline-offset-2">Settings</Link>.
      </p>
    )
  }

  const start = () => {
    const status = player.getState().status
    if (status === 'playing' || status === 'starting') player.pause()
    else if (status === 'loading') player.stop()
    speaker.stop()
    if (spec) sonifier.play(spec, id)
  }

  return (
    <div className="mt-3" data-testid="hear-trend">
      <div className="flex flex-wrap items-center gap-3">
        {mine ? (
          <Button size="md" onClick={() => sonifier.stop()} data-testid="hear-stop">
            <Square aria-hidden="true" size={16} fill="currentColor" />
            Stop sound
          </Button>
        ) : (
          <Button size="md" onClick={start} disabled={!spec || !sonifier.supported} aria-describedby={`${id}-words`} data-testid="hear-play">
            <Volume2 aria-hidden="true" size={18} />
            Hear trend
          </Button>
        )}
        <span aria-live="polite" className="text-sm text-muted" data-testid="hear-status">
          {mine
            ? `Playing ${symbol} (about ${DURATION_S} seconds). Higher pitch means a higher price.`
            : !sonifier.supported
              ? 'This browser cannot play audio. The text below describes the trend.'
              : (state.note ?? '')}
        </span>
      </div>
      <p id={`${id}-words`} className="mt-2 max-w-prose text-sm text-muted" data-testid="hear-words">
        <span className="font-semibold text-foreground">The trend in words: </span>
        {words}
      </p>
    </div>
  )
}
