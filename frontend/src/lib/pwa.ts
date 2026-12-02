/**
 * PWA plumbing: register the service worker (production builds only), tell the page when an update is waiting, and
 * keep the "install" prompt for a button in Settings.
 *
 * - Development and the browser tests (vite dev server) never register a worker, and remove one left over from an
 *   earlier visit, so a stale worker can never hide a code change. A dedicated test runs against a production build.
 * - Updates are safe: a new worker waits. The page shows "Reload to update"; only that click activates it.
 */
export interface PwaState {
  /** A newer version of the app is downloaded and waiting. */
  updateReady: boolean
  /** The browser offered an install prompt we can trigger from a button. */
  canInstall: boolean
  /** Whether a service worker controls this page (the offline shell works). */
  controlled: boolean
}

let state: PwaState = { updateReady: false, canInstall: false, controlled: false }
const listeners = new Set<() => void>()
let waiting: ServiceWorker | null = null
let installEvent: (Event & { prompt: () => Promise<unknown> }) | null = null

function set(patch: Partial<PwaState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

export const getPwaState = () => state
export const subscribePwa = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

const supported = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator

function watch(reg: ServiceWorkerRegistration) {
  const check = (worker: ServiceWorker | null) => {
    if (worker && navigator.serviceWorker.controller) {
      waiting = worker
      set({ updateReady: true })
    }
  }
  check(reg.waiting)
  reg.addEventListener('updatefound', () => {
    const installing = reg.installing
    installing?.addEventListener('statechange', () => {
      if (installing.state === 'installed') check(installing)
    })
  })
}

export function registerServiceWorker(): void {
  if (!supported()) return
  if (!import.meta.env.PROD) {
    // Dev server: make sure no worker from an earlier production visit is still in charge.
    void navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => void r.unregister())).catch(() => undefined)
    return
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    installEvent = e as typeof installEvent
    set({ canInstall: true })
  })
  window.addEventListener('appinstalled', () => {
    installEvent = null
    set({ canInstall: false })
  })
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => {
        set({ controlled: Boolean(navigator.serviceWorker.controller) })
        watch(reg)
      })
      .catch(() => undefined) // no worker (private window, blocked): the app works as a normal web page
  })
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    set({ controlled: true })
    if (reloading || !waiting) return // the first install also fires this; only reload after an update the user asked for
    reloading = true
    window.location.reload()
  })
}

/** The user chose "Reload to update": let the waiting worker take over (the page reloads when it does). */
export function applyUpdate(): void {
  waiting?.postMessage({ type: 'SKIP_WAITING' })
}

export async function promptInstall(): Promise<void> {
  const e = installEvent
  if (!e) return
  installEvent = null
  set({ canInstall: false })
  await e.prompt()
}
