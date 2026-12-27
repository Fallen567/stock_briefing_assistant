import { categories, countOf, frequentStocks, preference, setLearning, setStockFocus, STOCK_MIN_VISITS, STOCK_VISITS_KEPT, topics, useLearning, useStockVisits } from '@/lib/learning'
import { SUGGESTED_QUESTIONS } from '@/lib/askSettings'
import { Check, CircleAlert, CircleCheck, ClipboardList, Keyboard, Monitor, Moon, RotateCcw, Sun, Volume2, VolumeX, type LucideIcon } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { Link } from 'react-router-dom'
import { useAppContext } from '@/components/AppShell'
import { useAsk } from '@/components/ask/AskProvider'
import { BriefingSettingsCard } from '@/components/briefing/BriefingSettingsCard'
import { GestureSettingsCard } from '@/components/gestures/GestureSettingsCard'
import { BackgroundPicker } from '@/components/BackgroundPicker'
import { useGestures } from '@/components/gestures/GestureProvider'
import { PageHeader } from '@/components/PageHeader'
import { Stagger, StaggerItem } from '@/components/Stagger'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { Dialog } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { useToast } from '@/components/Toast'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { useAppSettings } from '@/hooks/useAppSettings'
import { gesturesOnStart, SENSITIVITIES, TEXT_SIZES, type InputMode } from '@/lib/appSettings'
import type { ThemePref } from '@/hooks/useTheme'
import { formatUtcAsPkt } from '@/lib/format'
import { getPwaState, promptInstall, subscribePwa } from '@/lib/pwa'
import { cn } from '@/lib/utils'

const THEMES: { value: ThemePref; label: string; icon: LucideIcon }[] = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'Match device', icon: Monitor },
]

const JOB_LABELS: Record<string, string> = {
  refresh_quotes: 'KSE-100 prices',
  refresh_screener: 'All listed companies',
  sync_symbols: 'Your new holdings',
  catch_up_closes: 'Saving missed closing prices',
  startup: 'Start-up load',
  backfill_history: 'Price history (other source)',
  fill_history: 'Price history',
  refresh_profiles: 'Company details',
  after_close: 'End-of-day update',
  refresh_news: 'News',
}

const INPUT_MODES: { value: InputMode; label: string; hint: string }[] = [
  { value: 'standard', label: 'Touch, mouse and keys', hint: 'Nothing starts by itself' },
  { value: 'voice', label: 'Voice', hint: 'Ask starts listening as soon as it opens' },
  { value: 'gestures', label: 'Camera gestures', hint: 'The camera turns on when the app opens' },
  { value: 'handsfree', label: 'Hands-free', hint: 'Both: camera on at the start, Ask listens at once' },
]

/**
 * The main way this person controls the app, remembered between visits (Nielsen #7: flexibility and efficiency of use;
 * WCAG adaptable): someone who always uses gestures or voice shouldn't have to switch them on every time.
 */
function InstallGuide({ canInstall }: { canInstall: boolean }) {
  const [device, choose] = useState(() => {
    if (/android/i.test(navigator.userAgent)) return 'Android'
    if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) return 'iPhone'
    return 'Desktop'
  })
  const installed = window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone
  const steps = device === 'Android'
    ? ['Open the site in Chrome and tap the three-dot menu.', 'Choose Install and create shortcut, then Install. Some versions show Add to Home screen.']
    : device === 'iPhone'
      ? ['Open the site in Safari and tap Share.', 'Choose Add to Home Screen. Turn on Open as Web App if available, then tap Add.']
      : ['Open the site in Chrome or Edge.', 'Use the install icon in the address bar or choose Install app from the browser menu.']
  return (
    <div className="mt-3 max-w-prose text-sm">
      {installed ? <p className="font-medium">You opened PSX Briefing as an installed app.</p> : (
        <>
          <p className="text-muted">Add PSX Briefing to your home screen or desktop. Install before entering holdings if your browser keeps app data separate.</p>
          {canInstall && <Button size="lg" variant="primary" className="mt-3" onClick={() => void promptInstall()}>Install the app</Button>}
          <div role="group" aria-label="Installation instructions" className="mt-4 flex flex-wrap gap-1">
            {['Android', 'iPhone', 'Desktop'].map(label => (
              <Button key={label} aria-pressed={device === label} variant={device === label ? 'primary' : 'secondary'}
                className="px-3" onClick={() => choose(label)}>{label}</Button>
            ))}
          </div>
          <ol aria-live="polite" data-testid="install-hint" className="mt-3 list-decimal space-y-2 rounded-xl bg-surface-muted p-4 pl-8">
            {steps.map(step => <li key={step}>{step}</li>)}
          </ol>
        </>
      )}
      <p className="mt-3 text-xs text-muted">You need a connection to load your portfolio and current prices.</p>
    </div>
  )
}

