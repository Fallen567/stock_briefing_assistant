import { ArrowLeft, ArrowRight, Check, Headphones, Info, Monitor, Moon, ShieldCheck, Sun, Volume2, type LucideIcon } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { AsciiArt } from '@/components/ascii/AsciiArt'
import { MagicArt } from '@/components/ascii/MagicArt'
import { useAppSettings } from '@/hooks/useAppSettings'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { heroAscii } from '@/lib/ascii/hero'
import { VoiceSelect } from '@/components/briefing/VoiceSelect'
import { BackgroundPicker } from '@/components/BackgroundPicker'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import type { ThemePref, useTheme } from '@/hooks/useTheme'
import { gesturesOnStart, type ArtStyle, type InputMode } from '@/lib/appSettings'
import { useGesturesOptional } from '@/components/gestures/GestureProvider'
import { cleanName, getName, MAX_NAME, setName } from '@/lib/profile'
import { cn } from '@/lib/utils'

const THEMES: { value: ThemePref; label: string; icon: LucideIcon }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'Match device', icon: Monitor },
]

const ARTS: { value: ArtStyle; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'calm', label: 'Calm' },
  { value: 'expressive', label: 'Expressive' },
]
const MODES: { value: InputMode; label: string }[] = [
  { value: 'standard', label: 'Touch and keys' },
  { value: 'voice', label: 'Voice' },
  { value: 'gestures', label: 'Gestures' },
  { value: 'handsfree', label: 'Hands-free' },
]

/** A row of small toggle buttons (one choice). */
function Pick<T extends string>({ label, value, options, onChange, cols }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; cols: string }) {
  return (
    <div>
      <p className="mb-1.5 font-semibold">{label}</p>
      <div role="group" aria-label={label} className={cn('grid gap-2', cols)}>
        {options.map((o) => (
          <Button key={o.value} aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cn('px-2 text-xs', value === o.value && 'border-accent ring-2 ring-accent')}>
            {o.label}
          </Button>
        ))}
      </div>
    </div>
  )
}

function Step({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-surface-muted text-accent">
          <Icon aria-hidden="true" size={22} />
        </span>
        <h3 className="text-lg font-semibold">{title}</h3>
      </div>
      <div className="mt-3 space-y-3 text-sm leading-relaxed">{children}</div>
    </div>
  )
}

/**
 * First-run intro (PLAN 5e), now also the "Make it yours" setup (PLAN phase A): three short steps, skippable at any
 * time, reopenable from Settings. Step 1 asks for a name for the greeting (optional, kept in this browser); step 3 sets
 * the look (theme, background, art) and the start-up mode, with the briefing voice. Every choice applies at once.
 * Radix traps keyboard focus inside and closes on Esc (= skip). It never starts any sound by itself.
 */
