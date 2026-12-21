import { useEffect, useRef } from 'react'

// Static pixel art. A fixed seed keeps every window in place across theme changes.
function draw(canvas: HTMLCanvasElement, dark: boolean) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = canvas.width = Math.ceil(canvas.clientWidth / 2)
  const h = canvas.height = Math.ceil(canvas.clientHeight / 2)
  if (!w || !h) return
  let seed = 328
  function rand(n: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed / 4294967296 * n)
  }
  const rect = (x: number, y: number, a: number, b: number, color: string) => {
    ctx.fillStyle = color
    ctx.fillRect(Math.floor(x), Math.floor(y), a, b)
  }
  const shore = h - 25
  const sky = ctx.createLinearGradient(0, 0, 0, shore)
  const colors = dark ? ['#090d24','#191744','#58377f','#de7390','#ffbf89'] : ['#d8deff','#f1efff','#c8bdff','#ffbec5','#ffdfac']
  ;[0, .5, .76, .92, 1].forEach((stop, i) => sky.addColorStop(stop, colors[i]))
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  const ink = dark ? '#100e2c' : '#342e60'
  const lit = dark ? '#ffe2a0' : '#ffdbb8'
  const haze = dark ? '#bea1ff' : '#8064cc'
  ctx.font = '7px monospace'
  for (let i = 0; i < w; i++) {
    const x = rand(w), y = rand(shore)
    ctx.globalAlpha = Math.abs(x / w - .5) > .34 ? .6 : .12
    ctx.fillStyle = dark ? '#fff5fd' : haze
    ctx.fillText(['.', '.', '+', '*', ':'][rand(5)], x, y)
  }
  ctx.globalAlpha = 1
  const sun = Math.round(w * .73)
  for (let y = -19; y <= 19; y++) {
    const r = Math.round(Math.sqrt(361 - y * y))
    if (y < 4 || y % 4) rect(sun - r, shore - 53 + y, r * 2, 1, '#fff1ba')
  }
  for (let i = 0; i < w / 12; i++) {
    const x = rand(w), y = shore - 29 - rand(70)
    for (let j = 0; j < 7; j++) rect(x + rand(32), y + rand(5), rand(29), 1, '#fff4ed55')
  }
  for (let layer = 0; layer < 3; layer++) {
    const face = [dark ? '#79518c' : '#ab86bc', dark ? '#362660' : '#7563a5', ink][layer]
    for (let x = -3; x < w;) {
      const width = 6 + rand(13)
      const height = 5 + rand([28, 39, 14][layer])
      const y = shore - height
      rect(x, y, width, height, face)
      rect(x + 2, y - 3, 4, 3, face)
      if (rand(3) === 1) rect(x + 3, y - 10, 1, 9, face)
      rect(x, y, 2, height, '#110c352f')
      for (let a = 3; a < width - 1; a += 3)
        for (let b = 2; b < height; b += 4)
          if (rand(3)) rect(x + a, y + b, 1, 2, rand(3) ? haze : lit)
      x += width + rand(3)
    }
    if (layer !== 1) continue
    // Stepped glass towers, aerials and a rooftop beacon.
    for (const fraction of [.055, .18, .84, .95]) {
      const x = Math.floor(w * fraction)
      const y = shore - 46 - rand(24)
      rect(x, y - 13, 1, 14, ink)
      rect(x, y - 14, 1, 1, lit)
      for (let k = 0; k < 3; k++) rect(x - 4 - k * 3, y + k * 6, 9 + k * 6, shore - y - k * 6, face)
      for (let k = -8; k <= 8; k += 3)
        rect(x + k, y + Math.abs(k) * 2, 1, shore - y, k < 0 ? ink : '#d297cd')
      for (let k = 16; k < shore - y; k += 4) rect(x - 9, y + k, 19, 1, ink)
    }
    // White marble mausoleum with a stepped plinth and pointed arches.
    const cx = Math.floor(w * .43)
    for (let y = 0; y < 15; y++) {
      const radius = Math.round(Math.sqrt(225 - y * y))
      rect(cx - radius, shore - 48 - y, radius * 2, 1, '#fff1d9')
      rect(cx - radius, shore - 48 - y, Math.floor(radius / 2), 1, '#c3aedc')
    }
    rect(cx, shore - 66, 1, 4, ink)
    rect(cx - 24, shore - 48, 48, 32, '#ffe5ce')
    rect(cx - 24, shore - 48, 10, 32, '#bea5d3')
    for (let j = 0; j < 3; j++) {
      const x = cx - 9 + j * 11
      for (let y = 0; y < 24; y++) {
        const r = Math.min(4, Math.floor(Math.sqrt(y * 3)))
        rect(x - r, shore - 43 + y, 2 * r, 1, face)
      }
      rect(cx - 26 - j * 2, shore - 19 + j * 2, 52 + j * 4, 2, '#ecd4e7')
    }
  }
  rect(0, shore, w, 25, dark ? '#241b4a' : '#645893')
  for (let i = 0; i < w * 2; i++) {
    const x = rand(w), y = rand(25)
    rect(x, shore + y, 1 + rand(7), 1, Math.abs(x - sun) < 8 + rand(22) ? lit : [ink, haze, '#ef9bbd', '#8078ca'][rand(4)])
  }
  rect(0, shore - 2, w, 3, ink)
  for (let x = 0; x < w; x += 11) rect(x, shore - 2, 2, 1, lit)
}

export function Harbour({ dark }: { dark: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const resize = new ResizeObserver(() => draw(canvas, dark))
    resize.observe(canvas)
    return () => resize.disconnect()
  }, [dark])
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0" data-testid="welcome-art">
      <canvas ref={ref} className="h-full w-full [image-rendering:pixelated]" />
      <div className="absolute inset-0 bg-gradient-to-b from-background/25 via-background/65 to-transparent" />
    </div>
  )
}
