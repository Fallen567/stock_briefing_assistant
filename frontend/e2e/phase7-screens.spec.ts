/** Phase 7 screenshots: every new state of Ask, the command palette and the stock page.
 * 1440 and 390 px in light and dark, plus 768 px (light). Written to e2e/screenshots/phase7/. */
import type { Page } from '@playwright/test'
import { API, expect, expectNoSidewaysScroll, test } from './helpers.ts'
import { installFakeSpeech, VOICES } from './fakeSpeech.ts'
import { installFakeVoice, say } from './fakeVoice.ts'

const VARIANTS = [
  { device: 'desktop', theme: 'light', size: { width: 1440, height: 900 } },
  { device: 'desktop', theme: 'dark', size: { width: 1440, height: 900 } },
  { device: 'mobile', theme: 'light', size: { width: 390, height: 844 } },
  { device: 'mobile', theme: 'dark', size: { width: 390, height: 844 } },
  { device: 'tablet', theme: 'light', size: { width: 768, height: 1024 } },
] as const

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Ask' })
const answer = (page: Page) => sheet(page).getByRole('region', { name: 'Answer' })
const box = (page: Page) => page.getByLabel('Type your question')

for (const { device, theme, size } of VARIANTS) {
  test.describe(`${device} ${theme}`, () => {
    test.use({ viewport: size, colorScheme: theme })

    async function shoot(page: Page, name: string, full = false) {
      await page.waitForTimeout(900) // motion settles (line draw 700 ms, stagger)
      await expectNoSidewaysScroll(page)
      const file = `e2e/screenshots/phase7/${name}-${device}-${theme}.png`
      if (!full) return void (await page.screenshot({ path: file }))
      const height = await page.evaluate(() => document.documentElement.scrollHeight)
      await page.setViewportSize({ width: size.width, height: Math.max(height, size.height) })
      await page.waitForTimeout(250)
      await page.screenshot({ path: file })
      await page.setViewportSize(size)
    }
    async function ask(page: Page, text: string) {
      await box(page).fill(text)
      await box(page).press('Enter')
    }

    test('ask: idle, voice, answers, ambiguity, advice, loading, error', async ({ page, request, allowConsole }) => {
      test.setTimeout(150_000)
      allowConsole.push(/status of 500/)
      await request.post(`${API}/api/sample-portfolio`)
      try {
        await installFakeSpeech(page, { voices: VOICES, msPerWord: 400 })
        await installFakeVoice(page, { loudness: 0.45 })
        await page.goto('/')
        await expect(page.getByText('Includes sample holdings')).toBeVisible()
        await page.keyboard.press('a')
        await expect(sheet(page)).toBeVisible()
        await shoot(page, 'a1-ask-idle')

        await sheet(page).getByRole('button', { name: 'Speak a question' }).click()
        await expect(page.getByTestId('mic-ring')).toBeVisible()
        await say(page, 'how is lucky', false)
        await expect(sheet(page)).toContainText('how is lucky')
        await shoot(page, 'a2-ask-listening')

        await say(page, 'How is Lucky Cement doing', true)
        await expect(answer(page)).toContainText('Lucky Cement Limited (LUCK)')
        await shoot(page, 'a3-ask-voice-answer')

        await ask(page, 'how is my portfolio doing')
        await expect(answer(page)).toContainText('Your portfolio')
        await shoot(page, 'a4-ask-portfolio')

        await ask(page, 'engro')
        await expect(answer(page)).toContainText('not going to pick one for you')
        await shoot(page, 'a5-ask-ambiguous')

        await ask(page, 'should I buy OGDC')
        await expect(answer(page)).toContainText("can't tell you what to do")
        await shoot(page, 'a6-ask-advice')

        await page.route('**/api/ask', async (route) => {
          await new Promise((r) => setTimeout(r, 4000))
          await route.continue().catch(() => undefined)
        })
        await ask(page, 'anything unusual today')
        await expect(page.getByTestId('ask-loading')).toBeVisible()
        await shoot(page, 'a7-ask-loading')
        await page.unroute('**/api/ask')

        await page.route('**/api/ask', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }))
        await ask(page, 'recent notices')
        await expect(page.getByTestId('ask-error')).toBeVisible()
        await shoot(page, 'a8-ask-error')
        await page.unroute('**/api/ask')
      } finally {
        await request.delete(`${API}/api/sample-portfolio`)
      }
    })

    test('ask: microphone blocked', async ({ page }) => {
      await installFakeVoice(page, { mic: 'denied' })
      await page.goto('/')
      await page.keyboard.press('a')
      await sheet(page).getByRole('button', { name: 'Speak a question' }).click()
      await expect(page.getByTestId('voice-error')).toBeVisible()
      await shoot(page, 'a9-ask-mic-blocked')
    })

    test('ask: browser without speech recognition', async ({ page }) => {
      await installFakeVoice(page, { recognition: 'unsupported' })
      await page.goto('/')
      await page.keyboard.press('a')
      await expect(sheet(page).getByRole('button', { name: 'Voice input unavailable' })).toBeVisible()
      await shoot(page, 'a10-ask-unsupported')
    })

    test('ask: empty portfolio answer', async ({ page }) => {
      await installFakeSpeech(page, { voices: VOICES, msPerWord: 400 })
      await page.goto('/')
      await page.keyboard.press('a')
      await ask(page, 'how is my portfolio doing')
      await expect(answer(page)).toContainText('not added any holdings')
      await shoot(page, 'a11-ask-no-holdings')
    })

    test('palette and settings', async ({ page, request }) => {
      await request.post(`${API}/api/sample-portfolio`)
      try {
        await page.goto('/')
        await expect(page.getByText('Includes sample holdings')).toBeVisible()
        await page.getByRole('button', { name: /Search/ }).click()
        await expect(page.getByRole('combobox')).toBeVisible()
        await expect(page.getByRole('option', { name: /HBL/ })).toBeVisible()
        await shoot(page, 'p1-palette-empty')
        await page.keyboard.type('luck')
        await expect(page.getByRole('option', { name: /LUCK/ })).toBeVisible()
        await page.keyboard.press('ArrowDown')
        await shoot(page, 'p2-palette-typed')
        await page.keyboard.press('Escape')
        await page.goto('/settings')
        await expect(page.getByRole('heading', { name: 'Questions and answers' })).toBeVisible()
        await shoot(page, 'x1-settings', true)
      } finally {
        await request.delete(`${API}/api/sample-portfolio`)
      }
    })

    test('stock page: held, keyboard focus, table', async ({ page, request }) => {
      test.setTimeout(90_000)
      await request.post(`${API}/api/sample-portfolio`)
      try {
        await page.goto('/stock/HBL')
        await expect(page.getByTestId('stock-chart')).toBeVisible()
        await expect(page.getByTestId('news')).toBeVisible()
        await shoot(page, 's1-stock-held', true)
        await page.getByTestId('stock-chart').focus()
        await page.keyboard.press('Home')
        await page.keyboard.press('ArrowRight')
        await page.getByTestId('stock-chart').scrollIntoViewIfNeeded()
        await shoot(page, 's2-stock-chart-focus')
        await page.getByRole('button', { name: 'Show as table' }).click()
        await shoot(page, 's3-stock-chart-table')
        await page.getByRole('button', { name: 'About P/E ratio' }).click()
        await shoot(page, 's4-stock-metric-popover')
      } finally {
        await request.delete(`${API}/api/sample-portfolio`)
      }
    })

    test('stock page: collecting, unknown, no price', async ({ page, allowConsole }) => {
      allowConsole.push(/status of 404/)
      await page.goto('/stock/ENGRO')
      await expect(page.getByTestId('chart-collecting')).toBeVisible()
      await shoot(page, 's5-stock-collecting', true)
      await page.goto('/stock/ZZZZ')
      await expect(page.getByText("We don't have a stock called ZZZZ")).toBeVisible()
      await shoot(page, 's6-stock-unknown')
      await page.goto('/stock/NOPRICE')
      await expect(page.getByText('NOPRICE has no saved price yet')).toBeVisible()
      await shoot(page, 's7-stock-no-price')
    })
  })
}