export function FirstRunIntro({ theme }: { theme: ReturnType<typeof useTheme> }) {
  const { intro, player, state } = useBriefing()
  const [step, setStep] = useState(0)
  const last = step === 2
  // Focus starts on "Skip intro", as it always has: the Expressive art's Pause button comes first in the page order.
  const skip = useRef<HTMLButtonElement>(null)
  const { settings, set } = useAppSettings()
  const [name, setNameDraft] = useState(getName)
  const gestures = useGesturesOptional()
  const finish = () => {
    setName(name)
    // A camera start-up mode chosen here takes effect now, not only from the next visit.
    if (gestures && gesturesOnStart(settings.inputMode) && gestures.status === 'off') gestures.start()
    setStep(0)
    intro.close()
  }

  return (
    <Dialog
      open={intro.open}
      onOpenChange={(open) => !open && finish()}
      title="Welcome to PSX Briefing"
      description={`Step ${step + 1} of 3`}
      initialFocus={skip}
    >
      {step === 0 && <IntroHero />}
      {step === 0 && (
        <Step icon={Headphones} title="Your day in one minute">
          <p>
            Each day this app turns your Pakistan Stock Exchange holdings into a short briefing you can <strong>read or listen to</strong>: how the
            market did, how your portfolio did, and anything that needs a closer look.
          </p>
          <p className="text-muted">Press the Play briefing button, or the B key, whenever you want to hear it. Nothing ever plays by itself.</p>
          <div>
            <label htmlFor="intro-name" className="mb-1.5 block font-semibold">
              What should we call you? <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id="intro-name"
              className="field w-full"
              value={name}
              maxLength={MAX_NAME}
              autoComplete="given-name"
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={() => setNameDraft(cleanName(name))}
              placeholder="Your first name"
            />
            <p className="mt-1 text-xs text-muted">Only used to greet you on Home. It stays in this browser.</p>
          </div>
        </Step>
      )}
      {step === 1 && (
        <Step icon={ShieldCheck} title="Information, not advice">
          <p>
            The app states <strong>facts and context</strong>, such as what moved and by how much. It never tells you what to trade. Every decision
            stays yours.
          </p>
          <p className="flex items-start gap-2 rounded-xl bg-surface-muted p-3 font-semibold">
            <Info aria-hidden="true" size={18} className="mt-0.5 shrink-0" />
            Information only, not investment advice.
          </p>
        </Step>
      )}
      {step === 2 && (
        <Step icon={Volume2} title="Make it yours">
          <div role="group" aria-label="Theme" className="grid grid-cols-3 gap-2">
            {THEMES.map(({ value, label, icon: Icon }) => (
              <Button
                key={value}
                aria-pressed={theme.pref === value}
                onClick={() => theme.set(value)}
                className={cn('flex-col gap-1 px-2 py-2 text-xs', theme.pref === value && 'border-accent ring-2 ring-accent')}
              >
                <Icon aria-hidden="true" size={20} />
                {label}
              </Button>
            ))}
          </div>
          <BackgroundPicker compact />
          <Pick label="Art" value={settings.art} options={ARTS} onChange={(v) => set({ art: v })} cols="grid-cols-3" />
          <Pick label="How you mostly use the app" value={settings.inputMode} options={MODES} onChange={(v) => set({ inputMode: v })} cols="grid-cols-2 sm:grid-cols-4" />
          <div>
            <label htmlFor="intro-voice" className="mb-1.5 block font-semibold">
              Briefing voice
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <VoiceSelect id="intro-voice" className="field flex-1" />
              <Button onClick={() => player.test()} disabled={state.testing || state.voices.length === 0}>
                <Volume2 aria-hidden="true" size={18} />
                Test voice
              </Button>
            </div>
            {state.voices.length === 0 && <p className="mt-2 text-muted">This browser has no voices yet. You can still read every briefing as text.</p>}
            {state.note && state.voices.length > 0 && <p className="mt-2 text-muted">{state.note}</p>}
          </div>
          <p className="text-muted">You can change all of this later in Settings.</p>
        </Step>
      )}

      <div className="mt-6 flex flex-wrap items-center gap-2">
        {!last && (
          <Button ref={skip} variant="ghost" onClick={finish}>
            Skip intro
          </Button>
        )}
        <span className="flex-1" />
        {step > 0 && (
          <Button onClick={() => setStep(step - 1)}>
            <ArrowLeft aria-hidden="true" size={18} />
            Back
          </Button>
        )}
        {last ? (
          <Button variant="primary" onClick={finish}>
            <Check aria-hidden="true" size={18} />
            Done
          </Button>
        ) : (
          <Button variant="primary" onClick={() => setStep(step + 1)}>
            Next
            <ArrowRight aria-hidden="true" size={18} />
          </Button>
        )}
      </div>
    </Dialog>
  )
}

/**
 * A small candlestick picture drawn on a canvas and turned into ASCII characters in the browser (PLAN phase 12),
 * revealed character by character. Decoration only (the candles are a made-up shape, not data).
 */
function IntroHero() {
  const style = useAppSettings().settings.art
  const [lines] = useState(() => heroAscii(44))
  if (style === 'off') return null
  // Expressive: PSX in glowing embers (ascii-magic-art's "Burning Title", changed to say PSX).
  if (style === 'expressive') return <MagicArt piece="psx-ignite" maxHeight={150} className="mb-3 w-full" testId="magic-intro" />
  if (!lines?.length) return null
  return <AsciiArt lines={lines} tone="accent" maxFontPx={9} className="mb-3" testId="ascii-hero" />
}
