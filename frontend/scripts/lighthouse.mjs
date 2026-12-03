/**
 * Lighthouse against a PRODUCTION build, on its own ports and its own throw-away database (nothing of yours is touched,
 * nothing is fetched from PSX).
 *
 *   npm run lighthouse                 5 runs of each page, desktop and mobile settings
 *   npm run lighthouse -- --runs 3     fewer runs
 *   npm run lighthouse -- --pages home --form mobile
 *   npm run lighthouse -- --first-run  also measure Home on a first visit (the intro dialog is showing)
 *
 * What it does: builds the app into dist-lh (API address baked in as http://localhost:8020), builds a seed database from the
 * saved PSX pages (backend/tests/e2e_seed.py, file name must contain "e2e"), starts the API on 8020 with the scheduler OFF, adds the
 * sample portfolio, serves the build on 5190, drives Playwright's Chromium through Lighthouse, prints the MEDIAN of the runs
 * (and min / max), writes lighthouse-report/lighthouse-latest.json, and stops everything it started.
 *
 * The bar (PLAN section 8, phase 9): accessibility >= 95 and performance >= 85 on Home, Portfolio and a stock page. The script
 * exits with 1 when a median misses it, and prints which audits cost the most points, so nothing is hidden.
 */
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const FRONTEND = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BACKEND = resolve(FRONTEND, '..', 'backend')
const API_PORT = 8020
const WEB_PORT = 5190
const DEBUG_PORT = 9333
const API = `http://localhost:${API_PORT}`
const WEB = `http://localhost:${WEB_PORT}`
const BAR = { accessibility: 95, performance: 85 }

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i === -1 ? fallback : args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true
}
const RUNS = Number(flag('runs', 5))
const ALL_PAGES = { home: '/', portfolio: '/portfolio', stock: '/stock/OGDC' }
const pages = String(flag('pages', Object.keys(ALL_PAGES).join(','))).split(',').filter((p) => ALL_PAGES[p])
const forms = String(flag('form', 'desktop,mobile')).split(',').filter((f) => f === 'desktop' || f === 'mobile')
const FIRST_RUN = args.includes('--first-run')

