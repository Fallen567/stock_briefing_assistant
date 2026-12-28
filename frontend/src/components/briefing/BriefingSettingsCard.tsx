import { Check, Headphones, Volume2 } from 'lucide-react'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { VoiceSelect } from '@/components/briefing/VoiceSelect'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { LENGTHS, RATES } from '@/lib/briefingSettings'
import { cn } from '@/lib/utils'

/** Voice, speed and length of the audio briefing (PLAN 5d). Saved in this browser only. */
export function BriefingSettingsCard() {
  const { player, state, intro } = useBriefing()
  const { settings } = state
  const choice = (selected: boolean) => cn('justify-between gap-2', selected && 'border-accent ring-2 ring-accent')
  return (
    <Card aria-labelledby="briefing-title">
      <CardTitle id="briefing-title">Briefing voice and length</CardTitle>
      <p className="mt-2 text-sm text-muted">Choose how the briefing sounds and how long it is. These choices are remembered on this device.</p>

      <div className="mt-4">
        <label htmlFor="settings-voice" className="mb-1.5 block text-sm font-semibold">
          Voice
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <VoiceSelect id="settings-voice" className="field flex-1" />
          <Button size="lg" onClick={() => player.test()} disabled={state.testing || state.voices.length === 0}>
            <Volume2 aria-hidden="true" size={20} />
            {state.testing ? 'Playing…' : 'Test voice'}
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted" role="status">
          {state.voices.length === 0
            ? 'No voices were found in this browser. The briefing can still be read as text. Chrome and Edge usually have natural English voices.'
            : (state.note ?? 'Voices from Pakistan, India and the UK are listed first. An Urdu voice (ur-PK) reads the briefing in Urdu.')}
        </p>
      </div>

      <div className="mt-5">
        <p id="rate-label" className="mb-1.5 text-sm font-semibold">
          Speaking speed
        </p>
        <div role="group" aria-labelledby="rate-label" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {RATES.map((r) => (
            <Button key={r} size="lg" aria-pressed={settings.rate === r} onClick={() => player.setRate(r)} className={choice(settings.rate === r)}>
              {r}×{settings.rate === r && <Check aria-hidden="true" size={16} />}
            </Button>
          ))}
        </div>
      </div>

      <div className="mt-5">
        <p id="length-label" className="mb-1.5 text-sm font-semibold">
          Length
        </p>
        <div role="group" aria-labelledby="length-label" className="grid gap-2 sm:grid-cols-3">
          {LENGTHS.map((l) => (
            <Button
              key={l.value}
              size="lg"
              aria-pressed={settings.length === l.value}
              onClick={() => player.setLength(l.value)}
              className={cn(choice(settings.length === l.value), 'h-auto flex-col items-start gap-0 py-2')}
            >
              <span className="flex w-full items-center justify-between">
                {l.label}
                {settings.length === l.value && <Check aria-hidden="true" size={16} />}
              </span>
              <span className="text-xs font-normal text-muted">{l.hint}</span>
            </Button>
          ))}
        </div>
      </div>

      <Button className="mt-5" onClick={intro.show}>
        <Headphones aria-hidden="true" size={20} />
        Show the introduction again
      </Button>
    </Card>
  )
}
