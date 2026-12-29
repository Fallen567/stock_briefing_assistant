import { ComfortButton } from './Comfort'
import { ChartNoAxesCombined, ChartPie, House, Info, Keyboard, Pause, Play, Search, Settings, Wallet, type LucideIcon } from 'lucide-react'
import { motion, MotionConfig } from 'motion/react'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { Backdrop } from '@/components/Backdrop'
import { useBackgroundMoving } from '@/hooks/useBackground'
import { ActionDock } from '@/components/ActionDock'
import { AskSheet } from '@/components/ask/AskSheet'
import { Brand } from './Brand'
import * as Popover from '@radix-ui/react-popover'
import { Sun, Moon } from 'lucide-react'
import { GestureIndicator } from '@/components/gestures/GestureIndicator'
import { useGesturesOptional } from '@/components/gestures/GestureProvider'
import { GestureRules } from '@/components/gestures/GestureRules'
import { FirstRunIntro } from '@/components/briefing/FirstRunIntro'
import { CommandPalette } from '@/components/CommandPalette'
import { Disclaimer } from '@/components/Disclaimer'
import { PwaNotices } from '@/components/PwaNotices'
import { RouteAnnouncer } from '@/components/RouteAnnouncer'
import { StudyBar } from '@/components/study/StudyBar'
import { StudyLogger } from '@/components/study/StudyLogger'
import { ShortcutsDialog } from '@/components/ShortcutsDialog'
import { StatusBar } from '@/components/StatusBar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useAppSettings } from '@/hooks/useAppSettings'
import { useOnline } from '@/hooks/useOnline'
import { useDockActions } from '@/hooks/useDockActions'
import { useHealth, type HealthState } from '@/hooks/useHealth'
import { useShortcutPref, useShortcuts } from '@/hooks/useShortcuts'
import { useTheme } from '@/hooks/useTheme'
import { DURATION, EASE } from '@/lib/motion'
import { cn } from '@/lib/utils'

/* Hick's law: four destinations, no more. Stock detail is a drill-in from the lists, not a tab. */
const NAV: { to: string; label: string; icon: LucideIcon }[] = [
  { to: '/', label: 'Home', icon: House },
  { to: '/portfolio', label: 'Portfolio', icon: ChartPie },
  { to: '/market', label: 'Market', icon: ChartNoAxesCombined },
  { to: '/holdings', label: 'Holdings', icon: Wallet },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export interface AppContext {
  health: HealthState
  theme: ReturnType<typeof useTheme>
  shortcuts: ReturnType<typeof useShortcutPref> & { showHelp: () => void }
  /** Opens the Ctrl+K search (pages, actions and stocks). */
  openSearch: () => void
}
// eslint-disable-next-line react-refresh/only-export-components
export const useAppContext = () => useOutletContext<AppContext>()

function SideNav({ showHelp }: { showHelp: () => void }) {
  return (
    <nav aria-label="Main" className="fixed inset-y-0 left-0 hidden w-60 flex-col gap-1 border-r border-border bg-surface p-4 md:flex">
      <div className="workspace-brand mb-6 px-3 pt-2">
        <Brand/>
      </div>
      {NAV.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          className={({ isActive }) =>
            cn(
              'flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-150 hover:bg-surface-muted',
              isActive && 'bg-surface-muted font-semibold ring-1 ring-border',
            )
          }
        >
          <Icon aria-hidden="true" size={20} />
          {label}
        </NavLink>
      ))}
      <BackgroundPause />
      <Button asChild variant="ghost" className="justify-start gap-2 px-2 font-medium text-muted">
        <Link to="/welcome" data-testid="about-link">
          <Info aria-hidden="true" size={20} className="shrink-0" />
          About this app
        </Link>
      </Button>
      <Button variant="ghost" className="justify-start gap-2 px-2 font-medium text-muted" onClick={showHelp}>
        <Keyboard aria-hidden="true" size={20} className="shrink-0" />
        <span className="whitespace-nowrap">Keyboard shortcuts</span>
        <kbd aria-hidden="true" className="ml-auto rounded-md border border-border px-1.5 text-xs">?</kbd>
      </Button>
    </nav>
  )
}

