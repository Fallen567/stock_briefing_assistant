import { expect, test as base, type APIRequestContext, type Page } from '@playwright/test'

export const API = 'http://localhost:8010'

export async function emptyPortfolio(request: APIRequestContext) {
  const { holdings } = (await (await request.get(`${API}/api/holdings`)).json()) as { holdings: { id: number }[] }
  for (const lot of holdings) await request.delete(`${API}/api/holdings/${lot.id}`)
}

/**
 * Every test starts with no holdings and fails if the browser console shows an error or warning.
 * The first-run intro (a dialog) would block every other test, so it counts as already seen unless a
 * test sets `introSeen: false` with test.use().
 */
export const test = base.extend<{ clean: void; introSeen: boolean; allowConsole: RegExp[] }>({
  introSeen: [true, { option: true }],
  /** Console messages a test causes ON PURPOSE (a deliberate 500, an unknown symbol's 404). Push to it inside the test. */
  allowConsole: [
    async ({ page }, use) => {
      void page
      await use([])
    },
    { scope: 'test' },
  ],
  clean: [
    async ({ page, request, introSeen, allowConsole }, use) => {
      await emptyPortfolio(request)
      if (introSeen) {
        await page.addInitScript(() => {
          try {
            localStorage.setItem('intro.done', '1')
            sessionStorage.setItem('welcome.passed', '1')
          } catch {
            /* storage blocked: the intro then shows, which is the app's own fallback */
          }
        })
      }
      const problems: string[] = []
      page.on('console', (m) => {
        // The animation library's development-only notice that reduced motion is on (expected in that test).
        if (m.text().startsWith('You have Reduced Motion enabled')) return
        if (m.type() === 'error' && m.text().includes('GPU stall due to ReadPixels')) {
          problems.push(m.text())
          return
        }
        if ((m.type() === 'error' || m.type() === 'warning') && !allowConsole.some((re) => re.test(m.text()))) problems.push(m.text())
      })
      page.on('pageerror', (e) => problems.push(e.message))
      await use()
      expect(problems, 'console errors or warnings').toEqual([])
    },
    { auto: true },
  ],
})

export async function expectNoSidewaysScroll(page: Page, where = '') {
  const { extra, wide } = await page.evaluate(() => ({
    extra: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    // Which elements poke out (ignoring ones inside a deliberate horizontal scroller), to make a failure easy to fix.
    wide: [...document.querySelectorAll('body *')]
      .filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5 && !el.closest('.overflow-x-auto, [class*="overflow-x"]'))
      .slice(0, 4)
      .map((el) => `${el.tagName}.${(el.getAttribute('class') ?? '').slice(0, 50)} right=${Math.round(el.getBoundingClientRect().right)}`),
  }))
  expect(extra, `${where} page is wider than the screen: ${wide.join(' | ')}`).toBeLessThanOrEqual(0)
}

export { expect }
