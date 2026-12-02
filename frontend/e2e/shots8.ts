/** Shared by the Phase 8 screenshot specs: the seven variants every new state is shot in, and the shooter. */
import type { Page } from '@playwright/test'
import { expectNoSidewaysScroll } from './helpers.ts'

export interface Variant {
  id: string
  size: { width: number; height: number }
  scheme: 'light' | 'dark'
  /** App settings written to localStorage before the page loads (only when none are stored yet). */
  settings?: Record<string, unknown>
}

/** 1440 and 390 in light and dark, 768, plus high contrast (desktop) and 130% text (phone), per PLAN section 8. */
export const VARIANTS: Variant[] = [
  { id: 'desktop-light', size: { width: 1440, height: 900 }, scheme: 'light' },
  { id: 'desktop-dark', size: { width: 1440, height: 900 }, scheme: 'dark' },
  { id: 'mobile-light', size: { width: 390, height: 844 }, scheme: 'light' },
  { id: 'mobile-dark', size: { width: 390, height: 844 }, scheme: 'dark' },
  { id: 'tablet-light', size: { width: 768, height: 1024 }, scheme: 'light' },
  { id: 'desktop-light-highcontrast', size: { width: 1440, height: 900 }, scheme: 'light', settings: { contrast: true } },
  { id: 'mobile-light-130', size: { width: 390, height: 844 }, scheme: 'light', settings: { textSize: 130 } },
]

export async function applyVariantSettings(page: Page, v: Variant) {
  if (!v.settings) return
  await page.addInitScript((s) => {
    try {
      if (!localStorage.getItem('app.settings')) localStorage.setItem('app.settings', JSON.stringify(s))
    } catch {
      /* storage blocked */
    }
  }, v.settings)
}

/** Takes e2e/screenshots/phase8/<name>-<variant>.png. `full` grows the viewport to the whole page first. */
export async function shoot(page: Page, v: Variant, name: string, opts: { full?: boolean; maxHeight?: number } = {}) {
  await page.waitForTimeout(900) // motion settles (line draw 700 ms, stagger)
  await expectNoSidewaysScroll(page)
  const file = `e2e/screenshots/phase8/${name}-${v.id}.png`
  if (!opts.full) return void (await page.screenshot({ path: file }))
  const height = await page.evaluate(() => document.documentElement.scrollHeight)
  await page.setViewportSize({ width: v.size.width, height: Math.min(Math.max(height, v.size.height), opts.maxHeight ?? 9000) })
  await page.waitForTimeout(250)
  await page.screenshot({ path: file })
  await page.setViewportSize(v.size)
}
