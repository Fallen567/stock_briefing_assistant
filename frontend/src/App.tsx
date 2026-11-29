import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from '@/components/AppShell'
import { ToastProvider } from '@/components/Toast'
import Holdings from '@/pages/Holdings'
import Home from '@/pages/Home'
import NotFound from '@/pages/NotFound'
import Portfolio from '@/pages/Portfolio'
import Settings from '@/pages/Settings'
import StockDetail from '@/pages/StockDetail'

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<Home />} />
            <Route path="portfolio" element={<Portfolio />} />
            <Route path="stock/:symbol" element={<StockDetail />} />
            <Route path="holdings" element={<Holdings />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </ToastProvider>
    </BrowserRouter>
  )
}
