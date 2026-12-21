import { motion } from 'motion/react'
import { Accessibility, ArrowRight, AudioLines, Hand, Lightbulb, Lock, MessageCircleQuestion, Moon, Sun } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { AsciiArt } from '@/components/ascii/AsciiArt'
import { MagicArt } from '@/components/ascii/MagicArt'
import { Delta } from '@/components/Delta'
import { Disclaimer } from '@/components/Disclaimer'
import { Button } from '@/components/ui/button'
import { useAppSettings } from '@/hooks/useAppSettings'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useResource } from '@/hooks/useResource'
import { useTheme } from '@/hooks/useTheme'
import { getMarket } from '@/lib/api'
import { LETTERING } from '@/lib/ascii/lettering'
import { SUGGESTED_QUESTIONS } from '@/lib/askSettings'
import { introSeen } from '@/lib/briefingSettings'
import { formatDay } from '@/lib/format'
import { GESTURE_GUIDE } from '@/lib/gestures/guide'
import { DURATION, EASE } from '@/lib/motion'
import { markWelcomePassed } from '@/lib/profile'

/**
 * The front door (PLAN phase A): what the app is, before the dashboard. Shown to first-time visitors and from
 * "About this app"; returning users go straight to their dashboard (efficiency of use: never a forced detour).
 * Honest by design: the only numbers on it are today's real KSE-100 figures from the app's own saved data, and every
 * feature shown is a real one. Motion: one gentle reveal per section on first scroll; none with reduced motion.
 */

