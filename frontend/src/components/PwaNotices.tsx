import { RefreshCw, WifiOff } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { useOnline } from '@/hooks/useOnline'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { applyUpdate, getPwaState, subscribePwa } from '@/lib/pwa'

/**
 * Two honest notices (Nielsen: visibility of system status; clear error messages):
 * - Offline: what happened, why prices are not updating, and how to fix it. Figures already on screen are from the last
 *   connection; the app never fetches them from a saved copy and never presents them as current.
 * - Update ready: a new version is waiting. Nothing changes until the user chooses to reload.
 */
export function PwaNotices() {
  const online = useOnline()
  const { updateReady } = useSyncExternalStore(subscribePwa, getPwaState)
  if (online && !updateReady) return null
  return (
    <div className="mb-6 grid gap-3">
      {!online && (
        <Card role="alert" className="border-error" data-testid="offline-notice">
          <h2 className="flex items-center gap-2 font-semibold">
            <WifiOff aria-hidden="true" size={20} /> You are offline
          </h2>
          <p className="mt-1 text-sm text-muted">
            This device has no internet connection, so prices cannot be updated. Anything already on screen is from your last connection and may be out of
            date. The app does not keep old prices to show later. Connect to the internet and it refreshes by itself.
          </p>
        </Card>
      )}
      {updateReady && (
        <Card role="status" data-testid="update-notice">
          <h2 className="flex items-center gap-2 font-semibold">
            <RefreshCw aria-hidden="true" size={20} /> A new version is ready
          </h2>
          {online ? (
            <>
              <p className="mt-1 text-sm text-muted">Reloading takes a moment. It will not interrupt anything until you choose it.</p>
              <Button className="mt-3" variant="primary" onClick={applyUpdate}>
                Reload to update
              </Button>
            </>
          ) : (
            // Offline there is nothing to fetch and a reload would only show the offline page: offer it again when back online.
            <p className="mt-1 text-sm text-muted" data-testid="update-offline">
              The update will be offered here as soon as this device is back online.
            </p>
          )}
        </Card>
      )}
    </div>
  )
}
