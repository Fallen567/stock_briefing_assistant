/**
 * PWA tests against a PRODUCTION build (the only place a service worker runs): installable manifest and icons, an
 * offline app shell, a network-only API (old prices are never shown as current), and clean cache versioning.
 */
import { API, expect, test } from './helpers.ts'

const sample = (request: import('@playwright/test').APIRequestContext) => request.post(`${API}/api/sample-portfolio`)

test.beforeEach(({ allowConsole }) => {
  // Going offline on purpose makes the browser log failed requests; that is the behaviour under test.
  allowConsole.push(/Failed to load resource|net::ERR|Could not reach|ERR_INTERNET_DISCONNECTED/)
})

async function controlled(page: import('@playwright/test').Page) {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.reload()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
}

test('the manifest is valid and its icons are real images', async ({ page, request }) => {
  await page.goto('/')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', '/manifest.webmanifest')
  const manifest = await (await request.get('/manifest.webmanifest')).json()
  expect(manifest).toMatchObject({ name: 'PSX Briefing', short_name: 'PSX Briefing', display: 'standalone', start_url: '/welcome', scope: '/' })
  expect(manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes}:${i.purpose}`).sort()).toEqual(['192x192:any', '512x512:any', '512x512:maskable'])
  for (const icon of manifest.icons as { src: string }[]) {
    const res = await request.get(icon.src)
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toContain('image/png')
  }
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#6d28d9')
})

test('registers a service worker with a versioned shell cache that holds the app and never any API data', async ({ page, request }) => {
  await sample(request)
  await controlled(page)
  await expect(page.getByRole('main')).toContainText('Portfolio value')
  const stores = await page.evaluate(async () => {
    const out: Record<string, string[]> = {}
    for (const name of await caches.keys()) out[name] = (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search)
    return out
  })
  const names = Object.keys(stores)
  expect(names).toHaveLength(1)
  expect(names[0]).toMatch(/^psx-shell-[0-9a-f]{12}$/)
  const files = stores[names[0]]
  for (const f of ['/index.html', '/offline.html', '/manifest.webmanifest', '/icons/icon-192.png', '/favicon.svg']) expect(files, f).toContain(f)
  expect(files.some((f) => /^\/assets\/index-.*\.js$/.test(f))).toBe(true)
  expect(files.filter((f) => f.startsWith('/api') || f.startsWith('/health') || f.includes('sensitivity'))).toEqual([])
  // The worker is the one built from this build (a sw.js with the same version string).
  const sw = await (await request.get('/sw.js')).text()
  expect(sw).toContain(names[0].replace('psx-shell-', ''))
  expect(sw).not.toContain('__VERSION__')
})

test('offline: the app shell still opens, says it is offline, and shows no saved prices as if they were current', async ({ page, request, context }) => {
  test.setTimeout(90_000)
  await sample(request)
  await controlled(page)
  await expect(page.getByRole('main')).toContainText(/Rs \d{3},\d{3}\.\d\d/) // online: a real figure

  await context.setOffline(true)
  await page.reload()
  await expect(page).toHaveTitle(/PSX Briefing/)
  const notice = page.getByTestId('offline-notice')
  await expect(notice).toBeVisible()
  await expect(notice).toHaveAttribute('role', 'alert')
  await expect(notice).toContainText('You are offline')
  await expect(notice).toContainText('does not keep old prices')
  await expect(page.getByRole('main')).not.toContainText(/Rs \d{3},\d{3}\.\d\d/) // nothing from a saved copy
  await expect(page.getByRole('navigation', { name: 'Main' }).first()).toBeVisible() // the shell works: navigation is there

  // Another page address opens the shell too.
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
  // A page that is loaded on demand (the Portfolio code is a separate file) opens from the saved shell too.
  await page.goto('/portfolio')
  await expect(page.getByRole('heading', { name: 'Portfolio', level: 1 })).toBeVisible()
  await expect(page.getByTestId('offline-notice')).toBeVisible()
  // The API is network-only: it fails honestly and was never answered by the worker.
  const result = await page.evaluate(() => fetch('http://localhost:8010/api/overview').then(() => 'answered', () => 'failed'))
  expect(result).toBe('failed')
  // offline.html is kept, for the case where even the shell is missing.
  const offlinePage = await page.evaluate(async () => (await fetch('/offline.html')).text())
  expect(offlinePage).toContain('You are offline')

  await context.setOffline(false)
  await expect(notice).toBeHidden()
  await page.goto('/')
  await expect(page.getByRole('main')).toContainText(/Rs \d{3},\d{3}\.\d\d/) // back online: live data again
})

test('a new build waits to be applied: nothing reloads until the user asks', async ({ page, request }) => {
  await controlled(page)
  const state = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration()
    return { active: reg?.active?.state, waiting: reg?.waiting ?? null }
  })
  expect(state.active).toBe('activated')
  expect(state.waiting).toBeNull()
  await expect(page.getByTestId('update-notice')).toHaveCount(0)
  const sw = await (await request.get('/sw.js')).text()
  const installBlock = sw.slice(sw.indexOf("addEventListener('install'"), sw.indexOf("addEventListener('activate'"))
  expect(installBlock).not.toContain('self.skipWaiting') // no skipWaiting on install: updates wait for the page's say-so
  expect(sw).toContain("event.data.type === 'SKIP_WAITING'")
})
