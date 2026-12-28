import { useEffect, useRef } from 'react'
import { useReducedMotion } from '@/hooks/useReducedMotion'

// Layered curves like the engraving on a banknote. Decorative only.
// Use a flat canvas here so the portfolio never needs a WebGL renderer.
export function SignalField({ compact = false, paused = false }: { compact?: boolean; paused?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const elapsed = useRef(0)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!ctx || !canvas) return
    const still = reduced || paused
    let frame = 0, last = 0, time = elapsed.current, width = 0, height = 0
    let visible = false
    function paint() {
      if (!canvas || !ctx || !width || !height) return
      const t = time * .00055
      ctx.clearRect(0, 0, width, height)
      ctx.strokeStyle = getComputedStyle(canvas).color
      ctx.lineWidth = Math.max(.8, Math.min(1.35, width/360))
      const count = compact ? 42 : 72
      for (let i = 0; i < count; i++) {
        const v = i / count
        ctx.beginPath()
        ctx.globalAlpha = .26 + .64 * v
        for (let x = 0; x <= width+3; x+=3) {
          const u = x/width
          const phase = 7*u - t + v*3.8
          const amplitude = .1 + .16*Math.sin(u*3.14)
          const y = compact
            ? .49 + (v-.5)*.32 + amplitude*Math.sin(phase) + .085*Math.sin(12*u+t*.8-v)
            : .48 + (.16+.21*v)*Math.cos(phase) * Math.sin(u*3.14) + .12*(v-.5)
          ctx.lineTo(x,y*height)
        }
        ctx.stroke()
      }
    }
    const resize = () => {
      width = canvas.clientWidth
      height = canvas.clientHeight
      const scale = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = width * scale
      canvas.height = height * scale
      ctx.setTransform(scale, 0, 0, scale, 0, 0)
      paint()
    }
    const tick = (now: number) => {
      if (now - last > 40) {
        time += Math.min(60, now - last)
        last = now
        paint()
      }
      frame = requestAnimationFrame(tick)
    }
    const play = () => {
      cancelAnimationFrame(frame)
      if (!still && visible && !document.hidden) frame = requestAnimationFrame(tick)
    }
    const size = new ResizeObserver(resize)
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; play() })
    const theme = new MutationObserver(paint)
    theme.observe(document.documentElement, {attributes:true, attributeFilter:['class']})
    size.observe(canvas)
    observer.observe(canvas)
    document.addEventListener('visibilitychange', play)
    return () => {
      cancelAnimationFrame(frame)
      elapsed.current = time
      size.disconnect()
      observer.disconnect()
      theme.disconnect()
      document.removeEventListener('visibilitychange', play)
    }
  }, [compact, paused, reduced])
  return <canvas ref={ref} aria-hidden="true" data-testid={compact ? 'portfolio-art' : 'welcome-art'}
    className="pointer-events-none absolute inset-0 size-full text-accent" />
}
