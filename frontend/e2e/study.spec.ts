/**
 * Phase 9: study mode and the SUS questionnaire, end to end. All data here is made up by the test (a participant "P07"
 * and scripted clicks); no real participant is involved. The browser's own storage is the only place data goes.
 */
import type { Page } from '@playwright/test'
import { installFakeSpeech, VOICES } from './fakeSpeech.ts'
import { installFakeVoice, say } from './fakeVoice.ts'
import { API, expect, test } from './helpers.ts'
import { ready } from './kb.ts'

const stored = (page: Page) => page.evaluate(() => localStorage.getItem('study.v1'))
const parsed = async (page: Page) => JSON.parse((await stored(page)) ?? 'null')

async function startSession(page: Page, code = 'P07') {
  await page.goto('/study')
  await page.getByTestId('study-consent-yes').click()
  await page.getByLabel('Participant code').fill(code)
  await page.getByTestId('study-start-session').click()
  await expect(page.getByTestId('study-bar')).toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    // Every test starts with no study data (init scripts run on each load, so only clear once per tab).
    try {
      if (!sessionStorage.getItem('study.test.cleared')) {
        localStorage.removeItem('study.v1')
        sessionStorage.setItem('study.test.cleared', '1')
      }
    } catch {
      /* blocked */
    }
  })
})

test('it is off by default: browsing records nothing, and the study bar is not shown', async ({ page, request }) => {
  await request.post(`${API}/api/sample-portfolio`)
  await page.goto('/')
  await ready(page)
  await page.getByRole('link', { name: 'Portfolio' }).first().click()
  await page.getByRole('link', { name: 'Settings' }).first().click()
  await expect(page.getByTestId('open-study')).toBeVisible()
  await expect(page.getByTestId('study-bar')).toHaveCount(0)
  expect(await stored(page)).toBeNull()
})

test('opened from Settings: consent first, a name is refused, a code starts the session, Home keeps its blocks', async ({ page, request }) => {
  await request.post(`${API}/api/sample-portfolio`)
  await page.goto('/')
  await ready(page)
  const blocksBefore = await page.getByRole('main').getByRole('region').count()
  await page.goto('/settings')
  await page.getByTestId('open-study').click()
  await expect(page).toHaveTitle('Usability study · PSX Briefing')
  const consent = page.getByTestId('study-consent')
  await expect(consent).toContainText('Never your name')
  await expect(consent).toContainText('never recorded')
  await expect(page.getByLabel('Participant code')).toHaveCount(0) // nothing to set up before consent
  await page.getByTestId('study-consent-yes').click()

  await page.getByLabel('Participant code').fill('Sara')
  await page.getByTestId('study-start-session').click()
  await expect(page.getByTestId('code-problem')).toContainText('Please do not use a name')
  await expect(page.getByTestId('study-bar')).toHaveCount(0)
  await page.getByLabel('Participant code').fill('p07')
  await page.getByTestId('study-start-session').click()

  const bar = page.getByTestId('study-bar')
  await expect(bar).toContainText('Study running')
  await expect(bar).toContainText('P07')
  // It does not cover Home: still the same blocks, and the dock's Play button is clickable at its centre.
  await page.getByRole('link', { name: 'Choose the next task' }).click()
  await page.goto('/')
  await ready(page)
  expect(await page.getByRole('main').getByRole('region').count()).toBe(blocksBefore)
  const play = page.getByRole('button', { name: 'Play briefing' })
  const hit = await play.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return !!top && el.contains(top)
  })
  expect(hit).toBe(true)
  const header = await page.locator('header').boundingBox()
  const main = await page.locator('main h1').boundingBox()
  expect(main!.y).toBeGreaterThanOrEqual(header!.y + header!.height - 1) // the page heading starts below the sticky header
})