function LearningCard() {
  const profile = useLearning()
  const notify = useToast()
  const { player, state } = useBriefing()
  const { settings, set } = useAppSettings()
  const input = preference(profile?.input)
  const topic = preference(profile?.topic)
  const time = preference(profile?.time)
  const insight = preference(profile?.insight)
  const duration = preference(profile?.duration)
  const change = (enabled: boolean) => {
    if (!setLearning(enabled)) notify('Unable to update browser storage.')
    else notify(!enabled ? 'Learning off. History cleared.' : profile ? 'Learning history cleared.' : 'Learning enabled.')
  }
  const rows = [
    ['Frequent question', topic && `${SUGGESTED_QUESTIONS[topics.indexOf(topic)].label} (asked ${countOf(profile?.topic, topic)} of the last ${profile?.topic?.length ?? 0} times)`],
    ['Ask input', input === 'chip' ? 'Question buttons' : input === 'typed' ? 'Keyboard' : input === 'voice' ? 'Voice' : null],
    ['Often opened', insight && categories[insight as keyof typeof categories]],
    ['Briefing time', time && `Usually in the ${time}`],
    ['Playback', duration === 'early' ? 'Often stopped early' : duration === 'complete' ? 'Usually finished' : null],
  ]
  return (
    <Card aria-labelledby="learning-title">
      <CardTitle id="learning-title">Personalization</CardTitle>
      <p className="mt-2 max-w-prose text-sm text-muted">Learn from Ask, opened alerts and briefing habits on this browser. Anyone using it can see these preferences. No question text or audio is saved. Stock symbols are saved only if you also turn on Stock focus below.</p>
      <Button className="mt-4 min-h-11" onClick={() => change(!profile)}>{profile ? 'Turn off and clear history' : 'Enable learning'}</Button>
      {profile && (
        <div className="mt-4 space-y-3 border-t border-border pt-4 text-sm">
          <h3 className="font-semibold">What the app has learned</h3>
          <p className="max-w-prose text-muted">A pattern needs at least three matches and a majority of the last ten actions in its group. Frequent questions appear first. Opened topics break ties between equally ranked alerts. Home can suggest your usual briefing time.</p>
          <dl className="divide-y divide-border rounded-xl bg-surface-muted px-4">
            {rows.map(([label, value]) => (
              <div key={label} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3">
                <dt className="text-muted">{label}</dt><dd className="font-medium">{value || 'Still learning'}</dd>
              </div>
            ))}
          </dl>
          {input === 'voice' && settings.inputMode === 'standard' && (
            <div>You often use voice. Voice mode starts listening when Ask opens.
              <Button className="mt-2 block min-h-11" onClick={() => set({ inputMode: 'voice' })}>Use voice mode</Button>
            </div>
          )}
          {duration === 'early' && state.settings.length !== 'short' && (
            <Button className="min-h-11" onClick={() => player.setLength('short')}>Use short briefings</Button>
          )}
          <Button className="min-h-11" onClick={() => change(true)}>Reset learned preferences</Button>
        </div>
      )}
      <StockFocus />
    </Card>
  )
}

