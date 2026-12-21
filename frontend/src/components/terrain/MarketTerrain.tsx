import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { DataTableToggle } from '@/components/charts/DataTableToggle'
import { Delta } from '@/components/Delta'
import { useGesturesOptional } from '@/components/gestures/GestureProvider'
import { useMode, useWidth } from '@/hooks/useChartHooks'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { layoutTreemap, nextTile, tileFill, type Tile, type TreeInput } from '@/lib/chart'
import { formatRs } from '@/lib/format'
import type { MarketTerrain as TerrainData } from '@/lib/market'

/*
  Graphics notes (for the Computer Graphics part of the proposal, §9):
  - Scene graph: scene -> ground plane (custom grid shader) + one InstancedMesh holding every company's block
    (one draw call for ~700 boxes) + lights are computed in the block shader itself.
  - Camera: a perspective camera orbiting the centre (OrbitControls: drag to orbit, wheel/pinch to zoom).
  - Picking: a Raycaster turns the pointer position into a ray and returns the block (instanceId) it hits.
  - Shaders: the blocks use a small custom GLSL program: Lambert-style diffuse light from a fixed direction, a
    height gradient (darker at the foot so the skyline reads) and a rim light on the edges facing away from the camera.
    The ground draws its grid lines procedurally (fwidth for even line widths) and fades out with distance.
*/

const SIZE = 100 // the layout's square, in world units
const MAX_H = 26 // the tallest block (the largest company)

