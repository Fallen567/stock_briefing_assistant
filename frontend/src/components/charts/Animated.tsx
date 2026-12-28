import { animate } from 'motion/react'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { EASE } from '@/lib/motion'
import { cn } from '@/lib/utils'

/** A number that counts up from zero the first time it appears (600 ms), then simply shows its value. */
export function AnimatedNumber({ value, format, className }: { value: number; format: (n: number) => string; className?: string }) {
  const reduced = useReducedMotion('tickers')
  const [shown, setShown] = useState(reduced ? value : 0)
  const mounted = useRef(false)

  useEffect(() => {
    if (reduced || mounted.current) {
      setShown(value)
      return
    }
    const run = animate(0, value, { duration: 0.6, ease: EASE, onUpdate: setShown })
    // React's dev-mode double effect would otherwise count as "mounted" and skip the first count-up.
    const settle = window.setTimeout(() => (mounted.current = true), 0)
    return () => {
      run.stop()
      window.clearTimeout(settle)
    }
  }, [value, reduced])

  return <span className={className}>{format(reduced ? value : shown)}</span>
}

/**
 * When `value` changes after the first load, tint the background for 600 ms so the eye goes to what changed
 * (Von Restorff). The tint is a bonus: the figure inside keeps its sign and arrow, so colour never carries
 * the meaning alone. Off with reduced motion.
 */
export function FlashOnChange({ value, children }: { value: number | null; children: ReactNode }) {
  const reduced = useReducedMotion('tickers')
  const previous = useRef(value)
  const [tint, setTint] = useState<'up' | 'down' | null>(null)

  useEffect(() => {
    const before = previous.current
    previous.current = value
    if (reduced || before == null || value == null || before === value) return
    setTint(value > before ? 'up' : 'down')
    const t = window.setTimeout(() => setTint(null), 600)
    return () => window.clearTimeout(t)
  }, [value, reduced])

  return (
    <span
      data-flash={tint ?? undefined}
      className={cn('-mx-1 inline-block rounded-md px-1 transition-colors duration-[600ms]', tint === 'up' && 'bg-gain/25', tint === 'down' && 'bg-loss/25')}
    >
      {children}
    </span>
  )
}
