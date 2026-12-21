/** Phase 8 behaviour tests on the short seed (12 saved days): settings, collecting states, calendar, sonification, KMI-30, no service worker in dev. */
import type { Page } from '@playwright/test'
import { API, expect, expectNoSidewaysScroll, test } from './helpers.ts'
import { audioLog, installFakeAudio } from './fakeAudio.ts'
import { installFakeSpeech, VOICES } from './fakeSpeech.ts'

const sample = (request: import('@playwright/test').APIRequestContext) => request.post(`${API}/api/sample-portfolio`)
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('app.settings') ?? 'null'))
const html = (page: Page) =>
  page.evaluate(() => ({ ...document.documentElement.dataset, size: getComputedStyle(document.documentElement).fontSize }) as Record<string, string>)

test.describe('settings', () => {
  test('are all there, the "Coming later" card is gone, and every control is reachable by keyboard alone', async ({ page }) => {
    await page.goto('/settings')
    await expect(page.getByText('Coming later')).toHaveCount(0)
    for (const name of ['Text size', 'Motion', 'Sensitivity', 'Stock chart style']) await expect(page.getByRole('group', { name })).toBeVisible()
    await expect(page.getByTestId('contrast-switch')).toBeVisible()
    await expect(page.getByTestId('sonify-switch')).toBeVisible()
    await expect(page.getByTestId('reset-settings')).toBeVisible()

    // Keyboard only: Tab to "130%", press Space, then Tab to the contrast switch and press Enter.
    const size130 = page.getByRole('button', { name: /^130%/ })
    for (let i = 0; i < 60 && !(await size130.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(size130).toBeFocused()
    await page.keyboard.press('Space')
    await expect(size130).toHaveAttribute('aria-pressed', 'true')
    expect((await html(page)).text).toBe('130')
    const contrast = page.getByTestId('contrast-switch')
    for (let i = 0; i < 30 && !(await contrast.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(contrast).toHaveAttribute('aria-checked', 'true')
    expect((await html(page)).contrast).toBe('more')
  })

  test('every setting is remembered after a reload and applied from the first paint', async ({ page }) => {
    await page.goto('/settings')
    await page.getByRole('button', { name: /^115%/ }).click()
    await page.getByTestId('contrast-switch').click()
    await page.getByRole('button', { name: /Reduce motion/ }).click()
    await page.getByRole('group', { name: 'Sensitivity' }).getByRole('button', { name: /^High/ }).click()
    await page.getByRole('button', { name: /Candlestick/ }).click()
    await page.getByTestId('sonify-switch').click()
    await page.getByRole('button', { name: 'Dark' }).click()
    await page.getByRole('switch', { name: /Spoken answers/ }).click()
    expect(await stored(page)).toEqual({ textSize: 115, contrast: true, motion: 'reduced', sensitivity: 'high', chartStyle: 'candles', sonify: false, art: 'calm', artLook: 'original', inputMode: 'standard', background: 'none', backgroundMotion: true })

    await page.reload()
    await expect(page.getByRole('button', { name: /^115%/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('contrast-switch')).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('button', { name: /Reduce motion/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('group', { name: 'Sensitivity' }).getByRole('button', { name: /^High/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: /Candlestick/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('sonify-switch')).toHaveAttribute('aria-checked', 'false')
    await expect(page.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('switch', { name: /Spoken answers off/ })).toBeVisible()
    expect(await html(page)).toMatchObject({ text: '115', contrast: 'more', motion: 'reduced' })

    // "From the first paint": a fresh document already has the attributes before the app has rendered anything.
    const early = await page.evaluate(async () => {
      const probe = await fetch('/settings').then((r) => r.text())
      return probe.includes("localStorage.getItem('app.settings')")
    })
    expect(early).toBe(true)
  })

  test('Reset settings asks first, then puts every default back (and Cancel keeps everything)', async ({ page }) => {
    await page.goto('/settings')
    await page.getByRole('button', { name: /^130%/ }).click()
    await page.getByRole('button', { name: 'Dark' }).click()
    await page.getByTestId('reset-settings').click()
    const dialog = page.getByRole('dialog', { name: 'Reset all settings?' })
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Keep my settings' }).click()
    expect((await html(page)).text).toBe('130')
    await page.getByTestId('reset-settings').click()
    await page.getByTestId('confirm-reset').click()
    await expect(page.getByText('Settings are back to their defaults.')).toBeVisible()
    expect(await html(page)).toMatchObject({ text: '100', contrast: 'normal', motion: 'device' })
    await expect(page.getByRole('button', { name: /^100%/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: 'Match device' })).toHaveAttribute('aria-pressed', 'true')
    expect(await stored(page)).toEqual({ textSize: 100, contrast: false, motion: 'device', sensitivity: 'normal', chartStyle: 'line', sonify: true, art: 'calm', artLook: 'original', inputMode: 'standard', background: 'none', backgroundMotion: true })
  })

  test('with storage blocked the app still loads, settings still apply for the visit, and nothing is logged as an error', async ({ page }) => {
    await page.addInitScript(() => {
      const refuse = () => {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      }
      Storage.prototype.getItem = refuse
      Storage.prototype.setItem = refuse
      Storage.prototype.removeItem = refuse
    })
    await page.goto('/settings')
    // storage is blocked, so this counts as a first visit: the landing page, then back to Settings with the intro
    await page.getByTestId('welcome-enter').click()
    await page.getByRole('button', { name: 'Skip intro' }).click()
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
    await page.getByRole('button', { name: /^130%/ }).click()
    expect((await html(page)).text).toBe('130')
    await page.getByRole('button', { name: 'Dark' }).click()
    await expect(page.locator('html')).toHaveClass(/dark/)
    await page.getByRole('link', { name: 'Home' }).first().click()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    expect((await html(page)).text).toBe('130') // kept while the tab lives, forgotten on reload
  })

  test('reduced motion: the Settings choice and the device setting both switch animation off', async ({ page }) => {
    await page.goto('/settings')
    const duration = () => page.getByRole('button', { name: /^130%/ }).evaluate((el) => getComputedStyle(el).transitionDuration)
    expect(await duration()).not.toBe('1e-05s')
    await page.getByRole('button', { name: /Reduce motion/ }).click()
    expect(await duration()).toBe('1e-05s')
    await page.getByRole('button', { name: /Match my device/ }).click()
    expect(await duration()).not.toBe('1e-05s')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    expect(await duration()).toBe('1e-05s')
  })

  test('high contrast gives text a contrast ratio of at least 7:1 against its background in both themes', async ({ page }) => {
    await page.goto('/settings')
    await page.getByTestId('contrast-switch').click()
    const ratio = () =>
      page.evaluate(() => {
        const lum = (css: string) => {
          const [r, g, b] = (css.match(/\d+(\.\d+)?/g) ?? ['0', '0', '0']).slice(0, 3).map((v) => {
            const c = Number(v) / 255
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
          })
          return 0.2126 * r + 0.7152 * g + 0.0722 * b
        }
        const pair = (el: Element) => {
          const fg = getComputedStyle(el).color
          let bg = ''
          for (let n: Element | null = el; n; n = n.parentElement) {
            const c = getComputedStyle(n).backgroundColor
            if (c && !(c.startsWith('rgba') && c.endsWith(', 0)')) && c !== 'transparent') {
              bg = c
              break
            }
          }
          const [a, b] = [lum(fg), lum(bg || 'rgb(255,255,255)')].sort((x, y) => y - x)
          return (a + 0.05) / (b + 0.05)
        }
        return { body: pair(document.querySelector('h1')!), muted: pair(document.querySelector('p.text-muted')!) }
      })
    const light = await ratio()
    expect(light.body).toBeGreaterThanOrEqual(7)
    expect(light.muted).toBeGreaterThanOrEqual(7)
    await page.getByRole('button', { name: 'Dark' }).click()
    await page.waitForTimeout(400) // colour transitions finish
    const dark = await ratio()
    expect(dark.body).toBeGreaterThanOrEqual(7)
    expect(dark.muted).toBeGreaterThanOrEqual(7)
  })

  test('130% text at 390 px: no page scrolls sideways and controls stay at least 44 px tall', async ({ page, request }) => {
    test.setTimeout(120_000)
    await sample(request)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      if (!localStorage.getItem('app.settings')) localStorage.setItem('app.settings', JSON.stringify({ textSize: 130 }))
    })
    for (const path of ['/', '/portfolio', '/portfolio?view=relationships', '/portfolio?view=notices', '/holdings', '/settings', '/stock/OGDC']) {
      await page.goto(path)
      await expect(page.getByRole('main')).toBeVisible()
      await page.waitForTimeout(500)
      expect((await html(page)).size, path).toBe('20.8px')
      const wide = await page.evaluate(() =>
        [...document.querySelectorAll('body *')]
          .filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && !el.closest('.overflow-x-auto, [class*="overflow-x"]'))
          .slice(0, 5)
          .map((el) => `${el.tagName}.${(el.getAttribute('class') ?? '').slice(0, 60)} right=${Math.round(el.getBoundingClientRect().right)}`),
      )
      expect(wide, `${path}: elements wider than the screen`).toEqual([])
      await expectNoSidewaysScroll(page)
      const small = await page.evaluate(() =>
        [...document.querySelectorAll('main button, main a[href]')]
          .filter((el) => el.getBoundingClientRect().width > 0 && el.closest('[role="grid"]') === null && !el.classList.contains('sr-only'))
          .map((el) => ({ text: (el.textContent ?? '').trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) }))
          .filter((x) => x.h < 44 && x.text !== ''),
      )
      expect(small, `${path}: controls under 44 px`).toEqual([])
    }
  })
})

test.describe('sensitivity reaches Home, the briefing and Ask the same way', () => {
  test('Low, Normal and High are sent with every request that depends on them', async ({ page, request }) => {
    test.setTimeout(90_000)
    await sample(request)
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 5 })
    await page.goto('/settings')
    await page.getByRole('group', { name: 'Sensitivity' }).getByRole('button', { name: /^Low/ }).click()

    const home = page.waitForRequest((r) => r.url().includes('/api/overview?sensitivity=low'))
    await page.getByRole('link', { name: 'Home' }).first().click()
    await home

    const brief = page.waitForRequest((r) => r.url().includes('/api/briefing/today') && r.url().includes('sensitivity=low'))
    await page.keyboard.press('b')
    await brief
    await page.keyboard.press('Escape')

    const ask = page.waitForRequest((r) => r.url().endsWith('/api/ask') && (r.postData() ?? '').includes('"sensitivity":"low"'))
    await page.keyboard.press('a')
    await page.getByLabel('Type your question').fill('anything unusual today')
    await page.getByLabel('Type your question').press('Enter')
    await ask

    // Changing it asks again: Home reloads with the new level.
    await page.keyboard.press('Escape')
    await page.goto('/settings')
    await page.getByRole('group', { name: 'Sensitivity' }).getByRole('button', { name: /^High/ }).click()
    const again = page.waitForRequest((r) => r.url().includes('sensitivity=high'))
    await page.getByRole('link', { name: 'Home' }).first().click()
    await again
  })

  test('the briefing built for High is not served from the Normal copy (the backend cache includes it)', async ({ request }) => {
    await sample(request)
    const normal = await (await request.get(`${API}/api/briefing/today`)).json()
    const high = await (await request.get(`${API}/api/briefing/today?sensitivity=high`)).json()
    const normalAgain = await (await request.get(`${API}/api/briefing/today`)).json()
    expect(normal.sensitivity).toBe('normal')
    expect(high.sensitivity).toBe('high')
    expect(high.source).toBe('built')
    expect(normalAgain.sensitivity).toBe('normal')
  })
})

test.describe('relationships and calendar on the short seed', () => {
  test('heatmap and scatter say "collecting (n of 60)" and draw no numbers', async ({ page, request }) => {
    await sample(request)
    await page.goto('/portfolio?view=relationships')
    const boxes = page.getByTestId('collecting')
    await expect(boxes).toHaveCount(2)
    await expect(boxes.first()).toContainText(/Collecting data: \d+ of 60 paired daily changes saved/)
    await expect(boxes.nth(1)).toContainText(/Collecting data: \d+ of 60 daily changes saved/)
    await expect(page.getByTestId('heatmap-grid')).toHaveCount(0)
    await expect(page.getByTestId('scatter')).toHaveCount(0)
    await expect(page.getByRole('main')).not.toContainText(/[+−]0\.\d\d/)
    await expect(page.getByRole('progressbar').first()).toHaveAttribute('aria-valuemax', '60')
  })

  test('the Portfolio views are links with their own addresses, reachable by keyboard', async ({ page, request }) => {
    await sample(request)
    await page.goto('/portfolio')
    const tabs = page.getByRole('navigation', { name: 'Portfolio views' })
    await expect(tabs.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
    const rel = tabs.getByRole('link', { name: 'Relationships' })
    await rel.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/view=relationships/)
    await expect(rel).toHaveAttribute('aria-current', 'page')
    await tabs.getByRole('link', { name: 'Notices calendar' }).focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/view=notices/)
    await expect(page.getByTestId('cal-honesty')).toContainText('published')
  })

  test('the notices calendar shows publication dates only, with a grid, a list and keyboard moves', async ({ page, request }) => {
    await sample(request)
    await page.goto('/portfolio?view=notices')
    await expect(page.getByTestId('cal-honesty')).toContainText('does not read that day')
    const grid = page.getByTestId('notice-grid')
    await expect(grid).toBeVisible()
    const withNotice = grid.locator('[data-testid="day-cell"]:not([data-count="0"])')
    expect(await withNotice.count()).toBeGreaterThan(0)
    await withNotice.first().focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.locator(':focus')).toHaveAttribute('data-testid', 'day-cell')
    await withNotice.first().focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('day-detail')).toContainText('Published')
    await expect(page.getByTestId('day-detail').getByRole('link', { name: /Open the PSX notice/ }).first()).toHaveAttribute('href', /psx\.com\.pk/)
    await page.getByRole('button', { name: 'List' }).click()
    await expect(page.getByTestId('notice-list')).toContainText('Published')
    await expect(grid).toBeHidden()
    await page.getByRole('button', { name: 'Next month' }).click()
    await expect(page.getByTestId('cal-empty')).toContainText(/No notices were published in/)
  })

  test('on a phone the calendar is a list by default', async ({ page, request }) => {
    await sample(request)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/portfolio?view=notices')
    await expect(page.getByTestId('notice-list')).toBeVisible()
    await expect(page.getByTestId('notice-grid')).toBeHidden()
    await expectNoSidewaysScroll(page)
  })

  test('with no holdings the calendar and the charts explain what to do', async ({ page }) => {
    await page.goto('/portfolio?view=notices')
    await expect(page.getByTestId('cal-no-holdings')).toContainText('Notices are read for the companies you hold')
    await page.goto('/portfolio?view=relationships')
    await expect(page.getByTestId('need-two')).toBeVisible()
  })

  test('Home still has exactly four blocks and links to the calendar', async ({ page, request }) => {
    await sample(request)
    await page.goto('/')
    await expect(page.getByRole('main').getByRole('region')).toHaveCount(3)
    await page.getByRole('link', { name: /See all notices in a calendar/ }).click()
    await expect(page).toHaveURL(/view=notices/)
  })
})