const BLOCK_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vColor;
  varying float vHeight;
  varying vec3 vView;
  void main() {
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    vColor = instanceColor;
    vHeight = position.y + 0.5; // 0 at the foot of the box, 1 at the top
    vView = normalize(cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`
const BLOCK_FRAG = /* glsl */ `
  uniform vec3 uLight;
  uniform float uRim;
  varying vec3 vNormal;
  varying vec3 vColor;
  varying float vHeight;
  varying vec3 vView;
  void main() {
    float diffuse = max(dot(normalize(vNormal), normalize(uLight)), 0.0);
    float shade = 0.55 + 0.45 * diffuse;            // ambient + diffuse
    float foot = mix(0.72, 1.0, smoothstep(0.0, 0.6, vHeight)); // darker near the ground
    float rim = pow(1.0 - max(dot(normalize(vNormal), vView), 0.0), 3.0) * uRim;
    gl_FragColor = vec4(vColor * shade * foot + rim, 1.0);
  }
`
const GROUND_VERT = /* glsl */ `
  varying vec2 vXZ;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vXZ = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`
const GROUND_FRAG = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uLine;
  varying vec2 vXZ;
  void main() {
    vec2 g = abs(fract(vXZ / 5.0 - 0.5) - 0.5) / fwidth(vXZ / 5.0);
    float line = 1.0 - min(min(g.x, g.y), 1.0);
    float fade = 1.0 - smoothstep(60.0, 120.0, length(vXZ));
    gl_FragColor = vec4(mix(uBase, uLine, line * 0.6 * fade), 1.0);
  }
`

function webglAvailable(): boolean {
  if (typeof window === 'undefined' || (window as unknown as { __psxNoWebGL?: boolean }).__psxNoWebGL) return false
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'))
  } catch {
    return false
  }
}

interface Block extends Tile {
  height: number
  cap: number
}

const spoken = (pct: number | null) =>
  pct == null ? 'no move available' : `${pct > 0.005 ? 'up' : pct < -0.005 ? 'down' : 'unchanged'} ${Math.abs(pct).toFixed(2)} percent today`

/**
 * The 3D market terrain (PLAN phase 10, proposal §9): every listed company with a known market value is a block;
 * sectors form neighbourhoods (laid out like the treemap); block height = market value, colour = today's move on the
 * same blue/orange scale as every other chart. Mouse: drag to orbit, wheel to zoom, click a block to select it.
 * Keyboard: arrows move the selection, Shift+arrows turn the view, + and − zoom, Enter opens the company.
 * Camera gestures: a swipe turns the view while this page is open. With reduced motion there is no fly-in.
 * The largest companies are in the table; where WebGL is missing, a note points to the flat heatmap above.
 */
export function MarketTerrain({ data }: { data: TerrainData }) {
  const [webgl] = useState(webglAvailable)
  if (!webgl) {
    return (
      <p className="rounded-xl border border-border p-4 text-sm" data-testid="terrain-fallback">
        This browser cannot draw 3D graphics (WebGL). The flat heatmap under &ldquo;Sectors today&rdquo; above shows the same companies, sized by market value and
        coloured by today&rsquo;s move.
      </p>
    )
  }
  return <Terrain data={data} />
}

function Terrain({ data }: { data: TerrainData }) {
  const mode = useMode()
  const reduced = useReducedMotion()
  const gestures = useGesturesOptional()
  const navigate = useNavigate()
  const { ref: box, width } = useWidth<HTMLDivElement>()
  const mount = useRef<HTMLDivElement>(null)
  const api = useRef<{ select: (i: number | null) => void; rotate: (rad: number) => void; zoom: (f: number) => void } | null>(null)
  const [selected, setSelected] = useState<number | null>(null)

  const height = width < 640 ? 360 : 480

  const blocks: Block[] = useMemo(() => {
    const items: (TreeInput & { cap: number })[] = data.sectors.flatMap((s) =>
      s.companies.map((c) => ({ symbol: c.symbol, name: c.name, sector: s.sector, value: Math.sqrt(c.market_cap), weight_pct: 0, change_pct: c.change_pct, cap: c.market_cap })),
    )
    const maxCap = Math.max(...items.map((i) => i.cap), 1)
    const { tiles } = layoutTreemap(items, SIZE, SIZE, { gap: 0.35, sectorLabel: 0 })
    const capOf = new Map(items.map((i) => [i.symbol, i.cap]))
    return tiles.map((t) => {
      const cap = capOf.get(t.symbol) ?? 0
      return { ...t, cap, height: Math.max(0.4, MAX_H * Math.sqrt(cap / maxCap)) }
    })
  }, [data])

  // ---- the three.js scene (built once per data/theme; React only shows the panel around it)
  useEffect(() => {
    const el = mount.current
    if (!el || width === 0 || blocks.length === 0) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(width, height)
    const bg = mode === 'dark' ? 0x0b1220 : 0xf4f5f8
    renderer.setClearColor(bg)
    el.appendChild(renderer.domElement)
    renderer.domElement.setAttribute('aria-hidden', 'true')
    renderer.domElement.dataset.testid = 'terrain-canvas'

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.5, 600)
    const home = new THREE.Vector3(0, 95, 105)
    camera.position.copy(reduced ? home : new THREE.Vector3(0, 230, 40))
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(0, 0, 0)
    controls.minDistance = 40
    controls.maxDistance = 260
    controls.maxPolarAngle = Math.PI * 0.47
    controls.enableDamping = false
    controls.update()

    // ground
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.ShaderMaterial({
        vertexShader: GROUND_VERT,
        fragmentShader: GROUND_FRAG,
        uniforms: {
          uBase: { value: new THREE.Color(bg) },
          uLine: { value: new THREE.Color(mode === 'dark' ? 0x334155 : 0xc7cbd6) },
        },
        extensions: { derivatives: true } as never,
      }),
    )
    ground.rotation.x = -Math.PI / 2
    scene.add(ground)

    // blocks: one instanced mesh
    const geo = new THREE.BoxGeometry(1, 1, 1)
    const mat = new THREE.ShaderMaterial({
      vertexShader: BLOCK_VERT,
      fragmentShader: BLOCK_FRAG,
      uniforms: { uLight: { value: new THREE.Vector3(0.5, 1.0, 0.35) }, uRim: { value: mode === 'dark' ? 0.35 : 0.18 } },
    })
    const mesh = new THREE.InstancedMesh(geo, mat, blocks.length)
    const m4 = new THREE.Matrix4()
    const colors = blocks.map((b) => new THREE.Color(tileFill(b.change_pct, mode)))
    blocks.forEach((b, i) => {
      const w = Math.max(0.3, (b.x1 - b.x0) * 0.86)
      const d = Math.max(0.3, (b.y1 - b.y0) * 0.86)
      m4.compose(
        new THREE.Vector3((b.x0 + b.x1) / 2 - SIZE / 2, b.height / 2, (b.y0 + b.y1) / 2 - SIZE / 2),
        new THREE.Quaternion(),
        new THREE.Vector3(w, b.height, d),
      )
      mesh.setMatrixAt(i, m4)
      mesh.setColorAt(i, colors[i])
    })
    scene.add(mesh)

    // the selection marker: a thin ring of light on top of the chosen block
    const marker = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: mode === 'dark' ? 0xffffff : 0x111827, wireframe: true }))
    marker.visible = false
    scene.add(marker)

    let frame = 0
    const render = () => renderer.render(scene, camera)
    const requestRender = () => {
      if (!frame) frame = requestAnimationFrame(() => ((frame = 0), render()))
    }
    controls.addEventListener('change', requestRender)

    // fly-in (skipped with reduced motion)
    let fly = 0
    if (!reduced) {
      const from = camera.position.clone()
      const start = performance.now()
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / 1400)
        const e = 1 - Math.pow(1 - t, 3)
        camera.position.lerpVectors(from, home, e)
        controls.update()
        render()
        if (t < 1) fly = requestAnimationFrame(step)
      }
      fly = requestAnimationFrame(step)
    } else render()

    const select = (i: number | null) => {
      if (i == null) {
        marker.visible = false
      } else {
        const b = blocks[i]
        const w = (b.x1 - b.x0) * 0.86 + 0.5
        const d = (b.y1 - b.y0) * 0.86 + 0.5
        marker.scale.set(w, b.height + 0.5, d)
        marker.position.set((b.x0 + b.x1) / 2 - SIZE / 2, b.height / 2, (b.y0 + b.y1) / 2 - SIZE / 2)
        marker.visible = true
      }
      requestRender()
    }
    const rotate = (rad: number) => {
      const off = camera.position.clone().sub(controls.target)
      off.applyAxisAngle(new THREE.Vector3(0, 1, 0), rad)
      camera.position.copy(controls.target).add(off)
      controls.update()
      requestRender()
    }
    const zoom = (f: number) => {
      const off = camera.position.clone().sub(controls.target).multiplyScalar(f)
      const len = THREE.MathUtils.clamp(off.length(), controls.minDistance, controls.maxDistance)
      camera.position.copy(controls.target).add(off.setLength(len))
      controls.update()
      requestRender()
    }
    api.current = { select, rotate, zoom }

    // picking
    const ray = new THREE.Raycaster()
    const ndc = new THREE.Vector2()
    let down: { x: number; y: number } | null = null
    const pick = (ev: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect()
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      const hit = ray.intersectObject(mesh)[0]
      return hit?.instanceId ?? null
    }
    const onDown = (ev: PointerEvent) => (down = { x: ev.clientX, y: ev.clientY })
    const onUp = (ev: PointerEvent) => {
      if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5) return // that was a drag, not a click
      const i = pick(ev)
      setSelected(i)
    }
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onUp)

    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(fly)
      api.current = null
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      controls.dispose()
      geo.dispose()
      mat.dispose()
      ground.geometry.dispose()
      ;(ground.material as THREE.Material).dispose()
      marker.geometry.dispose()
      ;(marker.material as THREE.Material).dispose()
      mesh.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [blocks, width, height, mode, reduced])

  useEffect(() => {
    api.current?.select(selected)
  }, [selected, blocks])

  // camera gestures: a swipe turns the terrain while it is on screen
  useEffect(() => {
    if (!gestures?.setSwipeHandler) return
    gestures.setSwipeHandler((dir) => {
      api.current?.rotate(dir === 'next' ? -Math.PI / 6 : Math.PI / 6)
      return 'Turned the 3D market'
    })
    return () => gestures.setSwipeHandler?.(null)
  }, [gestures])

  const onKey = (e: KeyboardEvent) => {
    const key = e.key
    if (key.startsWith('Arrow') && e.shiftKey) {
      e.preventDefault()
      if (key === 'ArrowLeft') api.current?.rotate(Math.PI / 12)
      else if (key === 'ArrowRight') api.current?.rotate(-Math.PI / 12)
      else if (key === 'ArrowUp') api.current?.zoom(0.85)
      else api.current?.zoom(1.15)
      return
    }
    if (key.startsWith('Arrow')) {
      e.preventDefault()
      if (selected == null) return setSelected(0)
      const next = nextTile(blocks, blocks[selected], key as 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown')
      if (next) setSelected(blocks.indexOf(next as Block))
    } else if (key === '+' || key === '=') {
      e.preventDefault()
      api.current?.zoom(0.85)
    } else if (key === '-' || key === '_') {
      e.preventDefault()
      api.current?.zoom(1.15)
    } else if (key === 'Enter' && selected != null) {
      e.preventDefault()
      void navigate(`/stock/${blocks[selected].symbol}`)
    } else if (key === 'Home') {
      e.preventDefault()
      setSelected(0)
    } else if (key === 'Escape') {
      setSelected(null)
    }
  }

  const sel = selected == null ? null : blocks[selected]
  const largest = [...blocks].sort((a, b) => b.cap - a.cap).slice(0, 30)
  const up = blocks.filter((b) => (b.change_pct ?? 0) > 0.005).length
  const down = blocks.filter((b) => (b.change_pct ?? 0) < -0.005).length
  const summary = `3D market terrain: ${blocks.length} companies in ${data.sectors.length} sectors; taller blocks are larger companies. ${up} rose and ${down} fell today. The largest is ${largest[0]?.symbol ?? 'none'}.`

  const view = (
    <figure className="m-0">
      <div ref={box} className="relative w-full overflow-hidden rounded-xl border border-border" style={{ height }}>
        <div
          ref={mount}
          tabIndex={0}
          role="application"
          aria-roledescription="3D map"
          aria-label={`${summary} Arrow keys select a company, Shift and arrows turn and zoom, plus and minus zoom, Enter opens the selected company.`}
          onKeyDown={onKey}
          className="h-full w-full outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
          data-testid="terrain"
        />
        {sel && (
          <div className="pointer-events-auto absolute left-3 top-3 w-64 rounded-xl border border-border bg-surface/95 p-3 text-sm shadow-card" data-testid="terrain-selection">
            <p className="font-bold">{sel.symbol}</p>
            <p className="truncate text-xs text-muted">{sel.name}</p>
            <p className="text-xs text-muted">{sel.sector}</p>
            <dl className="num mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
              <dt className="text-muted">Today</dt>
              <dd className="text-right">{sel.change_pct == null ? '—' : <Delta value={sel.change_pct} />}</dd>
              <dt className="text-muted">Market value</dt>
              <dd className="text-right font-semibold">{formatRs(sel.cap, { compact: true })}</dd>
            </dl>
            <Link to={`/stock/${sel.symbol}`} className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold underline underline-offset-2" data-testid="terrain-open">
              Open {sel.symbol}
            </Link>
          </div>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">
        Drag to turn, scroll or pinch to zoom, click a block. Keyboard: arrows select, Shift + arrows turn and zoom, Enter opens.{' '}
        {data.left_out > 0 && `${data.left_out} companies without a known market value are not drawn.`}
      </p>
      <div role="status" aria-live="polite" className="sr-only">
        {sel && `${sel.symbol}, ${sel.name}, ${sel.sector}: ${spoken(sel.change_pct)}, market value ${formatRs(sel.cap, { compact: true })}.`}
      </div>
    </figure>
  )
  const table = (
    <div className="max-h-96 overflow-auto" tabIndex={0} role="region" aria-label="Largest companies table">
      <table className="num w-full text-sm" data-testid="terrain-table">
        <caption className="sr-only">The 30 largest companies drawn in the terrain, by market value, with today&rsquo;s move</caption>
        <thead className="sticky top-0 bg-surface">
          <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted">
            <th scope="col" className="py-2 pr-3 font-semibold">Company</th>
            <th scope="col" className="py-2 pr-3 font-semibold">Sector</th>
            <th scope="col" className="py-2 pr-3 text-right font-semibold">Market value</th>
            <th scope="col" className="py-2 text-right font-semibold">Today</th>
          </tr>
        </thead>
        <tbody>
          {largest.map((b) => (
            <tr key={b.symbol} className="border-b border-border last:border-0">
              <th scope="row" className="py-1.5 pr-3 text-left font-medium">
                <Link to={`/stock/${b.symbol}`} className="underline underline-offset-2">{b.symbol}</Link>
              </th>
              <td className="py-1.5 pr-3 text-left">{b.sector}</td>
              <td className="py-1.5 pr-3 text-right">{formatRs(b.cap, { compact: true })}</td>
              <td className="py-1.5 text-right">{b.change_pct == null ? '—' : <Delta value={b.change_pct} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
  return <DataTableToggle chart={view} table={table} noun="3D view" />
}
