import { useEffect, useRef } from 'react'
import type { Briefing } from '@/lib/api'
import { karaokeRange } from '@/lib/karaoke'
import { cn } from '@/lib/utils'

interface Props {
  brief: Briefing
  index: number
  charIndex: number | null
  playing: boolean
  onSeek: (index: number) => void
}

/**
 * The briefing as text, grouped under the same three headings as the audio (Gilbert: a comparable experience;
 * redundancy across modalities). The sentence being spoken is highlighted (and marked with a bar, so it is not
 * colour alone); where the browser reports words, the current word is underlined too (karaoke).
 * Clicking a sentence starts playing from there. Nothing here is a live region: screen readers are not told
 * about every sentence.
 */
export function Transcript({ brief, index, charIndex, playing, onSeek }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLButtonElement>(null)

  // Keep the spoken sentence in view inside the transcript box (never scroll the page itself).
  useEffect(() => {
    const el = active.current
    const container = box.current
    if (!el || !container) return
    const top = el.offsetTop - container.offsetTop - container.clientHeight / 3
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (typeof container.scrollTo === 'function') container.scrollTo({ top: Math.max(top, 0), behavior: smooth ? 'smooth' : 'auto' })
    else container.scrollTop = Math.max(top, 0)
  }, [index])

  return (
    <div ref={box} tabIndex={-1} data-testid="transcript" className="relative mt-2 max-h-[30dvh] overflow-y-auto overscroll-contain rounded-xl bg-surface-muted p-2 md:max-h-72">
      <p className="sr-only">Transcript. Choose a sentence to play from there.</p>
      {brief.sections.map((section) => (
        <div key={section.id} className="mb-2 last:mb-0">
          <h3 className="px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted">{section.title}</h3>
          <ol>
            {brief.sentences.slice(section.first, section.first + section.count).map((s, offset) => {
              const i = section.first + offset
              const current = i === index
              const range = current && playing ? karaokeRange(s.text, s.speech, charIndex) : null
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    ref={current ? active : undefined}
                    aria-current={current ? 'true' : undefined}
                    title="Play from here"
                    onClick={() => onSeek(i)}
                    className={cn(
                      'min-h-11 w-full cursor-pointer rounded-lg border-l-4 border-transparent px-3 py-2 text-left text-sm leading-relaxed hover:bg-surface',
                      current && 'border-accent bg-surface font-semibold',
                    )}
                  >
                    {range ? (
                      <>
                        {s.text.slice(0, range[0])}
                        <mark className="rounded bg-accent/20 px-0.5 text-foreground underline decoration-2 underline-offset-4">{s.text.slice(range[0], range[1])}</mark>
                        {s.text.slice(range[1])}
                      </>
                    ) : (
                      s.text
                    )}
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
      ))}
    </div>
  )
}