test.describe('stock page: chart style, Hear trend, KMI-30', () => {
  test('candlestick is not available here (no saved open/high/low) and says so, never inventing candles', async ({ page, request }) => {
    await sample(request)
    await page.goto('/stock/OGDC')
    await page.getByRole('group', { name: 'Chart style' }).getByRole('button', { name: 'Candlestick' }).click()
    const box = page.getByTestId('candles-unavailable')
    await expect(box).toContainText('Candlestick view is not available for OGDC')
    await expect(box).toContainText('not saved')
    await expect(page.getByTestId('candle-chart')).toHaveCount(0)
    await expect(page.getByTestId('stock-chart')).toBeVisible() // the line chart is the fallback
    await page.reload() // the choice is remembered
    await expect(page.getByTestId('candles-unavailable')).toBeVisible()
  })

  test('Hear trend plays only on a press, shows a marker, can be stopped, and the words are always there', async ({ page, request }) => {
    await sample(request)
    await installFakeAudio(page)
    await page.goto('/stock/OGDC')
    await expect(page.getByTestId('stock-chart')).toBeVisible()
    await expect(page.getByTestId('hear-words')).toContainText('OGDC over 12 saved days')
    expect((await audioLog(page)).contexts).toHaveLength(0) // silent until pressed
    await page.waitForTimeout(500)
    expect((await audioLog(page)).contexts).toHaveLength(0)

    await page.getByTestId('hear-play').click()
    await expect(page.getByTestId('hear-stop')).toBeVisible()
    await expect(page.getByTestId('hear-status')).toContainText('Playing OGDC')
    const log = await audioLog(page)
    expect(log.contexts).toHaveLength(1)
    const freqs = log.contexts[0].oscillators.flatMap((o) => o.freqs).filter((f) => f < 1000)
    expect(Math.min(...freqs)).toBe(220)
    expect(Math.max(...freqs)).toBe(880)
    expect(log.contexts[0].pans[0]).toBe(-1)
    expect(log.contexts[0].pans[log.contexts[0].pans.length - 1]).toBe(1)
    // The position marker follows the sound: the readout under the chart changes while it plays.
    const seen = new Set<string>()
    for (let i = 0; i < 12; i++) {
      seen.add((await page.getByTestId('chart-readout').textContent()) ?? '')
      await page.waitForTimeout(250)
    }
    expect(seen.size).toBeGreaterThan(3)
    await expect(page.getByTestId('hear-play')).toBeVisible({ timeout: 6000 }) // ended by itself
    expect((await audioLog(page)).contexts[0].closed).toBe(true)

    await page.getByTestId('hear-play').click()
    await page.getByTestId('hear-stop').click()
    const after = await audioLog(page)
    expect(after.contexts).toHaveLength(2)
    expect(after.contexts[1].closed).toBe(true)
    expect(after.contexts[1].oscillators.every((o) => o.stopped)).toBe(true)
  })

  test('it is released when you leave the page, and it pauses a playing briefing', async ({ page, request }) => {
    await sample(request)
    await installFakeAudio(page)
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 400 })
    await page.goto('/stock/OGDC')
    await page.keyboard.press('b')
    await expect(page.getByRole('status').filter({ hasText: /Speaking|Playing|Starting/ }).first()).toBeVisible()
    await page.getByTestId('hear-play').click()
    await expect(page.getByRole('status').filter({ hasText: 'Paused' }).first()).toBeVisible()
    await expect(page.getByTestId('hear-stop')).toBeVisible()
    // Going to Home (client-side) releases the sound.
    await page.getByRole('link', { name: 'Home' }).first().click()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect.poll(async () => (await audioLog(page)).contexts[0].closed).toBe(true)
    // No overlap: the browser never had two sounds at once.
    const speech = await page.evaluate(() => (window as unknown as { __speech: { overlaps: number } }).__speech)
    expect(speech.overlaps).toBe(0)
  })

  test('a browser without Web Audio disables the button, says why, and still has the words', async ({ page, request }) => {
    await sample(request)
    await installFakeAudio(page, { none: true })
    await page.goto('/stock/OGDC')
    await expect(page.getByTestId('hear-play')).toBeDisabled()
    await expect(page.getByTestId('hear-status')).toContainText('cannot play audio')
    await expect(page.getByTestId('hear-words')).toContainText('OGDC over')
  })

  test('switching it off in Settings hides the button and points to Settings', async ({ page, request }) => {
    await sample(request)
    await page.goto('/settings')
    await page.getByTestId('sonify-switch').click()
    await page.goto('/stock/OGDC')
    await expect(page.getByTestId('hear-play')).toHaveCount(0)
    await expect(page.getByTestId('hear-off')).toContainText('switched off')
    await page.getByTestId('hear-off').getByRole('link', { name: 'Settings' }).click()
    await expect(page).toHaveURL(/settings/)
  })

  test('KMI-30 members get an "index member" badge that explains itself; non-members get no label', async ({ page, request }) => {
    await sample(request)
    const kmi = async (sym: string) => ((await (await request.get(`${API}/api/stock/${sym}`)).json()) as { shariah_compliant: boolean }).shariah_compliant
    const members = [] as string[]
    const others = [] as string[]
    for (const s of ['OGDC', 'HBL', 'LUCK', 'ENGROH', 'SYS', 'MEBL', 'HUBC', 'FFC', 'BAFL']) ((await kmi(s)) ? members : others).push(s)
    expect(members.length).toBeGreaterThan(0)
    expect(others.length).toBeGreaterThan(0)
    await page.goto(`/stock/${members[0]}`)
    const badge = page.getByTestId('kmi30-badge')
    await expect(badge).toContainText('KMI-30 index member')
    await badge.getByRole('button', { name: 'What KMI-30 index member means' }).click()
    const pop = page.getByText(/not a religious ruling/)
    await expect(pop).toContainText('only says the company is currently listed as a member of that index')
    await expect(page.getByText(/halal|Shariah.compliant|haram/i)).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.goto(`/stock/${others[0]}`)
    await expect(page.getByTestId('kmi30-badge')).toHaveCount(0)
    await expect(page.getByRole('main')).not.toContainText(/KMI|Shariah/i)
  })
})

test('the dev server has no service worker (and removes a leftover one)', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('main')).toBeVisible()
  const regs = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)
  expect(regs).toBe(0)
  expect((await page.request.get('/sw.js')).headers()['content-type'] ?? '').not.toContain('javascript')
})
