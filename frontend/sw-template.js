/*
  Service worker for PSX Briefing. It is a TEMPLATE: vite.config.ts copies it to dist/sw.js and fills in the two
  placeholders below the comment (a hash of the build, and the list of this build's files).

  What it does, and what it deliberately does not do:
  - It keeps the APP SHELL (page, scripts, styles, fonts, icons) so the app opens with no network.
  - It NEVER caches or answers data. Everything under /api, /health and every cross-origin request goes straight to
    the network (network-only). Offline, a price request fails honestly; an old price is never shown as current.
  - Navigations: network first, then the saved shell, then offline.html.
  - Updates are SAFE: a new version installs in the background and WAITS. The page offers "Reload to update"; only
    then does it take over (message SKIP_WAITING). So a reload never swaps code under a running briefing.
  - Cache names carry the build version. On activate every older "psx-shell-" cache is deleted.
*/
const VERSION = '__VERSION__'
const CACHE = `psx-shell-${VERSION}`
const PRECACHE = __PRECACHE__
// A script loaded with `import()` is a CORS request (it sends an Origin header) while the saved copy was fetched without
// one. If the server answers with `Vary: Origin`, a plain match would miss, so the saved file is matched on its address.
const MATCH = { ignoreVary: true }

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)))
  // No skipWaiting() here: see "safe updates" above.
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(names.filter((n) => n.startsWith('psx-shell-') && n !== CACHE).map((n) => caches.delete(n)))
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
  if (event.data && event.data.type === 'GET_VERSION' && event.source) event.source.postMessage({ type: 'VERSION', version: VERSION, cache: CACHE })
})

const isData = (url) => url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname === '/health'

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (isData(url)) return // network-only: not even looked at by the worker

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          return await fetch(req)
        } catch {
          const cache = await caches.open(CACHE)
          return (await cache.match('/index.html', MATCH)) || (await cache.match('/offline.html', MATCH)) || Response.error()
        }
      })(),
    )
    return
  }

  // Build files have a hash in their name, so a saved copy is always the right one.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      const hit = await cache.match(req, MATCH)
      if (hit) return hit
      const res = await fetch(req)
      if (res.ok && res.type === 'basic' && PRECACHE.includes(url.pathname)) cache.put(req, res.clone())
      return res
    })(),
  )
})
