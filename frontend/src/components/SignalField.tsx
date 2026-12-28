import { useEffect, useRef } from 'react'
import { Euler, Matrix4, Vector3 } from 'three'
import { useReducedMotion } from '@/hooks/useReducedMotion'

/** A decorative folded sheet of ink dots. No market values are encoded here.
 * Project with Three's rotation matrix and batch dots by depth on a transparent canvas.
 * This keeps the masthead available even without a WebGL context. */
export function SignalField({ compact = false, paused = false }: { compact?: boolean; paused?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const reduced = useReducedMotion()
  const elapsed = useRef(0)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!ctx || !canvas) return
    const still = reduced || paused
    const point = new Vector3()
    const rotation = new Matrix4()
    const angle = new Euler()
    let frame = 0, last = 0, time = elapsed.current, pointer = 0, drift = 0, width = 0, height = 0
    let visible = true
    function paint() {
      if (!canvas || !ctx || !width || !height) return
      const ink = getComputedStyle(canvas).color
      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = ink
      const paths = Array.from({length: 8}, () => new Path2D())
      const phase = reduced ? 0 : time * 0.00023
      const scroll = still ? 0 : Math.min(1, Math.max(0, -canvas.getBoundingClientRect().top / height))
      drift += (pointer - drift) * 0.065
      rotation.makeRotationFromEuler(angle.set(compact ? 0.38 + scroll * 0.5 : 0.13, compact ? phase + 0.5 : drift * 0.1, compact ? -0.34 : -0.06))
      const cols = compact ? 174 : Math.min(320, Math.ceil(width / 4))
      const rows = compact ? 46 : width < 600 ? 42 : 64
      for (let i = 0; i <= cols; i++) {
        const u = i / cols
        const x = (u - 0.5) * 2.35
        const a = u * Math.PI * 2
        for (let j = 0; j < rows; j++) {
          const v = j / (rows - 1)
          const b = v * Math.PI * 2
          if (compact) {
            const radius = 0.71 + 0.23 * Math.cos(b + 3*a) + 0.07 * Math.sin(5*a)
            point.set(radius * Math.cos(a), radius * Math.sin(a), 0.32 * Math.sin(b + 3*a) + 0.36 * Math.sin(3*a))
          } else {
            const fold = 4.4*x + 2.7*v + phase + drift * 0.32
            point.set(x, 0.39 * x*x + (0.09 + 0.17 * Math.abs(x)) * Math.sin(fold)
              + 0.055 * Math.cos(9*x - 4*v - phase) + 0.22*(v - 0.5), v - 0.5)
          }
          point.applyMatrix4(rotation)
          const depth = 4 / (4 - point.z)
          const scale = compact ? Math.min(height * 0.435, width * 0.41) : width / 2
          const px = width * 0.5 + scale * point.x * depth
          const py = compact ? height * 0.50 + scale * point.y * depth
            : height * (0.86 - point.y * depth * 0.68 + scroll * 0.08)
          const level = Math.min(7, Math.max(0, Math.floor((point.z + 0.64) * 6)))
          const size = (0.6 + level * 0.113) * (width < 580 && !compact ? 0.8 : 1)
          paths[level].rect(px, py, size, size)
        }
      }
      paths.forEach((path, i) => {
        ctx.globalAlpha = 0.25 + i * 0.103
        ctx.fill(path)
      })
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
    const move = (e: PointerEvent) => { pointer = e.clientX / window.innerWidth * 2 - 1 }
    const size = new ResizeObserver(resize)
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; play() })
    const theme = new MutationObserver(paint)
    theme.observe(document.documentElement, {attributes:true, attributeFilter:['class']})
    size.observe(canvas)
    observer.observe(canvas)
    if (!still) window.addEventListener('pointermove', move)
    document.addEventListener('visibilitychange', play)
    return () => {
      cancelAnimationFrame(frame)
      elapsed.current = time
      size.disconnect()
      observer.disconnect()
      theme.disconnect()
      window.removeEventListener('pointermove', move)
      document.removeEventListener('visibilitychange', play)
    }
  }, [compact, paused, reduced])
  return <canvas ref={ref} aria-hidden="true" data-testid={compact ? 'portfolio-art' : 'welcome-art'}
    className="pointer-events-none absolute inset-0 size-full text-accent" />
}