test('a task is timed, rated and saved; events are coarse and hold no holdings, symbols, amounts or question text', async ({ page, request }) => {
  test.setTimeout(90_000)
  await request.post(`${API}/api/sample-portfolio`)
  await installFakeSpeech(page, { voices: VOICES, msPerWord: 15 })
  await installFakeVoice(page, { loudness: 0.4 })
  await startSession(page)

  await page.getByTestId('study-start-T1').click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByTestId('study-task-label')).toContainText('Task 1 of 7')
  await ready(page)
  // A pointer click, a keyboard activation, a shortcut, a typed question and a spoken question.
  await page.getByRole('link', { name: 'Portfolio' }).first().click()
  await page.keyboard.press('g')
  await page.keyboard.press('h')
  const play = page.getByRole('button', { name: 'Play briefing' })
  await play.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('a')
  await page.getByLabel('Type your question').fill('should I buy OGDC for 5000 rupees')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Ask' }).getByRole('region', { name: 'Answer' })).toBeVisible()
  await page.getByRole('button', { name: 'Speak a question' }).click()
  await say(page, 'How is Lucky Cement doing', true)
  await expect(page.getByTestId('heard')).toContainText('Lucky Cement')
  await page.keyboard.press('Escape')

  // Finish: the rating is required for "done", the count of mistakes is validated.
  await page.getByTestId('study-done').click()
  const rating = page.getByRole('dialog', { name: 'Task finished' })
  await rating.getByTestId('rating-save').click()
  await expect(page.getByTestId('rating-problem')).toContainText('choose how easy or difficult')
  await rating.locator('input[name="seq"][value="6"]').check() // "Easy", 6 of 7
  await rating.getByLabel('Mistakes during this task').fill('2')
  await rating.getByTestId('rating-save').click()
  await expect(page).toHaveURL(/\/study$/)
  await expect(page.getByTestId('study-result-T1')).toContainText(/Finished in .*ease 6 of 7, 2 mistakes/)

  // Give up on task 2 (no rating needed).
  await page.getByTestId('study-start-T2').click()
  await page.getByTestId('study-giveup').click()
  await page.getByRole('dialog', { name: 'You gave up on this task' }).getByTestId('rating-save').click()
  await expect(page.getByTestId('study-result-T2')).toContainText('Gave up')

  const raw = (await stored(page))!
  const data = JSON.parse(raw)
  expect(data.results).toHaveLength(2)
  expect(data.results[0]).toMatchObject({ task: 'T1', outcome: 'done', seq: 6, errors: 2 })
  expect(data.results[0].durationMs).toBeGreaterThan(0)
  expect(data.results[1]).toMatchObject({ task: 'T2', outcome: 'gave_up', seq: null })
  const kinds = new Set(data.events.map((e: { kind: string }) => e.kind))
  for (const k of ['study_start', 'task_start', 'page_view', 'click', 'shortcut', 'ask_submit', 'task_end']) expect(kinds, k).toContain(k)
  const mods = data.events.filter((e: { modality: string }) => e.modality).map((e: { modality: string; kind: string; target: string }) => `${e.kind}:${e.target}:${e.modality}`)
  expect(mods.some((m: string) => m.startsWith('ask_submit:ask-voice:voice'))).toBe(true)
  expect(mods.some((m: string) => m.startsWith('ask_submit:ask-typed:keyboard'))).toBe(true)
  expect(data.events.some((e: { kind: string; modality: string }) => e.kind === 'click' && e.modality === 'pointer')).toBe(true)
  expect(data.events.some((e: { kind: string; modality: string }) => e.kind === 'click' && e.modality === 'keyboard')).toBe(true)
  // Privacy: nothing the user typed or said, no symbols, no amounts, no holdings.
  expect(raw).not.toMatch(/OGDC|HBL|LUCK|Lucky|5000|should I buy|rupees|shares|Rs /i)
  expect(data.events.map((e: { target: string }) => e.target).filter((t: string) => t.startsWith('/stock'))).toEqual([])
})

test('the study survives a reload, and Stop ends all recording', async ({ page }) => {
  await startSession(page)
  await page.getByTestId('study-start-T1').click()
  await ready(page)
  await page.reload()
  await expect(page.getByTestId('study-task-label')).toContainText('Task 1 of 7')
  await page.getByRole('link', { name: 'Settings' }).first().click()
  const before = (await parsed(page)).events.length
  expect(before).toBeGreaterThan(1)

  await page.getByTestId('study-stop').click()
  await page.getByTestId('study-stop-confirm').click()
  await expect(page.getByTestId('study-bar')).toHaveCount(0)
  const after = (await parsed(page)).events.length
  await page.getByRole('link', { name: 'Portfolio' }).first().click()
  await page.getByRole('link', { name: 'Holdings' }).first().click()
  expect((await parsed(page)).events.length).toBe(after) // nothing more is logged
  expect(after).toBeGreaterThanOrEqual(before) // the stop itself is the last event
})

