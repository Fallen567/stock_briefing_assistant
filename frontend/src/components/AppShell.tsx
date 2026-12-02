import { ChartPie, House, Keyboard, Settings, Wallet, type LucideIcon } from 'lucide-react'
import { motion, MotionConfig, useReducedMotion } from 'motion/react'
import { useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate, useOutletContext } from 'react-router-dom'
import { ActionDock } from '@/components/ActionDock'
import { FirstRunIntro } from '@/components/briefing/FirstRunIntro'
import { Disclaimer } from '@/components/Disclaimer'
import { ShortcutsDialog } from '@/components/ShortcutsDialog'
import { StatusBar } from '@/components/StatusBar'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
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
  { to: '/holdings', label: 'Holdings', icon: Wallet },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export interface AppContext {
  health: HealthState
  theme: ReturnType<typeof useTheme>
  shortcuts: ReturnType<typeof useShortcutPref> & { showHelp: () => void }
}
// eslint-disable-next-line react-refresh/only-export-components
export const useAppContext = () => useOutletContext<AppContext>()

function SideNav({ showHelp }: { showHelp: () => void }) {
  return (
    <nav aria-label="Main" className="fixed inset-y-0 left-0 hidden w-60 flex-col gap-1 border-r border-border bg-surface p-4 md:flex">
      <div className="mb-6 px-3 pt-2 text-lg font-bold tracking-tight">PSX Briefing</div>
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
      <Button variant="ghost" className="mt-auto justify-start gap-2 px-2 font-medium text-muted" onClick={showHelp}>
        <Keyboard aria-hidden="true" size={20} className="shrink-0" />
        <span className="whitespace-nowrap">Keyboard shortcuts</span>
        <kbd aria-hidden="true" className="ml-auto rounded-md border border-border px-1.5 text-xs">?</kbd>
      </Button>
    </nav>
  )
}

/* Jakob's law: phones get the bottom tab bar every banking/finance app uses. */
function TabBar() {
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 grid h-16 grid-cols-4 border-t border-border bg-surface md:hidden">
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
          This app reads its numbers from a small service on your computer, and it isn&rsquo;t answering. To start it, run{' '}
          <code className="rounded bg-surface-muted px-1.5 py-0.5 text-xs">python -m uvicorn app.main:app</code> in the backend folder, then try again.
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
        <h2 className="font-semibold">Loading market data for the first time</h2>
        <p className="mt-1 text-sm text-muted">This takes about a minute. The page will fill in by itself.</p>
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
  const { play, ask } = useDockActions()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const reduced = useReducedMotion()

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
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  const context: AppContext = { health: state, theme, shortcuts: { enabled, set, showHelp: () => setHelpOpen(true) } }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh md:pl-60">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-3 focus:text-accent-foreground"
        >
          Skip to main content
        </a>
        <SideNav showHelp={() => setHelpOpen(true)} />
        <header className="sticky top-0 z-20 flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-border bg-background/85 px-4 py-2 backdrop-blur md:justify-end md:px-8">
          <span className="text-base font-bold tracking-tight md:hidden">PSX Briefing</span>
          <StatusBar state={state} />
        </header>
        {/* Bottom padding keeps the last card clear of the dock + tab bar. */}
        <main id="main" tabIndex={-1} className="mx-auto max-w-5xl px-4 pt-6 outline-none md:px-8 pb-[calc(var(--dock-h,5.5rem)+6rem)] md:pb-[calc(var(--dock-h,5.5rem)+3rem)]">
          <ConnectionNotice state={state} retry={retry} />
          {/* Page change: 200 ms fade and 8 px rise (Norman: feedback, you can see where you went). */}
          <motion.div
            key={pathname}
            initial={reduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: DURATION.base, ease: EASE }}
          >
            <Outlet context={context} />
          </motion.div>
          <Disclaimer />
        </main>
        <ActionDock />
        <TabBar />
        <ShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} enabled={enabled} />
        <FirstRunIntro theme={theme} />
      </div>
    </MotionConfig>
  )
}
