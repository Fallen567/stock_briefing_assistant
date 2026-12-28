/** Phase 6: the audio briefing, driven the way a user would (keyboard, route changes, no voice, intro, reduced motion).
 * The browser's speech engine is replaced by a scripted one (see fakeSpeech.ts), so no real sound is made. */
import type { Page } from '@playwright/test'
import { API, expect, test } from './helpers.ts'
import { installFakeSpeech, speechLog, VOICES } from './fakeSpeech.ts'

const panel = (page: Page) => page.getByRole('region', { name: 'Audio briefing', exact: true })

/** Press Tab until the focused control has this accessible name (keyboard-only navigation). */
async function tabTo(page: Page, name: string, max = 90) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    const label = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null
      return el?.getAttribute('aria-label') || el?.textContent?.trim() || ''
    })
    if (label.startsWith(name)) return
  }
  throw new Error(`never reached "${name}" with the Tab key`)
}

test.describe('audio briefing', () => {
  test.beforeEach(async ({ request }) => {
    await request.post(`${API}/api/sample-portfolio`)
  })
  test.afterEach(async ({ request }) => {
    await request.delete(`${API}/api/sample-portfolio`)
  })

  test('keyboard only: B starts it, Tab reaches every control, Esc stops it and returns focus', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 60 })
    await page.goto('/')
    await expect(page.getByRole('button', { name: 'Play briefing' })).toBeVisible()
    await page.keyboard.press('b')
    await expect(panel(page)).toBeVisible()
    await expect(panel(page).getByRole('status')).toContainText('Playing')

    await tabTo(page, 'Pause')
    await page.keyboard.press('Space')
    await expect(panel(page).getByRole('status')).toContainText('Paused')

    await page.keyboard.press('Shift+Tab') // back to "Previous section"
    await tabTo(page, 'Next section')
    await page.keyboard.press('Enter')
    await expect(panel(page).locator('p').getByText('Your portfolio', { exact: true })).toBeVisible()
    await expect(panel(page).getByRole('status')).toContainText('Paused') // skipping while paused stays quiet

    await page.keyboard.press('Shift+Tab') // "Resume"
    await page.keyboard.press('Space')
    await expect(panel(page).getByRole('status')).toContainText('Playing')

    // Speed is a keyboard-operable select.
    await tabTo(page, 'Speaking speed')
    await page.keyboard.press('ArrowDown')
    expect((await speechLog(page)).overlaps).toBe(0)

    // Open the transcript with the keyboard, then Esc closes it first and a second Esc stops everything.
    await panel(page).getByRole('button', { name: 'Transcript' }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('transcript')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('transcript')).toBeHidden()
    await expect(panel(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(panel(page)).toBeHidden()
    await expect(page.locator('#play-briefing')).toBeFocused()
  })

  test('keeps playing, once and in order, when you change page', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 60 })
    await page.goto('/')
    await page.getByRole('button', { name: 'Play briefing' }).click()
    await expect(panel(page).getByRole('status')).toContainText('Playing')
    const before = (await speechLog(page)).spoken.length

    await page.getByRole('link', { name: 'Portfolio' }).first().click()
    await expect(page).toHaveURL(/\/portfolio$/)
    await page.getByRole('link', { name: 'Settings' }).first().click()
    await expect(page).toHaveURL(/\/settings$/)
    await expect(panel(page)).toBeVisible()
    await expect(panel(page).getByRole('status')).toContainText(/Playing|Finished/)
    await expect.poll(async () => (await speechLog(page)).spoken.length, { timeout: 15_000 }).toBeGreaterThan(before + 1) // it carried on
    const log = await speechLog(page)
    expect(log.overlaps).toBe(0)
    const texts = log.spoken.map((s) => s.text)
    expect(new Set(texts).size).toBe(texts.length) // no sentence was spoken twice
    expect(texts[0]).toMatch(/^The market is (open|closed)/)
  })

  test('no voice: says why, shows the text, never claims to be playing', async ({ page }) => {
    await installFakeSpeech(page, { voices: [] })
    await page.goto('/')
    await page.getByRole('button', { name: 'Play briefing' }).click()
    await expect(panel(page).getByRole('alert')).toContainText('No speech voices were found', { timeout: 6000 })
    await expect(panel(page).getByRole('status')).toContainText('Can’t play')
    await expect(panel(page).getByText('Playing')).toHaveCount(0)
    await expect(page.getByTestId('transcript')).toContainText('Information only, not investment advice.')
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
    expect((await speechLog(page)).spoken).toHaveLength(0)
  })

  test('a silent audio device is caught by the watchdog', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES, silent: true })
    await page.goto('/')
    await page.getByRole('button', { name: 'Play briefing' }).click()
    await expect(panel(page).getByRole('alert')).toContainText('did not start speaking', { timeout: 9000 })
    await expect(panel(page).getByText('Playing')).toHaveCount(0)
  })

  test('voices that arrive late are picked up', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES, voicesAfterMs: 400, msPerWord: 40 })
    await page.goto('/')
    await page.getByRole('button', { name: 'Play briefing' }).click()
    await expect(panel(page).getByRole('status')).toContainText('Playing', { timeout: 6000 })
    expect((await speechLog(page)).spoken[0].voice).toBe('Microsoft Asad Online (Natural)') // en-PK natural voice preferred
  })

  test('reduced motion: the speaking bars stand still', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 300 })
    await page.goto('/')
    await page.getByRole('button', { name: 'Play briefing' }).click()
    await expect(panel(page).getByRole('status')).toContainText('Playing')
    const bar = panel(page).locator('.speak-bar').first()
    await expect.poll(() => bar.evaluate((el) => getComputedStyle(el).animationName)).toBe('speak')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(() => bar.evaluate((el) => getComputedStyle(el).animationName)).toBe('none')
    await page.getByRole('button', { name: 'Pause briefing' }).click()
    await expect(panel(page).locator('[data-speaking="true"]')).toHaveCount(0)
  })

  test('voice, speed and length are remembered after a reload', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES })
    await page.goto('/settings')
    await page.getByLabel('Voice', { exact: true }).selectOption('alex')
    await page.getByRole('button', { name: '1.5×' }).click()
    await page.getByRole('button', { name: /^Short/ }).click()
    await page.reload()
    await expect(page.getByLabel('Voice', { exact: true })).toHaveValue('alex')
    await expect(page.getByRole('button', { name: '1.5×' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: /^Short/ })).toHaveAttribute('aria-pressed', 'true')
    await page.getByRole('button', { name: 'Test voice' }).click()
    await expect.poll(async () => (await speechLog(page)).spoken.at(-1)?.text ?? '').toContain('This is how the briefing will sound')
    await page.getByRole('button', { name: 'Play briefing' }).click()
    await expect.poll(async () => (await speechLog(page)).spoken.length).toBeGreaterThan(1)
    const first = (await speechLog(page)).spoken.at(-1)!
    expect(first.rate).toBe(1.5)
    expect(first.voice).toBe('Alex')
    // short briefing: fewer sentences than standard
    await page.getByRole('button', { name: 'Transcript' }).click()
    const short = await page.getByTestId('transcript').getByRole('button').count()
    expect(short).toBeLessThan(12)
  })

  test('on a phone the open player never covers the end of the page or a focused control', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 200 })
    await page.goto('/settings')
    await page.getByRole('button', { name: 'Play briefing' }).click()
    await panel(page).getByRole('button', { name: 'Transcript' }).click()
    await expect(page.getByTestId('transcript')).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.waitForTimeout(300)
    const gap = await page.evaluate(() => {
      const top = (document.querySelector('section[aria-label="Audio briefing"]')!.closest('.fixed') as HTMLElement).getBoundingClientRect().top
      const end = document.querySelector('footer')!.getBoundingClientRect().bottom
      return top - end
    })
    expect(gap, 'the page footer must end above the player').toBeGreaterThanOrEqual(0)
    // A control that is focused with the keyboard scrolls into view above the player, not under it.
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.getByRole('button', { name: 'Show the list' }).focus()
    await page.waitForTimeout(300)
    const covered = await page.evaluate(() => {
      const box = document.activeElement!.getBoundingClientRect()
      const top = (document.querySelector('section[aria-label="Audio briefing"]')!.closest('.fixed') as HTMLElement).getBoundingClientRect().top
      return box.bottom > top
    })
    expect(covered).toBe(false)
  })

  test('clicking a sentence in the transcript starts playing from there', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 150 })
    await page.goto('/')
    await page.getByRole('button', { name: 'Play briefing' }).click()
    await panel(page).getByRole('button', { name: 'Transcript' }).click()
    const lines = page.getByTestId('transcript').getByRole('button')
    const n = await lines.count()
    const target = lines.nth(n - 2)
    const text = (await target.textContent()) ?? ''
    await target.click()
    await expect(target).toHaveAttribute('aria-current', 'true')
    await expect.poll(async () => (await speechLog(page)).spoken.at(-1)?.text.length ?? 0).toBeGreaterThan(5)
    expect(text.length).toBeGreaterThan(5)
    expect((await speechLog(page)).overlaps).toBe(0)
  })
})

