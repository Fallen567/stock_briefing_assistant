import { useBriefing } from '@/components/briefing/BriefingProvider'
import { isUrduVoice, sortVoices } from '@/lib/speech'

/** The list of voices installed in this browser, natural English voices first, then Urdu voices (which read the
 * briefing in Urdu). Voices can arrive late. */
export function VoiceSelect({ id, className }: { id: string; className?: string }) {
  const { player, state } = useBriefing()
  const sorted = sortVoices(state.voices)
  const english = sorted.filter((v) => v.lang.toLowerCase().startsWith('en'))
  const urdu = sorted.filter((v) => isUrduVoice(v))
  const others = sorted.filter((v) => !v.lang.toLowerCase().startsWith('en') && !isUrduVoice(v))
  const label = (v: (typeof sorted)[number]) => `${v.name} (${v.lang})`
  if (sorted.length === 0) {
    return (
      <select id={id} disabled className={className}>
        <option>No voices found yet</option>
      </select>
    )
  }
  return (
    <select id={id} className={className} value={state.voice?.voiceURI ?? ''} onChange={(e) => player.setVoice(e.target.value || null)}>
      {english.length > 0 && (
        <optgroup label="English voices">
          {english.map((v) => (
            <option key={v.voiceURI} value={v.voiceURI}>
              {label(v)}
            </option>
          ))}
        </optgroup>
      )}
      {urdu.length > 0 && (
        <optgroup label="Urdu voices (briefing in Urdu)">
          {urdu.map((v) => (
            <option key={v.voiceURI} value={v.voiceURI}>
              {label(v)}
            </option>
          ))}
        </optgroup>
      )}
      {others.length > 0 && (
        <optgroup label="Other languages">
          {others.map((v) => (
            <option key={v.voiceURI} value={v.voiceURI}>
              {label(v)}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  )
}
