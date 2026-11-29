/** Screenshots of every changed screen: desktop 1440 and phone 390, light and dark (PLAN section 8). */
import type { Page } from '@playwright/test'
import { API, emptyPortfolio, expect, expectNoSidewaysScroll, test } from './helpers.ts'

const SIZES = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } }

for (const [device, size] of Object.entries(SIZES)) {
  for (const theme of ['light', 'dark'] as const) {
    test(`screenshots ${device} ${theme}`, async ({ page, request }) => {
      test.setTimeout(90_000)
      await page.setViewportSize(size)
      await page.emulateMedia({ colorScheme: theme })

      const settle = () => page.waitForTimeout(600)
      const file = (name: string) => `e2e/screenshots/${name}-${device}-${theme}.png`
      /** The whole page at once, keeping the fixed dock at the bottom where it belongs. */
      const full = async (p: Page, name: string) => {
        await settle()
        await expectNoSidewaysScroll(p)
        const height = await p.evaluate(() => document.documentElement.scrollHeight)
        await p.setViewportSize({ width: size.width, height: Math.max(height, size.height) })
        await p.screenshot({ path: file(name) })
        await p.setViewportSize(size)
      }
      const view = async (name: string) => {
        await settle()
        await expectNoSidewaysScroll(page)
        await page.screenshot({ path: file(name) })
      }

      await emptyPortfolio(request)
      await page.goto('/')
      await expect(page.getByText('Add your first holding')).toBeVisible()
      await full(page, '01-home-empty')

      await page.goto('/holdings')
      await expect(page.getByText('No holdings yet')).toBeVisible()
      await full(page, '02-holdings-empty')

      await page.getByRole('button', { name: 'Add holding' }).click()
      await page.getByRole('combobox').fill('bank')
      await expect(page.getByRole('option').first()).toBeVisible()
      await view('03-add-search')
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').getByRole('button', { name: 'Add holding' }).click()
      await view('04-add-errors')
      await page.keyboard.press('Escape')

      await page.getByRole('button', { name: 'Import CSV' }).click()
      await page.getByLabel('Or paste the rows').fill('symbol,shares,buy_price,buy_date\nOGDC,100,250,2025-01-15\nNOPE,0,10,2027-01-15')
      await page.getByRole('button', { name: 'Check rows' }).click()
      await expect(page.getByRole('region', { name: 'Import preview' })).toBeVisible()
      await view('05-import')
      await page.keyboard.press('Escape')

      await page.getByRole('button', { name: 'Try a sample portfolio' }).click()
      await expect(page.getByRole('complementary', { name: 'Sample portfolio' })).toBeVisible()
      await view('06-holdings-toast')
      await expect(page.getByText(/Sample portfolio added/)).toBeHidden({ timeout: 8000 })
      await full(page, '07-holdings')

      await page.getByRole('button', { name: /Delete FFC/ }).click()
      await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible()
      await view('08-undo')
      await page.getByRole('button', { name: 'Undo' }).click()

      await page.goto('/')
      await expect(page.getByText('Includes sample holdings')).toBeVisible()
      await full(page, '09-home')

      await page.goto('/settings')
      await full(page, '10-settings')
      await page.getByRole('button', { name: 'Show the list' }).click()
      await view('11-shortcuts')

      // Tablet-ish width, where the side bar appears but the table doesn't fit yet.
      if (device === 'desktop' && theme === 'light') {
        await page.keyboard.press('Escape')
        for (const width of [768, 1280]) {
          await page.setViewportSize({ width, height: 900 })
          await page.goto('/holdings')
          await expect(page.getByRole('complementary', { name: 'Sample portfolio' })).toBeVisible()
          await settle()
          await expectNoSidewaysScroll(page)
          await page.screenshot({ path: `e2e/screenshots/12-holdings-${width}.png` })
        }
      }
      await request.delete(`${API}/api/sample-portfolio`)
    })
  }
}
