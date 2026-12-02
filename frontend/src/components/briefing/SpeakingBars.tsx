/** Four bars that move ONLY while the browser is really speaking (honest feedback, PLAN 5c). Still when paused,
 * between sentences and for people who asked for reduced motion (see index.css). Decorative: the status text says it. */
export function SpeakingBars({ active }: { active: boolean }) {
  return (
    <span aria-hidden="true" data-speaking={active} className="speak-bars flex h-6 w-7 shrink-0 items-end gap-[3px]">
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="speak-bar w-1 rounded-full bg-accent" style={{ animationDelay: `${i * 140}ms` }} />
      ))}
    </span>
  )
}
