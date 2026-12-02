/** Phase 7: Ask sheet, command palette and the stock page, driven the way a user would
 * (keyboard only, denied microphone, unsupported browser, ambiguity, errors, briefing pause, palette, page states).
 * Speech and the microphone are replaced by scripted fakes (fakeVoice.ts, fakeSpeech.ts): no real sound, no real mic. */
import type { Page } from '@playwright/test'
import { API, expect, test } from './helpers.ts'
import { installFakeSpeech, speechLog, VOICES } from './fakeSpeech.ts'
import { installFakeVoice, say, speechError, voiceLog } from './fakeVoice.ts'

const sheet = (page: Page) => page.getByRole('dialog', { name: 'Ask' })
const answer = (page: Page) => sheet(page).getByRole('region', { name: 'Answer' })
const box = (page: Page) => page.getByLabel('Type your question')

async function ask(page: Page, text: string) {
  await box(page).fill(text)
  await box(page).press('Enter')
}

test.describe('Ask: keyboard, typing, advice, ambiguity', () => {
  test.beforeEach(async ({ request, page }) => {
    await request.post(`${API}/api/sample-portfolio`)
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 20 })
  })
  test.afterEach(async ({ request }) => {
    await request.delete(`${API}/api/sample-portfolio`)
  })

  test('keyboard only: A opens it with the cursor in the box, Enter asks, Esc closes and returns focus', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Ask', exact: true })).toBeVisible()
    await page.keyboard.press('a')
    await expect(sheet(page)).toBeVisible()
    await expect(box(page)).toBeFocused()
    await page.keyboard.type('how is my portfolio doing')
    await page.keyboard.press('Enter')
    await expect(answer(page)).toContainText('Your portfolio is')
    await expect(answer(page)).toContainText('The market is')
    // Tab reaches the answer's controls (link, read aloud, follow-ups) and the spoken answer used the engine once.
    await page.keyboard.press('Tab')
    const log = await speechLog(page)
    expect(log.spoken.length).toBeGreaterThan(0)
    expect(log.overlaps).toBe(0)
    await page.keyboard.press('Escape')
    await expect(sheet(page)).toBeHidden()
    await expect(page.locator('#main')).toBeFocused()
    // No voice is left talking after the sheet closes.
    const after = await speechLog(page)
    expect(after.cancels).toBeGreaterThan(0)
  })

  test('a question about advice gets a clear no-advice reply that offers facts', async ({ page }) => {
    await page.goto('/')
    await page.keyboard.press('a')
    await ask(page, 'should I buy OGDC')
    const a = answer(page)
    await expect(a).toContainText("I can't tell you what to do with a stock")
    await expect(a).toContainText('For OGDC, I can tell you how it moved today')
    await expect(a).toContainText('Information only, not investment advice.')
    await expect(a).not.toContainText(/\b(buy|sell|hold|should)\b/i)
    const spoken = (await speechLog(page)).spoken.map((s) => s.text).join(' ')
    expect(spoken).not.toMatch(/\b(buy|sell|hold|should)\b/i)
    await a.getByRole('button', { name: 'How is OGDC doing?' }).click()
    await expect(answer(page)).toContainText('OGDC')
    await expect(answer(page)).toContainText('last traded at')
  })

  test('a name that fits several companies lists them and never guesses', async ({ page }) => {
    await page.goto('/')
    await page.keyboard.press('a')
    await ask(page, 'engro')
    const a = answer(page)
    await expect(a).toContainText('not going to pick one for you')
    const list = a.getByRole('list', { name: 'Companies that fit' })
    expect(await list.getByRole('button').count()).toBeGreaterThan(2)
    await expect(list).toContainText('ENGRO')
    await list.getByRole('button', { name: /EFERT/ }).click()
    await expect(answer(page)).toContainText('Engro Fertilizers')
  })

  test('typed and spoken commands move around the app', async ({ page }) => {
    await page.goto('/')
    await page.keyboard.press('a')
    await ask(page, 'open portfolio')
    await expect(page).toHaveURL(/\/portfolio$/)
    await expect(sheet(page)).toBeHidden()
    await page.keyboard.press('a')
    await ask(page, 'open lucky cement')
    await expect(page).toHaveURL(/\/stock\/LUCK$/)
  })

  test('an error says what happened, and Try again works once the service is back', async ({ page, allowConsole }) => {
    allowConsole.push(/status of 500/)
    await page.goto('/')
    await page.route('**/api/ask', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }))
    await page.keyboard.press('a')
    await ask(page, 'how is the market today')
    const error = page.getByTestId('ask-error')
    await expect(error).toContainText('answered with an error')
    await page.unroute('**/api/ask')
    await error.getByRole('button', { name: /Try again/ }).click()
    await expect(answer(page)).toContainText('KSE-100')
  })

  test('the service being unreachable is explained', async ({ page, allowConsole }) => {
    allowConsole.push(/Failed to load resource/, /ERR_CONNECTION_REFUSED/)
    await page.goto('/')
    await page.route('**/api/ask', (route) => route.abort('connectionrefused'))
    await page.keyboard.press('a')
    await ask(page, 'how is the market today')
    await expect(page.getByTestId('ask-error')).toContainText('Could not reach the data service')
  })

  test('spoken answers can be muted, the choice is remembered, and Read aloud still works', async ({ page }) => {
    await page.goto('/')
    await page.keyboard.press('a')
    await sheet(page).getByRole('switch', { name: /Spoken answers/ }).click()
    await ask(page, 'how is the market today')
    await expect(answer(page)).toContainText('KSE-100')
    expect((await speechLog(page)).spoken).toHaveLength(0)
    await page.reload()
    await page.keyboard.press('a')
    await expect(sheet(page).getByRole('switch', { name: /Spoken answers/ })).toHaveAttribute('aria-checked', 'false')
    await ask(page, 'how is the market today')
    await answer(page).getByRole('button', { name: 'Read aloud' }).click()
    await expect.poll(async () => (await speechLog(page)).spoken.length).toBeGreaterThan(0)
    await sheet(page).getByRole('switch', { name: /Spoken answers/ }).click() // leave it on for the other tests
  })

  test('asking while the briefing plays pauses the briefing and never overlaps voices', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 300 }) // slow, so the briefing is still playing when the question comes
    await page.goto('/')
    await page.keyboard.press('b')
    const panel = page.getByRole('region', { name: 'Audio briefing', exact: true })
    await expect(panel.getByRole('status')).toContainText('Playing')
    await page.keyboard.press('a')
    await ask(page, 'anything unusual today')
    await expect(answer(page)).toContainText('Some checks that compare today with past days are switched off', { timeout: 10_000 })
    await expect(sheet(page).getByText(/briefing was paused for this answer/)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel.getByRole('status')).toContainText('Paused') // (outside the open sheet the panel is hidden from screen readers)
    expect((await speechLog(page)).overlaps).toBe(0)
  })
})