const children = []
function start(command, argv, options) {
  const child = spawn(command, argv, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', ...options })
  children.push(child)
  child.stdout.on('data', () => {})
  child.stderr.on('data', () => {})
  return child
}
function stopAll() {
  for (const c of children) {
    try {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' })
      else c.kill('SIGTERM')
    } catch {
      /* already gone */
    }
  }
}
process.on('exit', stopAll)
process.on('SIGINT', () => process.exit(130))

async function waitFor(url, what, ms = 90_000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`${what} did not start at ${url}`)
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

async function main() {
  console.log(`Lighthouse: ${RUNS} run(s) each of ${pages.join(', ')} on ${forms.join(' and ')} settings (production build, API ${API_PORT}, web ${WEB_PORT}).`)
  const env = { ...process.env, DATABASE_PATH: 'data/e2e_lighthouse.db', RUN_SCHEDULER: 'false', HISTORY_SOURCE: 'off', FRONTEND_ORIGIN: WEB }
  const seed = spawnSync('python', ['-m', 'tests.e2e_seed'], { cwd: BACKEND, env, encoding: 'utf8' })
  if (seed.status !== 0) throw new Error(`seeding failed:\n${seed.stdout}\n${seed.stderr}`)
  start('python', ['-m', 'uvicorn', 'app.main:app', '--port', String(API_PORT)], { cwd: BACKEND, env })
  await waitFor(`${API}/health`, 'the API')
  const sample = await fetch(`${API}/api/sample-portfolio`, { method: 'POST' })
  if (!sample.ok) throw new Error(`sample portfolio failed: ${sample.status}`)

  const build = spawnSync('npx', ['vite', 'build', '--outDir', 'dist-lh', '--emptyOutDir'], {
    cwd: FRONTEND, env: { ...process.env, VITE_API_URL: API }, encoding: 'utf8', shell: process.platform === 'win32',
  })
  if (build.status !== 0) throw new Error(`build failed:\n${build.stdout}\n${build.stderr}`)
  start('npx', ['vite', 'preview', '--outDir', 'dist-lh', '--port', String(WEB_PORT), '--strictPort'], { cwd: FRONTEND })
  await waitFor(WEB, 'the preview server')

  const { chromium } = await import('@playwright/test')
  const { default: lighthouse } = await import('lighthouse')
  const { default: desktopConfig } = await import('lighthouse/core/config/desktop-config.js')
  const profile = mkdtempSync(join(tmpdir(), 'psx-lh-'))
  const context = await chromium.launchPersistentContext(profile, { headless: true, args: [`--remote-debugging-port=${DEBUG_PORT}`] })
  const results = []
  try {
    // A returning visitor: the first-run intro was already seen (that is what the e2e tests assume too).
    const page = await context.newPage()
    await page.goto(WEB)
    await page.evaluate(() => localStorage.setItem('intro.done', '1'))
    await page.close()

    const cases = []
    for (const p of pages) for (const f of forms) cases.push({ page: p, form: f, firstRun: false })
    if (FIRST_RUN) for (const f of forms) cases.push({ page: 'home', form: f, firstRun: true })

    for (const c of cases) {
      const scores = { accessibility: [], performance: [], lcp: [], cls: [], tbt: [] }
      let worst = null
      for (let i = 0; i < RUNS; i++) {
        const flags = {
          port: DEBUG_PORT, output: 'json', logLevel: 'error', onlyCategories: ['accessibility', 'performance'],
          disableStorageReset: !c.firstRun,
          ...(c.firstRun ? {} : {}),
        }
        const run = await lighthouse(`${WEB}${ALL_PAGES[c.page]}`, flags, c.form === 'desktop' ? desktopConfig : undefined)
        const lhr = run.lhr
        const a = Math.round(lhr.categories.accessibility.score * 100)
        const pf = Math.round(lhr.categories.performance.score * 100)
        scores.accessibility.push(a)
        scores.performance.push(pf)
        scores.lcp.push(lhr.audits['largest-contentful-paint'].numericValue)
        scores.cls.push(lhr.audits['cumulative-layout-shift'].numericValue)
        scores.tbt.push(lhr.audits['total-blocking-time'].numericValue)
        if (!worst || pf < worst.pf) {
          worst = {
            pf,
            costly: Object.values(lhr.audits)
              .filter((x) => x.score !== null && x.score < 0.9 && x.scoreDisplayMode !== 'informative' && x.scoreDisplayMode !== 'notApplicable')
              .map((x) => `${x.id} (${Math.round(x.score * 100)})`).slice(0, 8),
            a11yFailed: (lhr.categories.accessibility.auditRefs || []).filter((r) => lhr.audits[r.id].score === 0).map((r) => r.id),
          }
        }
        process.stdout.write('.')
      }
      const row = {
        page: c.page + (c.firstRun ? ' (first visit, intro showing)' : ''), form: c.form, runs: RUNS,
        accessibility: { median: median(scores.accessibility), min: Math.min(...scores.accessibility), max: Math.max(...scores.accessibility), all: scores.accessibility },
        performance: { median: median(scores.performance), min: Math.min(...scores.performance), max: Math.max(...scores.performance), all: scores.performance },
        lcpMsMedian: Math.round(median(scores.lcp)), clsMedian: Number(median(scores.cls).toFixed(3)), tbtMsMedian: Math.round(median(scores.tbt)),
        weakestRun: worst,
      }
      results.push(row)
    }
  } finally {
    await context.close().catch(() => undefined)
    rmSync(profile, { recursive: true, force: true })
  }

  console.log('\n')
  const pad = (s, n) => String(s).padEnd(n)
  console.log(pad('page', 38), pad('settings', 9), pad('a11y median (min-max)', 24), pad('perf median (min-max)', 24), 'LCP ms   CLS     TBT ms')
  let miss = false
  for (const r of results) {
    const flagA = r.accessibility.median < BAR.accessibility ? ' MISS' : ''
    const flagP = r.performance.median < BAR.performance ? ' MISS' : ''
    if (flagA || flagP) miss = true
    console.log(
      pad(r.page, 38), pad(r.form, 9),
      pad(`${r.accessibility.median} (${r.accessibility.min}-${r.accessibility.max})${flagA}`, 24),
      pad(`${r.performance.median} (${r.performance.min}-${r.performance.max})${flagP}`, 24),
      pad(r.lcpMsMedian, 8), pad(r.clsMedian, 7), r.tbtMsMedian,
    )
    if (flagA || flagP) console.log('   weakest run, audits below 90:', r.weakestRun.costly.join(', '), '| failing a11y audits:', r.weakestRun.a11yFailed.join(', ') || 'none')
  }
  mkdirSync(join(FRONTEND, 'lighthouse-report'), { recursive: true })
  writeFileSync(join(FRONTEND, 'lighthouse-report', 'lighthouse-latest.json'), JSON.stringify({ bar: BAR, runs: RUNS, results }, null, 1))
  console.log(`\nBar: accessibility >= ${BAR.accessibility}, performance >= ${BAR.performance} (medians). ${miss ? 'AT LEAST ONE MISS (see above).' : 'All medians meet the bar.'}`)
  console.log('Wrote lighthouse-report/lighthouse-latest.json')
  return miss ? 1 : 0
}

main()
  .then((code) => {
    stopAll()
    process.exit(code)
  })
  .catch((err) => {
    console.error(err)
    stopAll()
    process.exit(2)
  })
