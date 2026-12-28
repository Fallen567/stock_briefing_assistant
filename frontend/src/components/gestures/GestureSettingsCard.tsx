import { Camera, CameraOff, CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardTitle } from '@/components/ui/card'
import { useGestures } from '@/components/gestures/GestureProvider'
import { GESTURE_GUIDE } from '@/lib/gestures/guide'
import { cn } from '@/lib/utils'

const HOW_TO_FIX: Record<string, string> = {
  denied: 'Allow the camera for this site in the browser (the camera icon in the address bar), then try again.',
  unavailable: 'Connect a webcam, or use a browser that can use one (Chrome or Edge), then try again.',
  error: 'Close other apps that use the camera, check the setup step in the README (npm run dev copies the model), then try again.',
}

/** Settings card: switch camera gestures on now, what each gesture does, and the privacy facts. (Starting them with the app is the
 * start-up mode, in the card above.) */
export function GestureSettingsCard() {
  const { status, message, start, stop, rulesOnStart, setRulesOnStart } = useGestures()
  const on = status === 'on' || status === 'starting'
  return (
    <Card aria-labelledby="gestures-title">
      <CardTitle id="gestures-title">Camera gestures</CardTitle>
      <p className="mt-2 max-w-prose text-sm text-muted">
        Control the app with your hand in front of the webcam: useful with busy hands, in a noisy room, or when speaking or precise tapping is
        hard. Every gesture also has a key or a button. Point with your index finger to move a pointer, rest it on anything to select it, then give a thumbs up to press it.
      </p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <Button size="lg" role="switch" aria-checked={on} onClick={on ? stop : start} className="justify-between gap-4" data-testid="gesture-switch">
          {on ? <Camera aria-hidden="true" size={20} /> : <CameraOff aria-hidden="true" size={20} />}
          Camera gestures {status === 'starting' ? 'starting…' : on ? 'on' : 'off'}
          <span aria-hidden="true" className={cn('flex h-6 w-11 items-center rounded-full p-0.5 transition-colors', on ? 'bg-accent' : 'bg-muted')}>
            <span className={cn('size-5 rounded-full bg-surface shadow transition-transform', on && 'translate-x-5')} />
          </span>
        </Button>
      </div>
      <label className="mt-3 flex min-h-11 w-fit cursor-pointer items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 accent-accent" checked={rulesOnStart} onChange={(e) => setRulesOnStart(e.target.checked)} />
        Show the rules each time the camera turns on
      </label>
      {message && (
        <p role="alert" className="mt-3 flex max-w-prose items-start gap-2 text-sm" data-testid="gesture-error">
          <CircleAlert aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-error" />
          <span>
            <span className="font-semibold">{message}</span> {HOW_TO_FIX[status] ?? ''}
          </span>
        </p>
      )}
      <table className="mt-4 w-full max-w-prose text-left text-sm">
        <caption className="sr-only">What each gesture does, and the key or button that does the same</caption>
        <thead className="text-xs text-muted">
          <tr>
            <th scope="col" className="py-1 pr-3 font-medium">Gesture</th>
            <th scope="col" className="py-1 pr-3 font-medium">Does</th>
            <th scope="col" className="py-1 font-medium">Same as</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {GESTURE_GUIDE.map((g) => (
            <tr key={g.gesture}>
              <th scope="row" className="py-2 pr-3 font-semibold">{g.gesture}</th>
              <td className="py-2 pr-3">{g.does}</td>
              <td className="py-2 text-muted">{g.instead}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 max-w-prose text-xs text-muted">
        Privacy: the camera starts only when you switch this on, or when the app opens if you chose a camera start-up mode above. The header
        shows whenever it is on. Hand tracking runs in this browser; no picture is stored or sent anywhere. A pose counts only after you hold it still for a moment, so a passing hand does nothing.
      </p>
    </Card>
  )
}