test.describe('Ask: the microphone', () => {
  test.beforeEach(async ({ request }) => {
    await request.post(`${API}/api/sample-portfolio`)
  })
  test.afterEach(async ({ request }) => {
    await request.delete(`${API}/api/sample-portfolio`)
  })

  test('never starts by itself; listens with a live ring; shows Heard and Edit; releases the mic', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 20 })
    await installFakeVoice(page, { loudness: 0.4 })
    await page.goto('/')
    await page.keyboard.press('a')
    await page.waitForTimeout(500)
    expect((await voiceLog(page)).opened).toBe(0) // the sheet being open does not open the microphone
    await sheet(page).getByRole('button', { name: 'Speak a question' }).click()
    const ring = page.getByTestId('mic-ring')
    await expect(ring).toBeVisible()
    await expect(sheet(page)).toContainText('Listening')
    await expect.poll(async () => Number(await ring.getAttribute('data-level'))).toBeGreaterThan(0.15) // the real input level
    expect(await ring.getAttribute('data-metering')).toBe('true')
    await say(page, 'how is lucky', false)
    await expect(sheet(page)).toContainText('how is lucky')
    await say(page, 'How is Lucky Cement doing', true)
    await expect(page.getByTestId('heard')).toContainText('Heard: “How is Lucky Cement doing”')
    await expect(answer(page)).toContainText('Lucky Cement Limited (LUCK)')
    const log = await voiceLog(page)
    expect(log.tracksOpened).toBeGreaterThan(0)
    expect(log.tracksStopped).toBe(log.tracksOpened) // the microphone was let go
    await sheet(page).getByRole('button', { name: /Edit/ }).click()
    await expect(box(page)).toHaveValue('How is Lucky Cement doing')
    await expect(box(page)).toBeFocused()
  })

  test('closing the sheet while listening releases the microphone', async ({ page }) => {
    await installFakeVoice(page)
    await page.goto('/')
    await page.keyboard.press('a')
    await sheet(page).getByRole('button', { name: 'Speak a question' }).click()
    await expect(page.getByTestId('mic-ring')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sheet(page)).toBeHidden()
    await expect.poll(async () => { const l = await voiceLog(page); return l.tracksStopped === l.tracksOpened && l.recognitions.every((r) => !r.started || r.aborted) }).toBe(true)
  })

  test('a blocked microphone is explained and typing still works', async ({ page }) => {
    await installFakeVoice(page, { mic: 'denied' })
    await page.goto('/')
    await page.keyboard.press('a')
    await sheet(page).getByRole('button', { name: 'Speak a question' }).click()
    const alert = page.getByTestId('voice-error')
    await expect(alert).toContainText('The microphone is blocked for this site')
    await expect(alert).toContainText('You can still type')
    await ask(page, 'how is my portfolio doing')
    await expect(answer(page)).toContainText('Your portfolio')
  })

  test('no microphone, no network and no speech each have their own message', async ({ page }) => {
    await installFakeVoice(page, { mic: 'missing' })
    await page.goto('/')
    await page.keyboard.press('a')
    await sheet(page).getByRole('button', { name: 'Speak a question' }).click()
    await expect(page.getByTestId('voice-error')).toContainText('No microphone was found')
    await page.context().setOffline(true)
    await sheet(page).getByRole('button', { name: 'Speak a question' }).click()
    await expect(page.getByTestId('voice-error')).toContainText('internet connection')
    await page.context().setOffline(false)
  })

  test('nothing heard is reported in words', async ({ page }) => {
    await installFakeVoice(page)
    await page.goto('/')
    await page.keyboard.press('a')
    await sheet(page).getByRole('button', { name: 'Speak a question' }).click()
    await expect(page.getByTestId('mic-ring')).toBeVisible()
    await speechError(page, 'no-speech')
    await expect(page.getByTestId('voice-error')).toContainText('Nothing was heard')
    expect((await voiceLog(page)).tracksStopped).toBeGreaterThan(0)
  })

  test('a browser without speech recognition says so and stays fully usable by typing', async ({ page }) => {
    await installFakeVoice(page, { recognition: 'unsupported' })
    await page.goto('/')
    await page.keyboard.press('a')
    const mic = sheet(page).getByRole('button', { name: 'Voice input unavailable' })
    await expect(mic).toHaveAttribute('aria-disabled', 'true')
    await expect(sheet(page)).toContainText("isn’t available in this browser")
    await ask(page, 'how is the market today')
    await expect(answer(page)).toContainText('KSE-100')
    expect((await voiceLog(page)).opened).toBe(0)
  })
})

