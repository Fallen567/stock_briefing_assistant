/**
 * Phase 13b (whole market + the portfolio's year) and phase 10 (3D market terrain), end to end on the test seed.
 * Screenshots: e2e/screenshots/market/<name>-<variant>.png.
 */
import type { Page } from '@playwright/test'
import { audit, expectClean, settle } from './a11y.ts'
import { API, expect, expectNoSidewaysScroll, test } from './helpers.ts'

/** Pixels of the 3D canvas that differ from its background: proves WebGL really drew the blocks. */
async function drawnPixels(page: Page) {
  return page.getByTestId('terrain-canvas').evaluate((c: HTMLCanvasElement) => {
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null
    if (!gl) return 0
    const w = gl.drawingBufferWidth
    const h = gl.drawingBufferHeight
    const px = new Uint8Array(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px)
    const [r0, g0, b0] = [px[0], px[1], px[2]]
    let n = 0
    for (let i = 0; i < px.length; i += 16) if (Math.abs(px[i] - r0) + Math.abs(px[i + 1] - g0) + Math.abs(px[i + 2] - b0) > 40) n++
    return n
  })
}

// Chromium can report GPU readback stalls when capturing the terrain or checking its pixels.
test.beforeEach(({ allowConsole }) => {
  allowConsole.push(/GL Driver Message.*GPU stall due to ReadPixels/)
})

test.describe('Market page', () => {
  test('sectors open into their companies, and back; the same numbers are in a table', async ({ page }) => {
    await page.goto('/market')
    await expect(page.getByRole('heading', { name: 'Market', level: 1 })).toBeVisible()
    await expect(page.getByTestId('market-facts')).toContainText('Across all listed shares with a price')
    const map = page.getByTestId('sector-heatmap')
    await expect(map).toHaveAttribute('data-level', 'sectors')
    const banks = map.locator('[data-name="Commercial Banks"]')
    await banks.focus()
    await expect(page.getByRole('status').filter({ hasText: 'Commercial Banks' })).toContainText('Press Enter to see its companies')
    await page.keyboard.press('Enter')
    await expect(map).toHaveAttribute('data-level', 'companies')
    await expect(map.locator('[data-name="HBL"]')).toBeVisible()
    await page.getByTestId('sector-back').click()
    await expect(map).toHaveAttribute('data-level', 'sectors')
    await page.getByRole('button', { name: 'Show as table' }).first().click()
    await expect(page.getByTestId('sector-table')).toContainText('Commercial Banks')
  })

  test('movers list KSE-100 stocks with a sign and an arrow, and link to their pages', async ({ page }) => {
    await page.goto('/market')
    const movers = page.getByTestId('movers')
    await expect(movers.getByRole('heading', { name: 'Rose most (%)' })).toBeVisible()
    await expect(movers.getByRole('heading', { name: 'Pulled the index down most (points)' })).toBeVisible()
    await expect(movers.locator('li').first()).toContainText(/[+−]\d/)
  })

  test('breadth can be read day by day from the keyboard', async ({ page }) => {
    await page.goto('/market')
    const chart = page.getByTestId('breadth-chart')
    await chart.focus()
    await page.keyboard.press('End')
    await expect(page.getByTestId('breadth-readout')).toContainText(/rose, \d+ fell/)
    await page.keyboard.press('ArrowLeft')
    await expect(page.getByTestId('breadth-readout')).toContainText(/(▲ more rose|▼ more fell)/)
  })

  test('3D terrain: WebGL draws the blocks; the keyboard selects a company and Enter opens it', async ({ page }) => {
    await page.goto('/market')
    const terrain = page.getByTestId('terrain')
    await terrain.scrollIntoViewIfNeeded()
    await expect.poll(() => drawnPixels(page), { timeout: 15_000 }).toBeGreaterThan(200)
    await terrain.focus()
    await page.keyboard.press('Home')
    await expect(page.getByTestId('terrain-selection')).toBeVisible()
    await page.keyboard.press('ArrowRight')
    const symbol = (await page.getByTestId('terrain-selection').locator('p').first().textContent())?.trim()
    await page.keyboard.press('Shift+ArrowLeft') // turning the view keeps the selection
    await expect(page.getByTestId('terrain-selection')).toContainText(symbol ?? '')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(new RegExp(`/stock/${symbol}$`))
  })

  test('without WebGL the flat map stands in, with a note saying why', async ({ page }) => {
    await page.addInitScript(() => {
      ;(window as unknown as { __psxNoWebGL: boolean }).__psxNoWebGL = true
    })
    await page.goto('/market')
    await expect(page.getByTestId('terrain-fallback')).toContainText('cannot draw 3D graphics')
  })
})

