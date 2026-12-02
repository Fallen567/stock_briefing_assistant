import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import template from '../../sw-template.js?raw'

/** Runs the real service-worker template against a tiny fake of the worker's world. */
function loadWorker(version = 'abc123def456', precache = ['/index.html', '/offline.html', '/assets/app-1.js']) {
  const listeners: Record<string, ((e: unknown) => void)[]> = {}
  const stores = new Map<string, Map<string, unknown>>()
  const calls = { skipWaiting: 0, claim: 0, fetched: [] as string[], matchOptions: [] as unknown[] }
  const cacheApi = {
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map())
      const m = stores.get(name)!
      return {
        addAll: async (urls: string[]) => urls.forEach((u) => m.set(u, `body:${u}`)),
        match: async (req: string | { url: string }, options?: unknown) => (calls.matchOptions.push(options), m.get(typeof req === 'string' ? req : new URL(req.url).pathname)),
        put: async (req: { url: string }, res: unknown) => void m.set(new URL(req.url).pathname, res),
      }
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  }
  let online = true
  const self = {
    location: { origin: 'https://app.test' },
    addEventListener: (type: string, fn: (e: unknown) => void) => void (listeners[type] ??= []).push(fn),
    skipWaiting: () => void (calls.skipWaiting += 1),
    clients: { claim: async () => void (calls.claim += 1) },
  }
  const fetcher = async (req: { url: string }) => {
    calls.fetched.push(req.url)
    if (!online) throw new TypeError('offline')
    return { ok: true, type: 'basic', clone: () => ({}), url: req.url }
  }
  const code = template.replaceAll('__VERSION__', version).replaceAll('__PRECACHE__', JSON.stringify(precache))
  new Function('self', 'caches', 'fetch', 'Response', 'URL', code)(self, cacheApi, fetcher, { error: () => 'ERROR' }, URL)
  const fire = async (type: string, event: Record<string, unknown> = {}) => {
    let waited: Promise<unknown> = Promise.resolve()
    let responded: Promise<unknown> | undefined
    const e = { ...event, waitUntil: (p: Promise<unknown>) => void (waited = p), respondWith: (p: Promise<unknown>) => void (responded = Promise.resolve(p)) }
    listeners[type]?.forEach((fn) => fn(e))
    await waited
    return { responded: responded ? await responded : undefined, handled: responded !== undefined }
  }
  const request = (url: string, extra: Record<string, unknown> = {}) => ({ request: { method: 'GET', url: `https://app.test${url}`, mode: 'cors', ...extra } })
  return { fire, stores, calls, request, setOnline: (v: boolean) => void (online = v) }
}

describe('service worker', () => {
  it('keeps the app shell in a cache named after the build version', async () => {
    const w = loadWorker('v1hash000000')
    await w.fire('install')
    expect([...w.stores.keys()]).toEqual(['psx-shell-v1hash000000'])
    expect([...w.stores.get('psx-shell-v1hash000000')!.keys()]).toEqual(['/index.html', '/offline.html', '/assets/app-1.js'])
  })

  it('does not take over on install: an update waits until the page says so', async () => {
    const w = loadWorker()
    await w.fire('install')
    expect(w.calls.skipWaiting).toBe(0)
    await w.fire('message', { data: { type: 'SKIP_WAITING' } })
    expect(w.calls.skipWaiting).toBe(1)
    await w.fire('message', { data: { type: 'something else' } })
    expect(w.calls.skipWaiting).toBe(1)
  })

  it('on activate deletes every older shell cache but nothing else, and claims the page', async () => {
    const w = loadWorker('new000000000')
    await w.fire('install')
    w.stores.set('psx-shell-old111111111', new Map())
    w.stores.set('psx-shell-old222222222', new Map())
    w.stores.set('someone-elses-cache', new Map())
    await w.fire('activate')
    expect([...w.stores.keys()].sort()).toEqual(['psx-shell-new000000000', 'someone-elses-cache'])
    expect(w.calls.claim).toBe(1)
  })

  it('never answers the API, the health check, other origins, or anything but GET (network-only)', async () => {
    const w = loadWorker()
    await w.fire('install')
    for (const url of ['/api/overview', '/api/overview?sensitivity=high', '/api/briefing/today', '/health']) {
      expect((await w.fire('fetch', w.request(url))).handled, url).toBe(false)
    }
    expect((await w.fire('fetch', { request: { method: 'GET', url: 'https://api.elsewhere.test/api/x', mode: 'cors' } })).handled).toBe(false)
    expect((await w.fire('fetch', w.request('/assets/app-1.js', { method: 'POST' }))).handled).toBe(false)
    expect(w.calls.fetched).toEqual([]) // the worker did not even touch them
  })

  it('serves build files from the cache and opens pages from the network first, then the saved shell, then offline.html', async () => {
    const w = loadWorker()
    await w.fire('install')
    expect((await w.fire('fetch', w.request('/assets/app-1.js'))).responded).toBe('body:/assets/app-1.js')
    // A script loaded with import() is a CORS request; saved copies must match even if the server sent `Vary: Origin`.
    expect(w.calls.matchOptions.length).toBeGreaterThan(0)
    expect(w.calls.matchOptions.every((o) => (o as { ignoreVary?: boolean })?.ignoreVary === true)).toBe(true)
    // online navigation: the network answers
    const online = await w.fire('fetch', w.request('/portfolio', { mode: 'navigate' }))
    expect(online.responded).toMatchObject({ ok: true })
    // offline navigation: the saved shell
    w.setOnline(false)
    expect((await w.fire('fetch', w.request('/portfolio', { mode: 'navigate' }))).responded).toBe('body:/index.html')
    // offline and the shell is missing: offline.html
    w.stores.get('psx-shell-abc123def456')!.delete('/index.html')
    expect((await w.fire('fetch', w.request('/portfolio', { mode: 'navigate' }))).responded).toBe('body:/offline.html')
  })
})

