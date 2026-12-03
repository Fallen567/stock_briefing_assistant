/**
 * Phase 9: axe-core on every route and key state of the app (short seed), in light, dark, high contrast and on a phone.
 * Zero serious or critical findings are allowed, and so is any moderate or minor one that is not accepted with a reason.
 * The states that need the long seed (drawn heatmap, scatter, candles) are in a11y.long.spec.ts.
 */
import type { Page } from '@playwright/test'
import { ACCEPTED, audit, A11Y_VARIANTS, expectClean, saveReport, type Finding } from './a11y.ts'
import { installFakeSpeech, VOICES } from './fakeSpeech.ts'
import { API, expect, test } from './helpers.ts'
import { applyVariantSettings } from './shots8.ts'

const sample = (request: import('@playwright/test').APIRequestContext) => request.post(`${API}/api/sample-portfolio`)
const askSheet = (page: Page) => page.getByRole('dialog', { name: 'Ask' })

interface State {
  name: string
  /** Puts the app into the state to audit. */
  go: (page: Page) => Promise<void>
  /** Needs the sample portfolio (otherwise the portfolio is empty). */
  sample?: boolean
}

const STATES: State[] = [
  // ---- empty portfolio ----
  { name: 'home-empty', go: async (p) => { await p.goto('/'); await expect(p.getByText('Add your first holding')).toBeVisible() } },
  { name: 'holdings-empty', go: async (p) => { await p.goto('/holdings'); await expect(p.getByText('No holdings yet')).toBeVisible() } },
  {
    name: 'add-dialog-empty-errors',
    go: async (p) => {
      await p.goto('/holdings')
      await p.getByRole('button', { name: 'Add holding' }).first().click()
      const d = p.getByRole('dialog', { name: 'Add a holding' })
      await d.getByRole('button', { name: 'Add holding' }).click()
      await expect(d.locator('[aria-invalid="true"]').first()).toBeVisible()
    },
  },
  {
    name: 'add-dialog-search-open',
    go: async (p) => {
      await p.goto('/holdings')
      await p.getByRole('button', { name: 'Add holding' }).first().click()
      const d = p.getByRole('dialog', { name: 'Add a holding' })
      await d.getByRole('combobox', { name: 'Company' }).fill('lucky')
      await expect(d.getByRole('option').first()).toBeVisible()
    },
  },
  {
    name: 'import-dialog-preview',
    go: async (p) => {
      await p.goto('/holdings')
      await p.getByRole('button', { name: 'Import CSV' }).click()
      const d = p.getByRole('dialog', { name: 'Import from CSV' })
      await d.getByLabel('Or paste the rows').fill('symbol,shares,buy_price,buy_date\nOGDC,100,250,2025-01-15\nNOPE,5,10,2025-01-15')
      await d.getByRole('button', { name: 'Check rows' }).click()
      await expect(d.getByText(/row ready to import/)).toBeVisible()
    },
  },
  { name: 'stock-unknown', go: async (p) => { await p.goto('/stock/ZZZZ'); await expect(p.getByText(/We don.t have a stock called/)).toBeVisible() } },
  { name: 'stock-no-price', go: async (p) => { await p.goto('/stock/NOPRICE'); await expect(p.getByText(/has no saved price yet/)).toBeVisible() } },
  { name: 'not-found', go: async (p) => { await p.goto('/nowhere'); await expect(p.getByRole('heading', { name: 'Page not found' })).toBeVisible() } },
  {
    name: 'settings',
    go: async (p) => { await p.goto('/settings'); await expect(p.getByTestId('reset-settings')).toBeVisible() },
  },
  {
    name: 'settings-reset-dialog',
    go: async (p) => {
      await p.goto('/settings')
      await p.getByTestId('reset-settings').click()
      await expect(p.getByRole('dialog', { name: 'Reset all settings?' })).toBeVisible()
    },
  },
  {
    name: 'shortcuts-dialog',
    go: async (p) => { await p.goto('/'); await expect(p.locator('main h1')).toBeVisible(); await p.keyboard.press('?'); await expect(p.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible() },
  },
  {
    name: 'command-palette-results',
    go: async (p) => {
      await p.goto('/')
      await expect(p.locator('main h1')).toBeVisible()
      await p.keyboard.press('Control+k')
      await p.getByTestId('palette-input').fill('lucky')
      await expect(p.getByRole('option').first()).toBeVisible()
    },
  },
  {
    name: 'ask-idle',
    go: async (p) => { await p.goto('/'); await expect(p.locator('main h1')).toBeVisible(); await p.keyboard.press('a'); await expect(askSheet(p)).toBeVisible() },
  },
  {
    name: 'ask-refusal',
    go: async (p) => {
      await p.goto('/')
      await expect(p.locator('main h1')).toBeVisible()
      await p.keyboard.press('a')
      await p.getByLabel('Type your question').fill('should I buy OGDC')
      await p.keyboard.press('Enter')
      await expect(askSheet(p).getByRole('region', { name: 'Answer' })).toContainText("can't tell you what to do")
    },
  },
  {
    name: 'ask-offline-error',
    go: async (p) => {
      await p.goto('/')
      await expect(p.locator('main h1')).toBeVisible()
      await p.keyboard.press('a')
      await p.route('**/api/ask', (r) => r.abort())
      await p.getByLabel('Type your question').fill('how is my portfolio doing')
      await p.keyboard.press('Enter')
      await expect(p.getByTestId('ask-error')).toBeVisible()
      await p.unroute('**/api/ask')
    },
  },
  {
    name: 'service-down',
    go: async (p) => {
      await p.route('**/health', (r) => r.abort())
      await p.route('**/api/**', (r) => r.abort())
      await p.goto('/')
      await expect(p.getByText('Can’t reach the data service')).toBeVisible()
    },
  },
  {
    name: 'device-offline',
    go: async (p) => {
      await p.goto('/')
      await p.context().setOffline(true)
      await expect(p.getByTestId('offline-notice')).toBeVisible()
    },
  },

  // ---- study screens ----
  {
    name: 'study-consent',
    go: async (p) => { await p.goto('/study'); await expect(p.getByTestId('study-consent')).toBeVisible() },
  },
  {
    name: 'study-setup-problem',
    go: async (p) => {
      await p.goto('/study')
      await p.getByTestId('study-consent-yes').click()
      await p.getByTestId('study-start-session').click()
      await expect(p.getByTestId('code-problem')).toBeVisible()
    },
  },
  {
    name: 'study-tasks-and-sus',
    go: async (p) => {
      await p.goto('/study')
      await p.getByTestId('study-consent-yes').click()
      await p.getByLabel('Participant code').fill('P01')
      await p.getByTestId('study-start-session').click()
      await expect(p.getByTestId('study-bar')).toBeVisible()
      await p.getByTestId('sus-save').click() // shows the "missing statements" message
      await expect(p.getByTestId('sus-problem')).toBeVisible()
    },
  },
  {
    name: 'study-task-running-and-rating',
    go: async (p) => {
      await p.goto('/study')
      await p.getByTestId('study-consent-yes').click()
      await p.getByLabel('Participant code').fill('P02')
      await p.getByTestId('study-start-session').click()
      await p.getByTestId('study-start-T1').click()
      await expect(p.getByTestId('study-task-label')).toBeVisible()
      await p.getByTestId('study-done').click()
      await expect(p.getByRole('dialog', { name: 'Task finished' })).toBeVisible()
    },
  },
  {
    name: 'study-delete-dialog',
    go: async (p) => {
      await p.goto('/study')
      await p.getByTestId('study-consent-yes').click()
      await p.getByTestId('study-delete').click()
      await expect(p.getByRole('dialog', { name: 'Delete all study data?' })).toBeVisible()
    },
  },

  // ---- with the sample portfolio ----
  { name: 'home', sample: true, go: async (p) => { await p.goto('/'); await expect(p.getByRole('region', { name: 'Your portfolio' })).toBeVisible() } },
  {
    name: 'home-popover',
    sample: true,
    go: async (p) => {
      await p.goto('/')
      await p.getByRole('region', { name: 'Needs attention' }).getByRole('button', { name: 'Which checks are waiting' }).click()
      await expect(p.locator('.popover-content')).toBeVisible()
    },
  },
  { name: 'holdings', sample: true, go: async (p) => { await p.goto('/holdings'); await expect(p.getByRole('button', { name: /Edit OGDC/ })).toBeVisible() } },
  {
    name: 'edit-dialog',
    sample: true,
    go: async (p) => {
      await p.goto('/holdings')
      await p.getByRole('button', { name: /Edit OGDC/ }).click()
      await expect(p.getByRole('dialog', { name: 'Edit OGDC' })).toBeVisible()
    },
  },
  {
    name: 'holdings-delete-toast',
    sample: true,
    go: async (p) => {
      await p.goto('/holdings')
      await p.getByRole('button', { name: /Delete FFC/ }).click()
      await expect(p.getByRole('button', { name: 'Undo' })).toBeVisible()
    },
  },
  { name: 'portfolio', sample: true, go: async (p) => { await p.goto('/portfolio'); await expect(p.getByRole('group', { name: /stocks in \d+ sectors/ })).toBeVisible() } },
  {
    name: 'portfolio-tables',
    sample: true,
    go: async (p) => {
      await p.goto('/portfolio')
      await p.getByRole('region', { name: 'Where your money is' }).getByRole('button', { name: 'Show as table' }).click()
      await expect(p.getByTestId('treemap-table')).toBeVisible()
    },
  },
  {
    name: 'portfolio-why-it-moved',
    sample: true,
    go: async (p) => {
      await p.goto('/portfolio')
      await p.getByRole('button', { name: 'Explain in words' }).first().click()
    },
  },
  { name: 'portfolio-relationships-collecting', sample: true, go: async (p) => { await p.goto('/portfolio?view=relationships'); await expect(p.getByTestId('collecting').first()).toBeVisible() } },
  { name: 'portfolio-notices-calendar', sample: true, go: async (p) => { await p.goto('/portfolio?view=notices'); await expect(p.getByTestId('cal-honesty')).toBeVisible() } },
  {
    name: 'portfolio-notices-list-and-day',
    sample: true,
    go: async (p) => {
      await p.goto('/portfolio?view=notices')
      const withNotice = p.locator('[data-testid="day-cell"]:not([data-count="0"])').first()
      if (await withNotice.isVisible()) {
        await withNotice.click()
        await expect(p.getByTestId('day-detail')).toBeVisible()
      }
      await p.getByRole('button', { name: 'List' }).click().catch(() => undefined)
    },
  },
  { name: 'stock-line', sample: true, go: async (p) => { await p.goto('/stock/OGDC'); await expect(p.getByTestId('stock-price')).toBeVisible() } },
  {
    name: 'stock-table-and-popover',
    sample: true,
    go: async (p) => {
      await p.goto('/stock/OGDC')
      await expect(p.getByTestId('stock-price')).toBeVisible()
      await p.getByRole('button', { name: 'Show as table' }).first().click()
      await p.getByRole('button', { name: /About 52-week range|About P\/E/ }).first().click()
      await expect(p.locator('.popover-content')).toBeVisible()
    },
  },
  {
    name: 'stock-candles-unavailable',
    sample: true,
    go: async (p) => {
      await p.goto('/stock/OGDC')
      await p.getByRole('group', { name: 'Chart style' }).getByRole('button', { name: 'Candlestick' }).click()
      await expect(p.getByTestId('candles-unavailable')).toBeVisible()
    },
  },
  {
    name: 'briefing-transcript',
    sample: true,
    go: async (p) => {
      await p.goto('/')
      await p.getByRole('button', { name: 'Play briefing' }).click()
      await expect(p.getByRole('region', { name: 'Audio briefing', exact: true }).getByRole('status')).toContainText(/Playing/)
      await p.getByRole('region', { name: 'Audio briefing', exact: true }).getByRole('button', { name: 'Transcript' }).click()
      await expect(p.getByTestId('transcript')).toBeVisible()
    },
  },
  {
    name: 'ask-answer',
    sample: true,
    go: async (p) => {
      await p.goto('/')
      await expect(p.locator('main h1')).toBeVisible()
      await p.keyboard.press('a')
      await p.getByLabel('Type your question').fill('how is my portfolio doing')
      await p.keyboard.press('Enter')
      await expect(askSheet(p).getByRole('region', { name: 'Answer' })).toContainText('Your portfolio is')
    },
  },
  {
    name: 'ask-candidates',
    sample: true,
    go: async (p) => {
      await p.goto('/')
      await expect(p.locator('main h1')).toBeVisible()
      await p.keyboard.press('a')
      await p.getByLabel('Type your question').fill('engro')
      await p.keyboard.press('Enter')
      await expect(askSheet(p).getByRole('list', { name: 'Companies that fit' })).toBeVisible()
    },
  },
  {
    // Last on purpose: it adds a holding that sits at its daily price limit, so Home shows a "needs attention" card.
    name: 'home-attention-expanded',
    sample: true,
    go: async (p) => {
      await p.request.post(`${API}/api/holdings`, { data: { symbol: 'BAFL', shares: 500, buy_price: 50, buy_date: '2025-06-02' } })
      await p.goto('/')
      const card = p.getByTestId('attention-card')
      await expect(card).toHaveCount(1)
      await card.getByRole('button').first().click()
      await expect(card.getByTestId('attribution')).toBeVisible()
      await card.getByRole('button', { name: 'How we know' }).click()
      await expect(p.locator('.popover-content')).toBeVisible()
    },
  },
]

for (const v of A11Y_VARIANTS) {
  test(`axe: every state, ${v.id}`, async ({ page, request, allowConsole }) => {
    test.setTimeout(600_000)
    page.setDefaultTimeout(15_000) // a state that cannot be reached fails in seconds, not minutes
    // Some states are errors on purpose (unknown stock, service down, offline): the browser logs the failed requests.
    allowConsole.push(/Failed to load resource|net::ERR|Could not reach/)
    await page.setViewportSize(v.size)
    await page.emulateMedia({ colorScheme: v.scheme })
    await applyVariantSettings(page, v)
    await installFakeSpeech(page, { voices: VOICES, msPerWord: 40 })
    const findings: Finding[] = []
    let usingSample: boolean | null = null
    for (const s of STATES) {
      if (process.env.A11Y_ONLY && !s.name.includes(process.env.A11Y_ONLY)) continue
      const wantSample = !!s.sample
      if (usingSample !== wantSample) {
        const { holdings } = (await (await request.get(`${API}/api/holdings`)).json()) as { holdings: { id: number }[] }
        for (const lot of holdings) await request.delete(`${API}/api/holdings/${lot.id}`)
        if (wantSample) await sample(request)
        usingSample = wantSample
      }
      await page.evaluate(() => {
        try {
          localStorage.removeItem('study.v1')
        } catch {
          /* blocked */
        }
      }).catch(() => undefined)
      const t0 = Date.now()
      await s.go(page)
      const t1 = Date.now()
      findings.push(...(await audit(page, s.name)))
      console.log(`[axe ${v.id}] ${s.name}: go ${t1 - t0} ms, audit ${Date.now() - t1} ms`)
      await page.context().setOffline(false)
      await page.unroute('**/health').catch(() => undefined)
      await page.unroute('**/api/**').catch(() => undefined)
    }
    saveReport('main', v.id, STATES.length, findings)
    expectClean(findings, ACCEPTED)
  })
}