/** WCAG 2.2.2: a moving background can always be paused, right where it is seen. Shown only while it moves (or is paused). */
function BackgroundPause() {
  const { settings, set } = useAppSettings()
  const moving = useBackgroundMoving()
  const animatable = settings.background !== 'none' && settings.background !== 'photo'
  if (!animatable || (!moving && settings.backgroundMotion)) return <span className="mt-auto" />
  return (
    <Button
      variant="ghost"
      className="mt-auto justify-start gap-2 px-2 font-medium text-muted"
      aria-pressed={!settings.backgroundMotion}
      onClick={() => set({ backgroundMotion: !settings.backgroundMotion })}
      data-testid="background-pause"
    >
      {settings.backgroundMotion ? <Pause aria-hidden="true" size={20} className="shrink-0" /> : <Play aria-hidden="true" size={20} className="shrink-0" />}
      {settings.backgroundMotion ? 'Pause background' : 'Play background'}
    </Button>
  )
}

/* Jakob's law: phones get the bottom tab bar every banking/finance app uses. */
function TabBar() {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 grid h-16 grid-cols-5 border-t border-border bg-surface md:hidden">
      {NAV.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          className={({ isActive }) =>
            cn('flex flex-col items-center justify-center gap-0.5 text-xs font-medium text-muted', isActive && 'font-semibold text-foreground')
          }
        >
          {({ isActive }) => (
            <>
              <Icon aria-hidden="true" size={22} strokeWidth={isActive ? 2.6 : 2} />
              {label}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

/** What happened, why, how to fix it (cognitive ergonomics: clear error messages). */
function ConnectionNotice({ state, retry }: { state: HealthState; retry: () => void }) {
  if (state.phase === 'error') {
    return (
      <Card role="alert" className="mb-6 border-error">
        <h2 className="font-semibold">Can&rsquo;t reach the data service</h2>
        <p className="mt-1 text-sm text-muted">
          Check your connection and try again. If you run the app locally, start the service with{' '}
          <code className="rounded bg-surface-muted px-1.5 py-0.5 text-xs">python -m uvicorn app.main:app</code> in the backend folder.
        </p>
        <Button className="mt-3" onClick={retry}>
          Try again
        </Button>
      </Card>
    )
  }
  if (state.phase === 'ready' && state.health.status === 'empty') {
    return (
      <Card role="status" className="mb-6">
        <h2 className="font-semibold">Market data unavailable</h2>
        <p className="mt-1 text-sm text-muted">No quotes have been saved yet. Prices and comparisons will appear when market data is available.</p>
      </Card>
    )
  }
  return null
}

export function AppShell() {
  const { state, retry } = useHealth()
  const theme = useTheme() // lives here so "match device" follows the device on every page
  const { enabled, set } = useShortcutPref()
  const [helpOpen, setHelpOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const { play, ask } = useDockActions()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const reduced = useReducedMotion()
  const { settings } = useAppSettings()
  const online = useOnline()
  const dark = theme.dark
  const camera = useGesturesOptional()?.status
  const cameraOn = camera === 'on' || camera === 'starting'
  const header = useRef<HTMLElement>(null)

  // Publish the sticky header's real height so a focused item that scrolls into view is never hidden under it
  // (WCAG 2.4.11 Focus Not Obscured); the study bar can make the header taller.
  useEffect(() => {
    const el = header.current
    if (!el) return
    const root = document.documentElement
    const publish = () => root.style.setProperty('--header-h', `${Math.ceil(el.getBoundingClientRect().height)}px`)
    publish()
    const ro = new ResizeObserver(publish)
    ro.observe(el)
    return () => {
      ro.disconnect()
      root.style.removeProperty('--header-h')
    }
  }, [])

  const bindings = useMemo(
    () => ({
      '?': () => setHelpOpen(true),
      b: play,
      a: ask,
      '/': () => void navigate('/holdings', { state: { add: true } }),
      'g h': () => void navigate('/'),
      'g p': () => void navigate('/portfolio'),
      'g o': () => void navigate('/holdings'),
      'g s': () => void navigate('/settings'),
    }),
    [play, ask, navigate],
  )
  useShortcuts(bindings, enabled)
  // Ctrl+K (Cmd+K on a Mac) opens the command palette. It follows the same on/off setting as the single-key
  // shortcuts; the Search button in the header always works.
  useEffect(() => {
    if (!enabled) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  const context: AppContext = { health: state, theme, shortcuts: { enabled, set, showHelp: () => setHelpOpen(true) }, openSearch: () => setPaletteOpen(true) }

  return (
    <MotionConfig transition={settings.motion === 'off' || !settings.transitions ? { duration: 0 } : undefined} reducedMotion={reduced ? 'always' : 'never'}>
      <div className="min-h-dvh md:pl-60">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-3 focus:text-accent-foreground"
        >
          Skip to main content
        </a>
        {settings.showBackground && settings.motion !== 'off' && settings.ambient && <Backdrop />}
        <SideNav showHelp={() => setHelpOpen(true)} />
        <header ref={header} className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur">
          <div className="market-tools" data-camera={cameraOn}>
            <div className="status-wide"><StatusBar state={state}/></div>
            <Popover.Root>
              <Popover.Trigger className="status-short" title="Show data timestamp">
                {state.phase === 'ready' ? state.health.status === 'stale' ? 'Delayed' : state.health.market_open ? 'Market open' : 'Market closed' : state.phase === 'error' ? 'Offline' : 'Loading'}
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content aria-label="Market status" align="start" sideOffset={8} collisionPadding={12} className="z-50 max-w-[90vw] rounded-xl border border-border bg-surface p-4 shadow-card">
                  <StatusBar state={state}/>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
            <ComfortButton />
            <GestureIndicator />
            <Button size="icon" variant="ghost" aria-label={dark ? 'Use light theme' : 'Use dark theme'} onClick={()=>theme.set(dark ? 'light' : 'dark')}>
              {dark ? <Sun size={18} aria-hidden/> : <Moon size={18} aria-hidden/>}
            </Button>
            <Button className="search-trigger" aria-label="Search" aria-keyshortcuts={enabled ? "Control+k Meta+k" : undefined} size="md" onClick={() => setPaletteOpen(true)} aria-haspopup="dialog">
              <Search aria-hidden="true" size={18} />
              <span aria-hidden="true">Search</span>
              {enabled && <kbd aria-hidden="true" className="hidden rounded-md border border-border px-1.5 text-xs text-muted sm:inline"></kbd>}
            </Button>
          </div>
          <StudyBar />
        </header>
        <GestureRules />
        {/* Bottom padding keeps the last card clear of the dock + tab bar. */}
        <main id="main" tabIndex={-1} className="mx-auto max-w-5xl px-4 pt-6 outline-none md:px-8 pb-[calc(var(--dock-h,5.5rem)+6rem)] md:pb-[calc(var(--dock-h,5.5rem)+3rem)]">
          <PwaNotices />
          {/* Offline has its own notice (above): "start the data service" would be the wrong advice then. */}
          {online && <ConnectionNotice state={state} retry={retry} />}
          {/* Page change: 200 ms fade and 8 px rise (Norman: feedback, you can see where you went). */}
          {/* min-h-dvh: the page area is always at least one screen tall, so the disclaimer below it starts off screen. When a lazy page or
              its data arrives and the content grows, nothing visible gets pushed (no layout shift), and short pages still end at the fold. */}
          <motion.div
            className="min-h-dvh workspace-page" data-page={pathname.split('/')[1] || 'home'}
            key={pathname}
            initial={reduced || !settings.transitions ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: DURATION.base, ease: EASE }}
          >
            <Outlet context={context} />
          </motion.div>
          <Disclaimer />
        </main>
        <ActionDock />
        <TabBar />
        <RouteAnnouncer />
        <StudyLogger />
        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} onPlay={play} onShowShortcuts={() => setHelpOpen(true)} />
        <AskSheet />
        <ShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} enabled={enabled} />
        <FirstRunIntro theme={theme} />
      </div>
    </MotionConfig>
  )
}