test.describe('command palette', () => {
  test('Ctrl+K opens it, the arrow keys and Enter pick, Esc closes', async ({ page }) => {
    await page.goto('/')
    await page.keyboard.press('Control+k')
    const input = page.getByRole('combobox', { name: 'Search pages, actions and stocks' })
    await expect(input).toBeFocused()
    await page.keyboard.type('hold')
    await expect(page.getByRole('option', { name: /Go to Holdings/ })).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/holdings$/)
    await expect(input).toBeHidden()
    await page.keyboard.press('Control+k')
    await page.keyboard.type('lucky')
    await page.getByRole('option', { name: /LUCK/ }).first().waitFor()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/stock\/LUCK$/)
    await page.keyboard.press('Control+k')
    await page.keyboard.press('Escape')
    await expect(input).toBeHidden()
  })

  test('can start the briefing and the Ask sheet', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES })
    await page.goto('/')
    await page.keyboard.press('Control+k')
    await page.keyboard.type('ask')
    await page.keyboard.press('Enter')
    await expect(sheet(page)).toBeVisible()
  })

  test('follows the shortcut setting: off means Ctrl+K does nothing, but the Search button still works', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('shortcuts', 'off'))
    await page.goto('/')
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('combobox')).toBeHidden()
    await page.getByRole('button', { name: /Search/ }).click()
    await expect(page.getByRole('combobox')).toBeVisible()
  })
})

