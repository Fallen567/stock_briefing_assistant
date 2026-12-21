import { Check, ImageUp, Trash2 } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useAppSettings } from '@/hooks/useAppSettings'
import type { Background } from '@/lib/appSettings'
import { removePhoto, savePhoto } from '@/lib/backgroundPhoto'
import { cn } from '@/lib/utils'

/** The choices, each with a small preview made of the same colours (never a stock photo). */
const OPTIONS: { value: Background; label: string; hint: string; preview: string }[] = [
  { value: 'none', label: 'Plain', hint: 'No background', preview: 'bg-background' },
  { value: 'dawn', label: 'Dawn', hint: 'Soft colours', preview: 'backdrop-dawn' },
  { value: 'ocean', label: 'Ocean', hint: 'Soft colours', preview: 'backdrop-ocean' },
  { value: 'forest', label: 'Forest', hint: 'Soft colours', preview: 'backdrop-forest' },
  { value: 'dusk', label: 'Dusk', hint: 'Soft colours', preview: 'backdrop-dusk' },
  { value: 'wind', label: 'Wind trails', hint: 'Animated ASCII', preview: 'bg-gradient-to-br from-teal-950 via-teal-600 to-cyan-200' },
  { value: 'water', label: 'Tidal flow', hint: 'Animated ASCII', preview: 'bg-gradient-to-tr from-slate-950 via-blue-700 to-sky-300' },
  { value: 'scene-lights', label: 'Northern lights', hint: 'Animated ASCII', preview: 'bg-[linear-gradient(180deg,#0b0f17_30%,#065f46)]' },
  { value: 'scene-sea', label: 'Moonlit sea', hint: 'Animated ASCII', preview: 'bg-[linear-gradient(180deg,#0b1220_40%,#1e3a8a)]' },
  { value: 'scene-stars', label: 'PSX in the stars', hint: 'Animated ASCII', preview: 'bg-[#0b0f17] bg-[radial-gradient(circle_at_30%_40%,#9fc3ff_1.5px,transparent_2.5px),radial-gradient(circle_at_70%_60%,#fff2c4_1.5px,transparent_2.5px),radial-gradient(circle_at_50%_25%,#ffffff_1px,transparent_2px)]' },
  { value: 'photo', label: 'Your photo', hint: 'Stays on this computer', preview: 'bg-surface-muted' },
]

/**
 * Settings > Appearance > Background, and the same picker in the "Make it yours" setup. A choice applies at once
 * (direct manipulation, immediate feedback). "Your photo" opens a file picker; the photo is shrunk and kept in this
 * browser only (lib/backgroundPhoto.ts).
 */
export function BackgroundPicker({ compact = false }: { compact?: boolean }) {
  const { settings, set } = useAppSettings()
  const file = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const id = useId()

  const choose = (v: Background) => {
    setError(null)
    if (v === 'photo') return file.current?.click()
    set({ background: v })
  }
  const onFile = async (f: File | undefined) => {
    if (!f) return
    setBusy(true)
    try {
      await savePhoto(f)
      set({ background: 'photo' })
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That picture could not be used.')
    } finally {
      setBusy(false)
      if (file.current) file.current.value = ''
    }
  }

  return (
    <div>
      <p id={`${id}-label`} className="mb-1.5 text-sm font-semibold">
        Background
      </p>
      {!compact && (
        <p className="mb-2 max-w-prose text-sm text-muted">
          Shown around the cards, never behind numbers. Animated ones hold still with reduced motion and on phones, and can be paused from the
          sidebar.
        </p>
      )}
      <div role="group" aria-labelledby={`${id}-label`} className={cn('grid gap-2', compact ? 'grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5')}>
        {OPTIONS.filter(o => !compact || (o.value !== "wind" && o.value !== "water")).map((o) => {
          const on = settings.background === o.value
          return (
            <button
              key={o.value}
              type="button"
              aria-pressed={on}
              onClick={() => choose(o.value)}
              disabled={busy && o.value === 'photo'}
              className={cn(
                'flex min-h-11 flex-col overflow-hidden rounded-xl border border-border bg-surface text-left text-sm outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-accent',
                on && 'border-accent ring-2 ring-accent',
              )}
              data-testid={`bg-${o.value}`}
            >
              <span aria-hidden="true" className={cn('relative block h-12 w-full overflow-hidden border-b border-border', o.preview.startsWith('backdrop-') ? 'bg-background' : o.preview)}>
                {o.preview.startsWith('backdrop-') && <span className={cn('backdrop-gradient', o.preview)} />}
                {o.value === 'photo' && <ImageUp size={20} className="absolute inset-0 m-auto text-muted" />}
              </span>
              <span className="flex items-start justify-between gap-1 px-2.5 py-1.5">
                <span className="flex flex-col">
                  <span className="font-semibold">{o.label}</span>
                  {!compact && <span className="text-xs text-muted">{o.hint}</span>}
                </span>
                {on && <Check aria-hidden="true" size={16} className="mt-0.5 shrink-0" />}
              </span>
            </button>
          )
        })}
      </div>
      <input ref={file} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void onFile(e.target.files?.[0])} data-testid="bg-file" />
      {busy && <p className="mt-2 text-sm text-muted" role="status">Preparing your photo…</p>}
      {error && (
        <p className="mt-2 text-sm" role="alert">
          {error}
        </p>
      )}
      {settings.background === 'photo' && !compact && (
        <button
          type="button"
          onClick={() => void removePhoto().then(() => set({ background: 'none' }))}
          className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold underline underline-offset-2"
        >
          <Trash2 aria-hidden="true" size={16} /> Remove my photo
        </button>
      )}
    </div>
  )
}
