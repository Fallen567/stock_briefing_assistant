import { FlaskConical } from 'lucide-react'
import { useState } from 'react'
import { useToast } from '@/components/Toast'
import { Button } from '@/components/ui/button'
import { createSample, errorMessage } from '@/lib/api'

/** One click to see the app with real companies and real prices (PLAN 5e: demo readiness). */
export function SampleButton({ variant = 'secondary' }: { variant?: 'secondary' | 'ghost' }) {
  const notify = useToast()
  const [busy, setBusy] = useState(false)
  return (
    <Button
      size="lg"
      variant={variant}
      disabled={busy}
      onClick={() => {
        setBusy(true)
        createSample()
          .then((r) => notify(`Sample portfolio added: ${r.ids.length} real PSX stocks.`))
          .catch((err: unknown) => notify(errorMessage(err)))
          .finally(() => setBusy(false))
      }}
    >
      <FlaskConical aria-hidden="true" size={20} />
      {busy ? 'Adding…' : 'Try a sample portfolio'}
    </Button>
  )
}