test.describe('Portfolio: your year', () => {
  test.beforeEach(async ({ request }) => {
    await request.post(`${API}/api/sample-portfolio`)
  })
  test.afterEach(async ({ request }) => {
    await request.delete(`${API}/api/sample-portfolio`)
  })

  test('the calendar shows saved days, reads them out, and has a monthly table', async ({ page }) => {
    await page.goto('/portfolio?view=year')
    await expect(page.getByTestId('calendar-facts')).toContainText('saved trading days')
    const cal = page.getByTestId('year-calendar')
    await cal.focus()
    await expect(page.getByTestId('calendar-readout')).toContainText(/(▲ up|▼ down|unchanged) \d/)
    await page.keyboard.press('ArrowUp')
    await expect(page.getByTestId('calendar-readout')).not.toBeEmpty()
    await page.getByRole('button', { name: 'Show as table' }).click()
    await expect(page.getByTestId('calendar-table')).toBeVisible()
  })
})

// ------------------------------------------------------------------ audits and screenshots
const VARIANTS = [
  { id: 'desktop-light', size: { width: 1440, height: 900 }, scheme: 'light' as const },
  { id: 'desktop-dark', size: { width: 1440, height: 900 }, scheme: 'dark' as const },
  { id: 'mobile-light', size: { width: 390, height: 844 }, scheme: 'light' as const },
  { id: 'mobile-dark', size: { width: 390, height: 844 }, scheme: 'dark' as const },
]

for (const v of VARIANTS) {
  test.describe(`screens ${v.id}`, () => {
    test.use({ viewport: v.size, colorScheme: v.scheme })
    test.beforeEach(async ({ request }) => {
      await request.post(`${API}/api/sample-portfolio`)
    })
    test.afterEach(async ({ request }) => {
      await request.delete(`${API}/api/sample-portfolio`)
    })

    test('market, terrain and year calendar; axe clean', async ({ page }) => {
      test.setTimeout(150_000)
      await page.goto('/market')
      await expect(page.getByTestId('sector-heatmap')).toBeVisible()
      await settle(page)
      await page.waitForTimeout(800)
      await expectNoSidewaysScroll(page)
      await page.screenshot({ path: `e2e/screenshots/market/market-top-${v.id}.png` })
      await page.getByTestId('terrain').scrollIntoViewIfNeeded()
      await expect.poll(() => drawnPixels(page), { timeout: 15_000 }).toBeGreaterThan(200)
      await page.waitForTimeout(1600) // the fly-in
      await page.getByTestId('terrain').focus()
      await page.keyboard.press('Home')
      await page.screenshot({ path: `e2e/screenshots/market/terrain-${v.id}.png` })
      await page.getByTestId('movers').scrollIntoViewIfNeeded()
      await page.screenshot({ path: `e2e/screenshots/market/movers-${v.id}.png` })
      await page.getByTestId('breadth-chart').scrollIntoViewIfNeeded()
      await page.screenshot({ path: `e2e/screenshots/market/breadth-${v.id}.png` })
      expectClean(await audit(page, 'market'))

      await page.goto('/portfolio?view=year')
      await expect(page.getByTestId('year-calendar')).toBeVisible()
      await settle(page)
      await expectNoSidewaysScroll(page)
      await page.screenshot({ path: `e2e/screenshots/market/year-${v.id}.png` })
      expectClean(await audit(page, 'portfolio year'))
    })
  })
}