/** Stock focus: a separate opt-in, because it stores which stock symbols were opened (PLAN 5b: user control). */
function StockFocus() {
  const visits = useStockVisits()
  const notify = useToast()
  const frequent = frequentStocks(visits ?? [])
  const change = (enabled: boolean) => {
    if (!setStockFocus(enabled)) notify('Unable to update browser storage.')
    else notify(!enabled ? 'Stock focus off. Stock history cleared.' : visits ? 'Stock history cleared.' : 'Stock focus enabled.')
  }
  return (
    <div className="mt-5 space-y-3 border-t border-border pt-4 text-sm" data-testid="stock-focus">
      <h3 className="font-semibold">Stock focus</h3>
      <p className="max-w-prose text-muted">
        Remember the symbols of the last {STOCK_VISITS_KEPT} stock pages you open, in this browser only, and list a stock on Home once you have
        opened it {STOCK_MIN_VISITS} times. Only symbols are saved, never prices, holdings or amounts. It shows what you look at, not what to buy or sell.
      </p>
      <Button className="min-h-11" onClick={() => change(!visits)}>{visits ? 'Turn off and clear stock history' : 'Enable stock focus'}</Button>
      {visits && (
        <>
          <dl className="divide-y divide-border rounded-xl bg-surface-muted px-4">
            {frequent.length === 0 ? (
              <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3">
                <dt className="text-muted">Frequently viewed</dt>
                <dd className="font-medium">Still learning ({visits.length} {visits.length === 1 ? 'visit' : 'visits'} recorded)</dd>
              </div>
            ) : frequent.map(({ symbol, count }) => (
              <div key={symbol} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3">
                <dt className="text-muted">{symbol}</dt>
                <dd className="font-medium">{count} of the last {visits.length} visits</dd>
              </div>
            ))}
          </dl>
          <Button className="min-h-11" onClick={() => change(true)}>Reset stock history</Button>
        </>
      )}
    </div>
  )
}

function InputModeCard() {
  const { settings: app, set: setApp } = useAppSettings()
  const gestures = useGestures()
  const choose = (mode: InputMode) => {
    setApp({ inputMode: mode })
    // Choosing a camera mode starts the camera now too, so the choice shows its effect straight away.
    if (gesturesOnStart(mode) && (gestures.status === 'off' || gestures.status === 'denied' || gestures.status === 'error')) gestures.start()
  }
  return (
    <Card aria-labelledby="input-title">
      <CardTitle id="input-title">How you use the app</CardTitle>
      <p className="mt-2 max-w-prose text-sm text-muted">
        Pick the way you mostly control the app and it is ready that way every time you open it. Every other way keeps working.
      </p>
      <Choice id="input-mode-label" label="Start-up mode" value={app.inputMode} onChange={choose} columns="sm:grid-cols-2" options={INPUT_MODES} />
      <ul className="mt-3 max-w-prose list-disc space-y-1 pl-5 text-xs text-muted" data-testid="input-mode-notes">
        <li>Ask opens with the Ask button, the A key or the point-up gesture outside Portfolio. Browsers don&rsquo;t let a page listen all the time, so voice starts when Ask opens, never in the background.</li>
        <li>When the camera is on, the header always shows it, with a Stop button. Stopping it lasts until your next visit.</li>
      </ul>
    </Card>
  )
}

