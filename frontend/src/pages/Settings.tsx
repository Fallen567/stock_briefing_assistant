import { Check, CircleAlert, CircleCheck, Keyboard, Monitor, Moon, Sun, Volume2, VolumeX, type LucideIcon } from 'lucide-react'
import { useAppContext } from '@/components/AppShell'
import { useAsk } from '@/components/ask/AskProvider'
import { BriefingSettingsCard } from '@/components/briefing/BriefingSettingsCard'
import { PageHeader } from '@/components/PageHeader'
import { Stagger, StaggerItem } from '@/components/Stagger'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import type { ThemePref } from '@/hooks/useTheme'
import { formatUtcAsPkt } from '@/lib/format'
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
  backfill_history: 'Price history',
  refresh_profiles: 'Company details',
  after_close: 'End-of-day update',
  refresh_news: 'News',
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

export default function Settings() {
  const { theme, shortcuts } = useAppContext()
  const { speakAnswers, setSpeakAnswers } = useAsk()
  const { pref, set } = theme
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
          </Card>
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
          <Card aria-labelledby="later-title">
            <CardTitle id="later-title">Coming later</CardTitle>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted">
              <li>How sensitive &ldquo;needs attention&rdquo; is: Low, Normal or High</li>
              <li>High-contrast mode</li>
            </ul>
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
    </>
  )
}