function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduced = useReducedMotion()
  return (
    <motion.div
      className={className}
      initial={reduced ? false : { opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-60px' }}
      transition={{ duration: DURATION.slow, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  )
}

function LiveStrip() {
  const market = useResource(getMarket)
  const st = market.data?.state
  if (market.error || (market.data && !st?.available)) {
    return <p className="text-sm text-muted" data-testid="welcome-live">Today&rsquo;s market figures appear here once the app&rsquo;s data service has saved them.</p>
  }
  if (!st || st.change_pct == null) return <p className="h-6 text-sm text-muted" data-testid="welcome-live" aria-busy="true" />
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-sm" data-testid="welcome-live">
      <span className="font-semibold">KSE-100{market.data?.session_date ? `, ${formatDay(market.data.session_date)}` : ''}</span>
      <Delta value={st.change_pct} />
      {st.advancers != null && st.decliners != null && (
        <span className="text-muted">
          {st.advancers} of {st.count} stocks rose, {st.decliners} fell
        </span>
      )}
      <span className="text-xs text-muted">(saved PSX data, real numbers)</span>
    </p>
  )
}

function Feature({ icon: Icon, title, children, delay }: { icon: typeof Lock; title: string; children: ReactNode; delay: number }) {
  return (
    <Reveal delay={delay} className="h-full">
      <div className="group h-full rounded-card border border-border bg-surface p-6 shadow-sm transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md motion-reduce:transition-none motion-reduce:hover:translate-y-0">
        <span className="mb-4 grid size-11 place-items-center rounded-xl bg-accent/10 text-accent">
          <Icon aria-hidden="true" size={22} />
        </span>
        <h3 className="text-lg font-semibold">{title}</h3>
        <div className="mt-2 text-sm text-muted">{children}</div>
      </div>
    </Reveal>
  )
}

export default function Welcome() {
  const navigate = useNavigate()
  const { state } = useLocation() as { state: { from?: string } | null }
  const theme = useTheme()
  const reduced = useReducedMotion()
  const art = useAppSettings().settings.art
  const returning = introSeen()

  useEffect(() => {
    document.title = 'PSX Briefing: your portfolio, explained'
  }, [])

  const enter = () => {
    markWelcomePassed()
    void navigate(state?.from && state.from !== '/welcome' ? state.from : '/')
  }
  const cta = returning ? 'Open my dashboard' : 'Get started'
  const dark = theme.pref === 'dark' || (theme.pref === 'system' && typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches)

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a href="#welcome-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-3 focus:text-accent-foreground">
        Skip to main content
      </a>
      <header className="sticky top-0 z-20 border-b border-border bg-background/80 backdrop-blur">
        <div className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 px-4 md:px-8">
          {art === 'off' ? (
            <span className="text-lg font-bold tracking-tight">PSX Briefing</span>
          ) : (
            <AsciiArt lines={LETTERING.wordmark.lines} label="PSX Briefing" tone="foreground" maxFontPx={10} className="max-w-[11rem]" />
          )}
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="md" onClick={() => theme.set(dark ? 'light' : 'dark')} aria-label={dark ? 'Use the light theme' : 'Use the dark theme'}>
              {dark ? <Sun aria-hidden="true" size={18} /> : <Moon aria-hidden="true" size={18} />}
              <span className="hidden sm:inline">{dark ? 'Light' : 'Dark'}</span>
            </Button>
            <Button variant="primary" size="md" onClick={enter} data-testid="welcome-enter-top">
              {cta}
            </Button>
          </div>
        </div>
      </header>

      <main id="welcome-main" tabIndex={-1} className="outline-none">
        {/* Hero */}
        <section aria-labelledby="welcome-title" className="relative overflow-hidden">
          <div aria-hidden="true" className="welcome-mesh" />
          {/* the colour field fades into the page instead of stopping at a hard line */}
          <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-background" />
          <div className="relative mx-auto flex max-w-6xl flex-col items-center px-4 pb-16 pt-14 text-center md:px-8 md:pb-24 md:pt-20">
            <motion.p
              initial={reduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: DURATION.slow, ease: EASE }}
              className="mb-4 rounded-full border border-border bg-surface/80 px-3 py-1 text-xs font-semibold text-muted"
            >
              For Pakistan Stock Exchange investors
            </motion.p>
            <motion.h1
              id="welcome-title"
              initial={reduced ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: EASE, delay: 0.05 }}
              className="max-w-3xl text-balance text-4xl font-bold tracking-tight sm:text-5xl md:text-6xl"
            >
              Your portfolio, <span className="bg-gradient-to-r from-accent to-pink-500 bg-clip-text text-transparent">explained</span> in a minute.
            </motion.h1>
            <motion.p
              initial={reduced ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: EASE, delay: 0.12 }}
              className="mt-5 max-w-2xl text-balance text-base text-muted sm:text-lg"
            >
              Each day PSX Briefing turns your holdings into a short briefing you can read or listen to: how the market did, how your
              money did, why it moved, and anything unusual. Facts and context, never advice.
            </motion.p>
            <motion.div
              initial={reduced ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: EASE, delay: 0.2 }}
              className="mt-8 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row"
            >
              <Button variant="primary" size="xl" onClick={enter} className="w-full sm:w-auto" data-testid="welcome-enter">
                {cta}
                <ArrowRight aria-hidden="true" size={20} />
              </Button>
              <Button asChild size="xl" className="w-full sm:w-auto">
                <a href="#features">See what it does</a>
              </Button>
            </motion.div>
            <div className="mt-8">
              <LiveStrip />
            </div>
            {art !== 'off' && (
              <div className="mt-10 w-full max-w-3xl">
                <MagicArt piece="psx-constellation" maxHeight={190} maxFontPx={20} keepRows={18} className="w-full shadow-lg" testId="welcome-art" />
              </div>
            )}
          </div>
        </section>

        {/* Features */}
        <section id="features" aria-labelledby="features-title" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-16 md:px-8">
          <Reveal>
            <h2 id="features-title" className="text-center text-3xl font-bold tracking-tight sm:text-4xl">
              Six ways it helps
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-center text-muted">Every one of these is in the app today. Pick the ones that suit you; the rest stay out of the way.</p>
          </Reveal>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Feature icon={AudioLines} title="Listen to your day" delay={0}>
              A one-minute spoken briefing with a word-by-word transcript. Pause, skip or replay, at the speed you like. It never plays by
              itself.
            </Feature>
            <Feature icon={MessageCircleQuestion} title="Ask by voice or text" delay={0.05}>
              <p>Ask in plain words, spoken or typed, for example:</p>
              <ul className="mt-2 flex flex-wrap gap-2">
                {SUGGESTED_QUESTIONS.slice(0, 3).map((q) => (
                  <li key={q.q} className="rounded-full border border-border px-2.5 py-1 text-xs text-foreground">
                    &ldquo;{q.label}&rdquo;
                  </li>
                ))}
              </ul>
            </Feature>
            <Feature icon={Lightbulb} title="Know why it moved" delay={0.1}>
              Each move is split into the market&rsquo;s part, the sector&rsquo;s part and the company&rsquo;s own part, and unusual days are
              compared with each stock&rsquo;s own history.
            </Feature>
            <Feature icon={Hand} title="Hands-free with gestures" delay={0}>
              <p>Turn on the webcam and control the app with your hand:</p>
              <ul className="mt-2 space-y-1">
                {GESTURE_GUIDE.slice(0, 3).map((g) => (
                  <li key={g.gesture}>
                    <span className="font-semibold text-foreground">{g.gesture}</span>: {g.does}
                  </li>
                ))}
              </ul>
            </Feature>
            <Feature icon={Accessibility} title="Built for everyone" delay={0.05}>
              Works with a screen reader and the keyboard alone. Every chart has a table and a spoken summary; text size, high contrast and
              reduced motion are one tap away.
            </Feature>
            <Feature icon={Lock} title="Your data stays here" delay={0.1}>
              No account and no password: the app runs on your own computer. Hand tracking runs in your browser, and nothing you hold is sent
              anywhere.
            </Feature>
          </div>
        </section>

        {/* How it works */}
        <section aria-labelledby="how-title" className="border-y border-border bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-16 md:px-8">
            <Reveal>
              <h2 id="how-title" className="text-center text-3xl font-bold tracking-tight sm:text-4xl">
                Three steps
              </h2>
            </Reveal>
            <ol className="mt-10 grid gap-6 md:grid-cols-3">
              {[
                ['Add what you own', 'Type a symbol and the number of shares, or import a spreadsheet. Or try the sample portfolio.'],
                ['Hear today in a minute', 'Press Play briefing, or the B key. Read along, or open Home for the details.'],
                ['Ask about anything', 'A stock, a sector, the KSE-100 or a term such as P/E. Every answer gives its source.'],
              ].map(([t, d], i) => (
                <motion.li
                  key={t}
                  className="flex gap-4"
                  initial={reduced ? false : { opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: '-60px' }}
                  transition={{ duration: DURATION.slow, ease: EASE, delay: i * 0.06 }}
                >
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-base font-bold text-accent-foreground">{i + 1}</span>
                    <div>
                      <h3 className="font-semibold">{t}</h3>
                      <p className="mt-1 text-sm text-muted">{d}</p>
                    </div>
                </motion.li>
              ))}
            </ol>
          </div>
        </section>

        {/* Final call to action */}
        <section aria-labelledby="cta-title" className="mx-auto max-w-6xl px-4 py-16 text-center md:px-8">
          <Reveal>
            <h2 id="cta-title" className="text-3xl font-bold tracking-tight sm:text-4xl">
              {returning ? 'Welcome back.' : 'Make it yours.'}
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-muted">
              {returning
                ? 'Your dashboard is ready.'
                : 'A short setup: your name for the greeting, a look you like, and how you prefer to use the app. Everything can be changed later.'}
            </p>
            <Button variant="primary" size="xl" onClick={enter} className="mt-8" data-testid="welcome-enter-bottom">
              {cta}
              <ArrowRight aria-hidden="true" size={20} />
            </Button>
          </Reveal>
          <div className="text-left">
            <Disclaimer />
          </div>
        </section>
      </main>
    </div>
  )
}