function DataStatus() {
  const { health } = useAppContext()
  if (health.phase !== 'ready') return <p className="mt-3 text-sm text-muted">Data status is unavailable while the data service is offline.</p>
  const jobs = Object.entries(health.health.jobs)
  if (jobs.length === 0) return <p className="mt-3 text-sm text-muted">Nothing has been fetched yet.</p>
  return (
    <ul className="mt-3 divide-y divide-border">
      {jobs.map(([name, job]) => (
        <li key={name} className="flex items-start gap-3 py-3">
          {job.last_ok ? (
            <CircleCheck aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-gain" />
          ) : (
            <CircleAlert aria-hidden="true" size={20} className="mt-0.5 shrink-0 text-loss" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold">
              {JOB_LABELS[name] ?? name}: <span className="font-medium">{job.last_ok ? 'OK' : 'Needs attention'}</span>
            </p>
            <p className="text-xs text-muted">{job.message}</p>
            {job.last_success && <p className="num text-xs text-muted">Last success {formatUtcAsPkt(job.last_success)}</p>}
          </div>
        </li>
      ))}
    </ul>
  )
}

function Choice<T extends string | number>({ label, hint, value, options, onChange, id, columns = 'sm:grid-cols-3' }: {
  label: string
  hint?: string
  value: T
  options: { value: T; label: string; hint?: string }[]
  onChange: (v: T) => void
  id: string
  columns?: string
}) {
  return (
    <div className="mt-5 first:mt-4">
      <p id={id} className="mb-1.5 text-sm font-semibold">{label}</p>
      {hint && <p className="mb-2 max-w-prose text-sm text-muted">{hint}</p>}
      <div role="group" aria-labelledby={id} className={cn('grid gap-2', columns)}>
        {options.map((o) => (
          <Button
            key={String(o.value)}
            size="lg"
            aria-pressed={value === o.value}
            onClick={() => onChange(o.value)}
            className={cn('h-auto justify-between gap-2 py-2', value === o.value && 'border-accent ring-2 ring-accent')}
          >
            <span className="flex flex-col items-start text-left">
              {o.label}
              {o.hint && <span className="text-xs font-normal text-muted">{o.hint}</span>}
            </span>
            {value === o.value && <Check aria-hidden="true" size={16} className="shrink-0" />}
          </Button>
        ))}
      </div>
    </div>
  )
}

export default function Settings() {
  const { theme, shortcuts } = useAppContext()
  const { speakAnswers, setSpeakAnswers } = useAsk()
  const { player } = useBriefing()
  const { settings: app, set: setApp, reset: resetApp } = useAppSettings()
  const notify = useToast()
  const [confirmReset, setConfirmReset] = useState(false)
  const pwa = useSyncExternalStore(subscribePwa, getPwaState)
  const { pref, set } = theme

  const resetAll = () => {
    setLearning(false)
    resetApp()
    theme.set('system')
    shortcuts.set(true)
    setSpeakAnswers(true)
    player.setRate(1)
    player.setVoice(null)
    player.setLength('standard')
    setConfirmReset(false)
    notify('Settings are back to their defaults.')
  }
  return (
    <>
      <PageHeader title="Settings">You are in control of how the app looks, sounds and how much it tells you.</PageHeader>
      <Stagger className="grid gap-4">
        <StaggerItem>
          <Card aria-labelledby="theme-title">
            <CardTitle id="theme-title">Appearance</CardTitle>
            <div role="group" aria-labelledby="theme-title" className="mt-4 grid gap-3 sm:grid-cols-3">
              {THEMES.map(({ value, label, icon: Icon }) => {
                const selected = pref === value
                return (
                  <Button
                    key={value}
                    size="lg"
                    aria-pressed={selected}
                    onClick={() => set(value)}
                    className={cn('justify-start', selected && 'border-accent ring-2 ring-accent')}
                  >
                    <Icon aria-hidden="true" size={20} className="shrink-0" />
                    {label}
                    {selected && <Check aria-hidden="true" size={18} className="ml-auto" />}
                  </Button>
                )
              })}
            </div>

            <Choice
              id="text-size-label"
              label="Text size"
              hint="Makes all text and controls larger. The layout adjusts to fit."
              value={app.textSize}
              onChange={(v) => setApp({ textSize: v })}
              options={TEXT_SIZES.map((v) => ({ value: v, label: `${v}%`, hint: v === 100 ? 'Standard' : v === 115 ? 'Larger' : 'Largest' }))}
            />
            <div className="mt-5">
              <Switch checked={app.contrast} onChange={(on) => setApp({ contrast: on })} data-testid="contrast-switch">
                <span className="text-left">
                  High contrast {app.contrast ? 'on' : 'off'}
                  <span className="block text-xs font-normal text-muted">Stronger text and borders, for bright light</span>
                </span>
              </Switch>
            </div>
            <Choice
              id="motion-label"
              label="Motion"
              hint="Animations are short and never loop (the Expressive art's scenes are the one exception, and each can be paused). Choose reduced to remove them completely."
              value={app.motion}
              onChange={(v) => setApp({ motion: v })}
              columns="sm:grid-cols-2"
              options={[
                { value: 'device', label: 'Match my device', hint: 'Follows the system setting' },
                { value: 'reduced', label: 'Reduce motion', hint: 'No animation at all' },
              ]}
            />
            <Choice
              id="art-label"
              label="Art"
              hint="Pictures made of text characters in the app's quiet places: empty lists, the welcome, the end of the briefing. Never inside charts or numbers."
              value={app.art}
              onChange={(v) => setApp({ art: v })}
              options={[
                { value: 'off', label: 'Off', hint: 'Plain icons and text' },
                { value: 'calm', label: 'Calm', hint: 'Small still pictures' },
                { value: 'expressive', label: 'Expressive', hint: 'Animated scenes, each with Pause' },
              ]}
            />
            <div className="mt-5">
              <BackgroundPicker />
            </div>
            {app.art === 'expressive' && (
              <Choice
                id="art-look-label"
                label="Characters"
                hint="Redraw the animated scenes in another set of characters."
                value={app.artLook}
                onChange={(v) => setApp({ artLook: v })}
                columns="grid-cols-2 sm:grid-cols-4"
                options={[
                  { value: 'original', label: 'Original' },
                  { value: 'dots', label: 'Dots' },
                  { value: 'ascii', label: 'Classic ASCII' },
                  { value: 'binary', label: 'Binary' },
                ]}
              />
            )}
          </Card>
        </StaggerItem>

        <StaggerItem>
          <LearningCard />
        </StaggerItem>
        <StaggerItem>
          <InputModeCard />
        </StaggerItem>

        <StaggerItem>
          <GestureSettingsCard />
        </StaggerItem>

        <StaggerItem>
          <BriefingSettingsCard />
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="ask-title">
            <CardTitle id="ask-title">Questions and answers</CardTitle>
            <p className="mt-2 text-sm text-muted">
              Answers to your questions are always shown as text. Switch the voice off if you only want to read them. It uses the same voice and
              speed as the briefing.
            </p>
            <div className="mt-4">
              <Button size="lg" role="switch" aria-checked={speakAnswers} onClick={() => setSpeakAnswers(!speakAnswers)} className="justify-between gap-4">
                {speakAnswers ? <Volume2 aria-hidden="true" size={20} /> : <VolumeX aria-hidden="true" size={20} />}
                Spoken answers {speakAnswers ? 'on' : 'off'}
                <span aria-hidden="true" className={cn('flex h-6 w-11 items-center rounded-full p-0.5 transition-colors', speakAnswers ? 'bg-accent' : 'bg-muted')}>
                  <span className={cn('size-5 rounded-full bg-surface shadow transition-transform', speakAnswers && 'translate-x-5')} />
                </span>
              </Button>
            </div>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="keys-title">
            <CardTitle id="keys-title">Keyboard shortcuts</CardTitle>
            <p className="mt-2 text-sm text-muted">
              Single keys such as <kbd className="rounded border border-border px-1.5">B</kbd> for the briefing. Switch them off if they get in
              the way of voice control or other assistive tools.
            </p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <Button size="lg" role="switch" aria-checked={shortcuts.enabled} onClick={() => shortcuts.set(!shortcuts.enabled)} className="justify-between gap-4">
                Shortcuts {shortcuts.enabled ? 'on' : 'off'}
                <span aria-hidden="true" className={cn('flex h-6 w-11 items-center rounded-full p-0.5 transition-colors', shortcuts.enabled ? 'bg-accent' : 'bg-muted')}>
                  <span className={cn('size-5 rounded-full bg-surface shadow transition-transform', shortcuts.enabled && 'translate-x-5')} />
                </span>
              </Button>
              <Button size="lg" onClick={shortcuts.showHelp}>
                <Keyboard aria-hidden="true" size={20} />
                Show the list
              </Button>
            </div>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="attention-title">
            <CardTitle id="attention-title">What needs attention</CardTitle>
            <p className="mt-2 max-w-prose text-sm text-muted">
              How easily the app calls a move unusual. A higher sensitivity points out smaller moves. It applies to Home, the briefing and your questions.
            </p>
            <Choice
              id="sens-label"
              label="Sensitivity"
              value={app.sensitivity}
              onChange={(v) => setApp({ sensitivity: v })}
              options={SENSITIVITIES.map((o) => ({ value: o.value, label: o.label, hint: o.hint }))}
            />
            <p className="mt-3 max-w-prose text-xs text-muted" data-testid="sens-note">
              How it works: each stock's move is compared with its typical daily move over about 60 earlier trading days of saved prices. A stock with less
              saved history is not checked yet, and Home lists which checks are waiting.
            </p>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="charts-title">
            <CardTitle id="charts-title">Charts and sound</CardTitle>
            <Choice
              id="chart-style-label"
              label="Stock chart style"
              hint="Candlesticks need saved open, high and low prices. Where those are missing the chart says so and shows a line."
              value={app.chartStyle}
              onChange={(v) => setApp({ chartStyle: v })}
              columns="sm:grid-cols-2"
              options={[
                { value: 'line', label: 'Simple line', hint: 'The stock next to the KSE-100' },
                { value: 'candles', label: 'Candlestick', hint: 'Open, high, low and close of each day' },
              ]}
            />
            <div className="mt-5">
              <Switch checked={app.sonify} onChange={(on) => setApp({ sonify: on })} data-testid="sonify-switch">
                <span className="text-left">
                  Hear trend {app.sonify ? 'on' : 'off'}
                  <span className="block text-xs font-normal text-muted">A button on stock charts that plays the trend as a tone. It never plays by itself.</span>
                </span>
              </Switch>
            </div>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="reset-title">
            <CardTitle id="reset-title">Reset</CardTitle>
            <p className="mt-2 max-w-prose text-sm text-muted">Put every setting on this page back to its default. Your holdings are not touched.</p>
            <Button size="lg" className="mt-4" onClick={() => setConfirmReset(true)} data-testid="reset-settings">
              <RotateCcw aria-hidden="true" size={20} />
              Reset settings
            </Button>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="install-title">
            <CardTitle id="install-title">Install on this device</CardTitle>
            <InstallGuide canInstall={pwa.canInstall} />
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="study-title">
            <CardTitle id="study-title">Usability study</CardTitle>
            <p className="mt-2 max-w-prose text-sm text-muted">
              For researchers: run a short study of this app with a participant. It is off until you start a session, records only which
              controls were used and when (never holdings, amounts or what you say or type), and keeps everything in this browser.
            </p>
            <Button asChild size="lg" className="mt-4">
              <Link to="/study" data-testid="open-study">
                <ClipboardList aria-hidden="true" size={20} />
                Open study mode
              </Link>
            </Button>
          </Card>
        </StaggerItem>

        <StaggerItem>
          <Card aria-labelledby="data-title">
            <CardTitle id="data-title">Where the data comes from</CardTitle>
            <p className="mt-2 text-sm text-muted">
              Prices and company details are read from the public Pakistan Stock Exchange data portal in the background. This is what the app
              last managed to fetch.
            </p>
            <DataStatus />
          </Card>
        </StaggerItem>
      </Stagger>
      <Dialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Reset all settings?"
        description="Theme, text size, contrast, motion, art, start-up mode, voice, sensitivity, chart style and sound go back to their defaults. Learning turns off and its history is cleared. Your holdings stay as they are."
      >
        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button size="lg" onClick={() => setConfirmReset(false)}>Keep my settings</Button>
          <Button size="lg" variant="primary" onClick={resetAll} data-testid="confirm-reset">Reset settings</Button>
        </div>
      </Dialog>
    </>
  )
}
