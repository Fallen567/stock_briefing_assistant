import { useMemo } from 'react'
import { useBriefing } from '@/components/briefing/BriefingProvider'
import { useToast } from '@/components/Toast'

/** What the two dock buttons (and the B / A keys) do. Ask arrives in a later phase. */
export function useDockActions() {
  const notify = useToast()
  const { player } = useBriefing()
  return useMemo(
    () => ({
      play: () => player.play(),
      ask: () => notify('Voice and typed questions are built in a later step.'),
    }),
    [notify, player],
  )
}
