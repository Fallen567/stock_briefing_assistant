import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { introSeen } from '@/lib/briefingSettings'
import { welcomePassed } from '@/lib/profile'

/**
 * First visit: show the landing page (/welcome) before the dashboard, and come back to the page that was asked for
 * afterwards. Anyone who has set the app up, or passed the landing page in this tab, goes straight in.
 */
export function RequireWelcome({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation()
  if (!introSeen() && !welcomePassed()) return <Navigate to="/welcome" replace state={{ from: pathname + search }} />
  return <>{children}</>
}