test('SUS: ten radios per statement set, nothing pre-selected, the missing ones are named, the score is right and not a percentage', async ({ page }) => {
  await startSession(page, 'P08')
  const form = page.getByTestId('sus-form')
  await expect(form.getByRole('radio')).toHaveCount(50)
  expect(await form.getByRole('radio', { checked: true }).count()).toBe(0)
  await expect(form.getByRole('group').first()).toContainText('I think that I would like to use this system frequently.')

  // Answer 1,2,4,5,6,8,9,10 with the keyboard-friendly radios, leave 3 and 7.
  const answer = (n: number, v: number) => page.getByTestId(`sus-item-${n}`).getByRole('radio').nth(v - 1).check()
  const picks: Record<number, number> = { 1: 4, 2: 2, 4: 1, 5: 4, 6: 2, 8: 2, 9: 5, 10: 1 }
  for (const [n, v] of Object.entries(picks)) await answer(Number(n), v)
  await page.getByTestId('sus-save').click()
  await expect(page.getByTestId('sus-problem')).toContainText('Statements 3 and 7 have no answer yet')
  await expect(page.getByTestId('sus-item-3').getByRole('radio').first()).toBeFocused()
  expect((await parsed(page)).sus).toEqual([])

  await answer(3, 5)
  await answer(7, 4)
  await page.getByTestId('sus-save').click()
  // 4,2,5,1,4,2,4,2,5,1 is the hand-worked example in sus.test.ts: 85
  await expect(page.getByTestId('sus-score')).toHaveText('85')
  await expect(page.getByTestId('sus-result')).toContainText('not a percentage')
  expect((await parsed(page)).sus[0].score).toBe(85)
})

test('CSV export has the documented columns, correct quoting and the SUS rows; delete-all asks first', async ({ page }) => {
  await startSession(page, 'P09')
  await page.getByTestId('study-start-T1').click()
  await page.getByTestId('study-done').click()
  await page.getByRole('dialog', { name: 'Task finished' }).locator('input[name="seq"][value="7"]').check()
  await page.getByTestId('rating-save').click()
  for (let n = 1; n <= 10; n++) await page.getByTestId(`sus-item-${n}`).getByRole('radio').nth(n % 2 === 1 ? 4 : 0).check() // best answers
  await page.getByTestId('sus-save').click()
  await expect(page.getByTestId('sus-score')).toHaveText('100')

  const download = page.waitForEvent('download')
  await page.getByTestId('study-export').click()
  const file = await download
  expect(file.suggestedFilename()).toBe('psx-briefing-study.csv')
  const text = await (await import('node:fs/promises')).readFile((await file.path())!, 'utf8')
  const lines = text.trim().split('\r\n')
  expect(lines[0]).toBe('record_type,participant,condition,order,task_id,timestamp_utc,event,target,modality,outcome,duration_ms,seq_1_7,errors,sus_item,sus_response,sus_score')
  expect(lines.every((l) => l.split(',').length === 16)).toBe(true)
  expect(lines.filter((l) => l.startsWith('sus_item,P09,quiet,listed'))).toHaveLength(10)
  expect(lines.some((l) => l.startsWith('sus_total,P09,quiet,listed') && l.endsWith(',100'))).toBe(true)
  expect(lines.some((l) => l.startsWith('task,P09,quiet,listed,T1,') && l.includes(',task_result,') && l.includes(',done,'))).toBe(true)

  // Delete all: cancel keeps everything, confirm removes it.
  await page.getByTestId('study-delete').click()
  const dialog = page.getByRole('dialog', { name: 'Delete all study data?' })
  await dialog.getByRole('button', { name: 'Keep the data' }).click()
  expect(await stored(page)).not.toBeNull()
  await page.getByTestId('study-delete').click()
  await page.getByTestId('study-delete-confirm').click()
  await expect(page.getByTestId('study-consent')).toBeVisible()
  expect(await stored(page)).toBeNull()
  await expect(page.getByTestId('study-bar')).toHaveCount(0)
})

test('storage blocked: it still works in memory and says the data will be lost', async ({ page }) => {
  await page.addInitScript(() => {
    const block = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    // Only the study key is refused, so the rest of the app (theme, intro) behaves as before.
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (k: string, v: string) {
      if (k === 'study.v1') block()
      return set.call(this, k, v)
    }
  })
  await startSession(page, 'P10')
  await expect(page.getByTestId('study-storage-warning')).toContainText('lost when you reload or close this tab')
  await page.getByTestId('study-start-T1').click()
  await expect(page.getByTestId('study-task-label')).toBeVisible()
  expect(await stored(page)).toBeNull()
})
