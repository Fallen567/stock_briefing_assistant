import { useMemo } from 'react'
import { useToast } from '@/components/Toast'

/** What the two dock buttons (and the B / A keys) do. The real features arrive in later phases. */
export function useDockActions() {
  const notify = useToast()
  return useMemo(
    () => ({
      play: () => notify('The audio briefing is built in a later step. There is nothing to play yet.'),
      ask: () => notify('Voice and typed questions are built in a later step.'),
    }),
    [notify],
  )
}
