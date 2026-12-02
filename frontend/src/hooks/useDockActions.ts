import { useMemo } from 'react'
import { useAsk } from '@/components/ask/AskProvider'
import { useBriefing } from '@/components/briefing/BriefingProvider'

/** What the two dock buttons (and the B / A keys) do. */
export function useDockActions() {
  const { player } = useBriefing()
  const { openAsk, speaker } = useAsk()
  return useMemo(
    () => ({
      // An answer being read is stopped first, so the two voices never overlap.
      play: () => {
        speaker.stop()
        player.play()
      },
      ask: openAsk,
    }),
    [player, openAsk, speaker],
  )
}