test.describe('first-run intro', () => {
  test.use({ introSeen: false })
  test.beforeEach(({ allowConsole }) => {
    // Chromium reads back the landing page's WebGL surface during capture.
    allowConsole.push(/GL Driver Message.*GPU stall due to ReadPixels/)
  })

  test('three steps, focus stays inside, theme and voice can be chosen, and it can be skipped or reopened', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES })
    await page.goto('/')
    await expect(page).toHaveURL(/\/welcome$/) // a first visit starts at the landing page
    // Device portfolios skip setup on entry. The introduction is available in Settings.
    await page.getByTestId('welcome-enter-top').click()
    await expect(page.getByTestId('greeting')).toBeVisible()
    await page.goto('/settings')
    await page.getByRole('button', { name: 'Show the introduction again' }).click()
    const dialog = page.getByRole('dialog', { name: 'Welcome to PSX Briefing' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('Step 1 of 3')
    await expect(dialog).toContainText('read or listen to')

    // Focus is trapped: Tab many times and it never leaves the dialog.
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true)
    }
    await dialog.getByRole('button', { name: 'Next' }).click()
    await expect(dialog).toContainText('Step 2 of 3')
    await expect(dialog).toContainText('Information only, not investment advice.')
    await dialog.getByRole('button', { name: 'Next' }).click()
    await expect(dialog).toContainText('Step 3 of 3')
    await dialog.getByRole('button', { name: 'Dark' }).click()
    await expect(page.locator('html')).toHaveClass(/dark/)
    await dialog.getByRole('button', { name: 'Test voice' }).click()
    await expect.poll(async () => (await speechLog(page)).spoken.length).toBe(1) // only on request: nothing spoke before
    await dialog.getByRole('button', { name: 'Done' }).click()
    await expect(dialog).toBeHidden()

    await page.reload()
    await expect(page.getByRole('button', { name: 'Play briefing' })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0) // seen once, not shown again

    await page.goto('/settings')
    await page.getByRole('button', { name: 'Show the introduction again' }).click()
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('Step 1 of 3')
    await dialog.getByRole('button', { name: 'Skip intro' }).click()
    await expect(dialog).toBeHidden()

    await page.getByRole('button', { name: 'Show the introduction again' }).click()
    await page.keyboard.press('Escape') // Esc is "skip"
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('button', { name: 'Show the introduction again' })).toBeFocused()
  })

  test('it never plays anything by itself', async ({ page }) => {
    await installFakeSpeech(page, { voices: VOICES })
    await page.goto('/welcome')
    await page.waitForTimeout(500)
    await page.getByTestId('welcome-enter').click()
    await expect(page.getByRole('dialog', { name: 'Import from CSV' })).toBeVisible()
    await page.waitForTimeout(800)
    expect((await speechLog(page)).spoken).toHaveLength(0)
  })
})