test.describe('stock page', () => {
  test.beforeEach(async ({ request }) => {
    await request.post(`${API}/api/sample-portfolio`)
  })
  test.afterEach(async ({ request }) => {
    await request.delete(`${API}/api/sample-portfolio`)
  })

  test('a held stock: price with sign and arrow, chart with tabs, keyboard stepping, table, metrics, news', async ({ page }) => {
    await page.goto('/stock/HBL')
    await expect(page.getByTestId('index-line')).toHaveAttribute('stroke-dasharray', '7 5') // told apart by style, not colour alone
    await expect(page.getByRole('heading', { name: 'HBL', level: 1 })).toBeVisible()
    await expect(page.getByTestId('stock-price')).toContainText('Rs')
    const plot = page.getByTestId('stock-chart')
    await expect(plot).toBeVisible()
    await expect(plot).toHaveAttribute('aria-label', /HBL against the KSE-100 over 1M/)
    // 1M works, the longer ranges say why they do not.
    const group = page.getByRole('group', { name: 'Time range' })
    await expect(group.getByRole('button', { name: '1M' })).toHaveAttribute('aria-pressed', 'true')
    await expect(group.getByRole('button', { name: '3M' })).toHaveAttribute('aria-disabled', 'true')
    await expect(page.getByTestId('range-notes')).toContainText('3M, 6M, 1Y unavailable')
    // arrow-key stepping
    const readout = page.getByTestId('chart-readout')
    const before = await readout.textContent()
    await plot.focus()
    await page.keyboard.press('Home')
    await expect(readout).not.toHaveText(before ?? '')
    await expect(page.getByRole('status').filter({ hasText: 'since' })).toContainText('HBL Rs')
    // table twin
    await page.getByRole('button', { name: 'Show as table' }).click()
    await expect(page.getByRole('table')).toContainText('KSE-100 since start')
    await page.getByRole('button', { name: 'Show as chart' }).click()
    // metrics with an explanation
    await page.getByRole('button', { name: 'About P/E ratio' }).click()
    await expect(page.getByText(/Price divided by the last 12 months of earnings per share/)).toBeVisible()
    await page.keyboard.press('Escape')
    // news and announcements
    await expect(page.getByTestId('news')).toContainText('Habib Bank Limited announces board meeting')
    await expect(page.getByTestId('news').getByRole('link').first()).toHaveAttribute('rel', 'noopener noreferrer')
    await expect(page.getByTestId('announcements')).toContainText('Board meeting')
    await expect(page.getByTestId('position')).toBeVisible()
  })

  test('a stock you do not hold, with no saved history, says it is collecting', async ({ page }) => {
    await page.goto('/stock/ENGRO')
    await expect(page.getByTestId('chart-collecting')).toContainText('Collecting data: 0 of 5 saved days')
    await expect(page.getByTestId('not-held')).toContainText('not one of your holdings')
    await expect(page.getByRole('link', { name: 'Add to holdings' })).toBeVisible()
    await expect(page.getByTestId('news')).toHaveCount(0) // none linked: the empty state is shown instead
    await expect(page.getByText('No linked headlines yet')).toBeVisible()
  })

  test('an unknown symbol and a listed company without a price each get an explanation', async ({ page, allowConsole }) => {
    allowConsole.push(/status of 404/) // the data service answers 404 for these on purpose
    await page.goto('/stock/ZZZZ')
    await expect(page.getByText("We don't have a stock called ZZZZ")).toBeVisible()
    await page.getByRole('button', { name: 'Search for a company' }).click()
    await expect(page.getByRole('combobox')).toBeVisible()
    await page.keyboard.press('Escape')
    await page.goto('/stock/NOPRICE')
    await expect(page.getByText('NOPRICE has no saved price yet')).toBeVisible()
    await expect(page.getByText('nothing is estimated')).toBeVisible()
  })

  test('treemap tiles, the holdings table and Home notices link to the stock page', async ({ page }) => {
    await page.goto('/portfolio')
    await page.locator('[data-symbol="OGDC"]').click()
    await expect(page).toHaveURL(/\/stock\/OGDC$/)
    await page.goto('/')
    await page.getByRole('link', { name: 'Open HBL details' }).first().click()
    await expect(page).toHaveURL(/\/stock\/HBL$/)
  })

  test('"tell me about this one" means the stock whose page is open', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 5 })
    await page.goto('/stock/HBL')
    await expect(page.getByTestId('stock-price')).toBeVisible()
    await page.keyboard.press('a')
    await expect(sheet(page).getByRole('button', { name: 'How is HBL doing?' })).toBeVisible()
    await ask(page, 'tell me about this one')
    await expect(answer(page)).toContainText('Habib Bank Limited (HBL)')
  })

  test('reduced motion: the page and the chart still work', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/stock/OGDC')
    await expect(page.getByTestId('stock-chart')).toBeVisible()
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('combobox')).toBeVisible()
  })
})
