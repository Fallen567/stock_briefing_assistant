import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from '@/components/AppShell'
import { AskProvider } from '@/components/ask/AskProvider'
import { BriefingProvider } from '@/components/briefing/BriefingProvider'
import { GestureProvider } from '@/components/gestures/GestureProvider'
import { RequireWelcome } from '@/components/RequireWelcome'
import { ToastProvider } from '@/components/Toast'
import { Skeleton } from '@/components/ui/skeleton'
import Holdings from '@/pages/Holdings'
import Home from '@/pages/Home'
import NotFound from '@/pages/NotFound'
import Settings from '@/pages/Settings'

// The treemap's chart library is only needed on this page, so it is fetched when the page is first opened.
const Market = lazy(() => import('@/pages/Market'))
const Portfolio = lazy(() => import('@/pages/Portfolio'))
const StockDetail = lazy(() => import('@/pages/StockDetail'))
// Study mode is a researcher's tool: it loads only when someone opens it from Settings.
const Study = lazy(() => import('@/pages/Study'))
// The landing page is only for first visits and "About this app": its code loads only then.
const Welcome = lazy(() => import('@/pages/Welcome'))

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <BriefingProvider>
        <AskProvider>
        <GestureProvider>
        <Routes>
          <Route
            path="welcome"
            element={
              <Suspense fallback={<div className="min-h-dvh bg-background" />}>
                <Welcome />
              </Suspense>
            }
          />
          <Route
            element={
              <RequireWelcome>
                <AppShell />
              </RequireWelcome>
            }
          >
            <Route index element={<Home />} />
            <Route path="market" element={<Suspense fallback={<p>Loading market...</p>}><Market /></Suspense>} />
            <Route
              path="portfolio"
              element={
                <Suspense fallback={<Skeleton className="h-96 rounded-card" />}>
                  <Portfolio />
                </Suspense>
              }
            />
            <Route
              path="stock/:symbol"
              element={
                <Suspense fallback={<Skeleton className="h-96 rounded-card" />}>
                  <StockDetail />
                </Suspense>
              }
            />
            <Route path="holdings" element={<Holdings />} />
            <Route path="settings" element={<Settings />} />
            <Route
              path="study"
              element={
                <Suspense fallback={<Skeleton className="h-96 rounded-card" />}>
                  <Study />
                </Suspense>
              }
            />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
        </GestureProvider>
        </AskProvider>
        </BriefingProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}
