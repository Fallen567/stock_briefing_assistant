/** Phase 5 screenshots: Home and Portfolio, desktop 1440 / phone 390, light and dark, plus 768 px. */
import { API, emptyPortfolio, expect, expectNoSidewaysScroll, test } from './helpers.ts'

const SIZES = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } }

for (const [device, size] of Object.entries(SIZES)) {
  for (const theme of ['light', 'dark'] as const) {
    test(`dashboard screenshots ${device} ${theme}`, async ({ page, request }) => {
      test.setTimeout(120_000)
      await page.setViewportSize(size)
      await page.emulateMedia({ colorScheme: theme })
      const file = (name: string) => `e2e/screenshots/${name}-${device}-${theme}.png`
      const settle = () => page.waitForTimeout(1100) // tiles, bars and the count-up are done by then
      const full = async (name: string) => {
        await settle()
        await expectNoSidewaysScroll(page)
        const height = await page.evaluate(() => document.documentElement.scrollHeight)
        await page.setViewportSize({ width: size.width, height: Math.max(height, size.height) })
        await page.screenshot({ path: file(name) })
        await page.setViewportSize(size)
      }
      const view = async (name: string) => {
        await settle()
        await expectNoSidewaysScroll(page)
        await page.screenshot({ path: file(name) })
      }

      await emptyPortfolio(request)
      await request.post(`${API}/api/sample-portfolio`)

      await page.goto('/')
      await expect(page.getByTestId('market-line')).toBeVisible()
      await full('20-home')

      await page.getByRole('region', { name: 'Needs attention' }).getByRole('button', { name: 'Which checks are waiting' }).click()
      await view('21-home-popover')
      await page.keyboard.press('Escape')

      await page.goto('/portfolio')
      await expect(page.locator('[data-tile]')).toHaveCount(8)
      await full('22-portfolio')

      await page.locator('[data-tile]').nth(1).focus()
      await page.getByRole('region', { name: 'Where your money is' }).scrollIntoViewIfNeeded()
      await view('23-treemap-focus')

      await page.getByRole('region', { name: 'Where your money is' }).getByRole('button', { name: 'Show as table' }).click()
      await view('24-treemap-table')

      // a stock at its price limit -> an attention card, opened
      await request.post(`${API}/api/holdings`, { data: { symbol: 'BAFL', shares: 500, buy_price: 50, buy_date: '2025-06-02' } })
      await page.goto('/')
      await expect(page.getByTestId('attention-card')).toHaveCount(1)
      await page.getByTestId('attention-card').getByRole('button').first().click()
      await expect(page.getByTestId('attention-card').getByTestId('attribution')).toBeVisible()
      await full('25-home-attention')

      if (device === 'desktop' && theme === 'light') {
        for (const width of [768]) {
          await page.setViewportSize({ width, height: 900 })
          for (const [name, path] of [['26-home', '/'], ['27-portfolio', '/portfolio']] as const) {
            await page.goto(path)
            await expect(page.getByRole('main')).toBeVisible()
            await settle()
            await expectNoSidewaysScroll(page)
            const height = await page.evaluate(() => document.documentElement.scrollHeight)
            await page.setViewportSize({ width, height })
            await page.screenshot({ path: `e2e/screenshots/${name}-${width}.png` })
            await page.setViewportSize({ width, height: 900 })
          }
        }
      }
      await emptyPortfolio(request)
    })
  }
}