// ------------------------------------------------------------------ registration and updates
describe('registration', () => {
  type Listener = (e?: unknown) => void
  const makeWorker = (state: string) => {
    const handlers: Listener[] = []
    return { state, postMessage: vi.fn(), addEventListener: (_t: string, fn: Listener) => handlers.push(fn), fire: () => handlers.forEach((h) => h()) }
  }

  beforeEach(() => vi.resetModules())
  afterEach(() => vi.unstubAllGlobals())

  it('in development it registers nothing and removes a leftover worker', async () => {
    const unregister = vi.fn()
    vi.stubGlobal('navigator', { serviceWorker: { getRegistrations: async () => [{ unregister }], addEventListener: vi.fn() } })
    const pwa = await import('@/lib/pwa')
    pwa.registerServiceWorker() // vitest runs with import.meta.env.PROD false
    await Promise.resolve()
    await Promise.resolve()
    expect(unregister).toHaveBeenCalledTimes(1)
    expect(pwa.getPwaState()).toEqual({ updateReady: false, canInstall: false, controlled: false })
  })

  it('does nothing and does not throw where service workers do not exist', async () => {
    vi.stubGlobal('navigator', {})
    const pwa = await import('@/lib/pwa')
    expect(() => pwa.registerServiceWorker()).not.toThrow()
    expect(() => pwa.applyUpdate()).not.toThrow()
    await expect(pwa.promptInstall()).resolves.toBeUndefined()
  })

  it('a production build offers "update ready" only when a worker is already in charge, and applies it on request', async () => {
    vi.stubEnv('PROD', true)
    const waiting = makeWorker('installed')
    const installing = makeWorker('installing')
    const reg: { waiting: unknown; installing: unknown; addEventListener: (t: string, fn: Listener) => void } = {
      waiting: null,
      installing,
      addEventListener: (type, fn) => {
        if (type === 'updatefound') setTimeout(fn, 0)
      },
    }
    const sw = { controller: {}, register: vi.fn(async () => reg), addEventListener: vi.fn(), getRegistrations: async () => [] }
    const loadHandlers: Listener[] = []
    vi.stubGlobal('navigator', { serviceWorker: sw })
    vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: Listener) => {
      if (type === 'load') loadHandlers.push(fn)
    }) as typeof window.addEventListener)
    const pwa = await import('@/lib/pwa')
    pwa.registerServiceWorker()
    loadHandlers.forEach((h) => h())
    await new Promise((r) => setTimeout(r, 5))
    expect(pwa.getPwaState().controlled).toBe(true)
    expect(pwa.getPwaState().updateReady).toBe(false) // not before a newer worker has finished installing
    installing.state = 'installed'
    installing.fire()
    expect(pwa.getPwaState().updateReady).toBe(true)
    pwa.applyUpdate()
    expect(installing.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(waiting.postMessage).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('the very first install is not an "update" (no worker in charge yet)', async () => {
    vi.stubEnv('PROD', true)
    const installing = makeWorker('installing')
    const reg = { waiting: null, installing, addEventListener: (_t: string, fn: Listener) => void setTimeout(fn, 0) }
    vi.stubGlobal('navigator', { serviceWorker: { controller: null, register: async () => reg, addEventListener: vi.fn(), getRegistrations: async () => [] } })
    const loadHandlers: Listener[] = []
    vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: Listener) => {
      if (type === 'load') loadHandlers.push(fn)
    }) as typeof window.addEventListener)
    const pwa = await import('@/lib/pwa')
    pwa.registerServiceWorker()
    loadHandlers.forEach((h) => h())
    await new Promise((r) => setTimeout(r, 5))
    installing.state = 'installed'
    installing.fire()
    expect(pwa.getPwaState().updateReady).toBe(false)
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })
})
