/** Phase 8 screenshots on the PRODUCTION build: the offline notice, the offline page, and the update notice. */
import { API, expect, test } from './helpers.ts'
import { applyVariantSettings, shoot, VARIANTS } from './shots8.ts'
import { startVersionProxy } from './versionProxy.ts'

for (const v of VARIANTS) {
  test.describe(v.id, () => {
    test.use({ viewport: v.size, colorScheme: v.scheme })

    test('offline notice, offline page, update notice', async ({ page, request, context, allowConsole }) => {
      test.setTimeout(150_000)
      allowConsole.push(/Failed to load resource|net::ERR|Could not reach|ERR_INTERNET_DISCONNECTED/)
      await request.post(`${API}/api/sample-portfolio`)
      await applyVariantSettings(page, v)
      const proxy = await startVersionProxy(5185, 5186) // the same build, but able to "deploy" a new version
      try {
        await page.goto(`${proxy.origin}/`)
        await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
        await page.reload()
        await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
        await expect(page.getByRole('main')).toContainText(/Rs \d{3},\d{3}\.\d\d/)

        // A newer build is deployed: the worker file now carries another version, and an update check finds it.
        proxy.setVersion('ffffffffffff')
        await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()))
      const update = page.getByTestId('update-notice')
      await expect(update).toBeVisible({ timeout: 15_000 })
      await expect(update).toContainText('A new version is ready')
      await shoot(page, v, 'p1-update-ready')

      await context.setOffline(true)
      await page.goto(`${proxy.origin}/portfolio`)
      await expect(page.getByTestId('offline-notice')).toBeVisible()
      await shoot(page, v, 'p2-offline-notice', { full: true })

      // The saved shell answers every address while offline. offline.html is the last resort when even the shell is
      // missing, so it is shown here as the browser would show it from the network.
      await context.setOffline(false)
      await page.goto(`${proxy.origin}/offline.html`)
      await expect(page.getByRole('heading', { name: 'You are offline' })).toBeVisible()
      await shoot(page, v, 'p3-offline-page')
      } finally {
        await proxy.close()
      }
    })
  })
}

test('applying an update installs the new version, removes the old cache and keeps working', async ({ page, request, allowConsole }) => {
  test.setTimeout(90_000)
  allowConsole.push(/Failed to load resource|net::ERR/)
  await request.post(`${API}/api/sample-portfolio`)
  const proxy = await startVersionProxy(5185, 5186)
  try {
    await page.goto(`${proxy.origin}/`)
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
    await page.reload()
    await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
    const before = await page.evaluate(() => caches.keys())
    expect(before).toHaveLength(1)
    proxy.setVersion('eeeeeeeeeeee')
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()))
    await expect(page.getByTestId('update-notice')).toBeVisible({ timeout: 15_000 })
    // Offline, a reload could not fetch anything new: the button is replaced by a note, and comes back with the connection.
    await page.context().setOffline(true)
    await expect(page.getByTestId('update-offline')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Reload to update' })).toHaveCount(0)
    await page.context().setOffline(false)
    await expect(page.getByRole('button', { name: 'Reload to update' })).toBeVisible()
    // Waiting: the new cache exists next to the old one, and the old worker still runs the page.
    await expect.poll(() => page.evaluate(() => caches.keys().then((k) => k.sort()))).toEqual([before[0], 'psx-shell-eeeeeeeeeeee'].sort())
    await page.getByRole('button', { name: 'Reload to update' }).click()
    await expect(page.getByRole('main')).toContainText('Portfolio value', { timeout: 15_000 })
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(['psx-shell-eeeeeeeeeeee']) // the old version is cleaned up
    await expect(page.getByTestId('update-notice')).toHaveCount(0)
  } finally {
    await proxy.close()
  }
})
