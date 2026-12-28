import { vertexShader, fragmentShader } from './metal'
import { useEffect, useRef, useState } from 'react'
import { Color, Group, Mesh, PerspectiveCamera, Scene, ShaderMaterial, WebGLRenderer } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SignalField } from './SignalField'

gsap.registerPlugin(ScrollTrigger)

// A stack of machined fins. The bands simulate long studio lights reflected in the bevels.
// The object illustrates a sound wave and carries no stock data.
export function BriefingSculpture({ frozen }: {frozen: boolean}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [fallback,setFallback] = useState(false)
  const clock = useRef({ elapsed: 0, progress: 0, x: 0, y: 0 })
  useEffect(() => {
    const el = canvas.current
    if (!el || fallback) return
    const context = el.getContext('webgl2', {alpha:true, antialias:true, preserveDrawingBuffer:true})
    if (!context) { setFallback(true); return }
    // A previous mount may have left 2D texture flags on this canvas.
    // Three creates 3D placeholder textures during renderer initialization.
    context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false)
    context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    const renderer = new WebGLRenderer({canvas:el,context,alpha:true,antialias:true})
    const scene = new Scene()
    const camera = new PerspectiveCamera(33, 1, .1, 60)
    const group = new Group()
    scene.add(group)
    const geometry = new RoundedBoxGeometry(.135, 2.4, 1.85, 5, .066)
    const fins = Array.from({length: 21},(_,index) => {
      const copper = index % 7 === 2 || index % 7 === 3
      const tint = copper ? new Color().setRGB(.97,.39,.09) : new Color().setRGB(.08,.36,.66)
      const fin = new Mesh(geometry, new ShaderMaterial({
        vertexShader,fragmentShader,defines:{MIDNIGHT:1},uniforms:{tint:{value:tint},phase:{value:0}},
      }))
      group.add(fin)
      return fin
    })
    const c = clock.current
    const aim = { x:c.x, y:c.y }
    const move = (e:PointerEvent) => {
      aim.x = e.clientX/innerWidth - .5
      aim.y = e.clientY/innerHeight - .5
    }
    let frame = 0, last = 0, visible = false
    const render = () => {
      const t = c.elapsed / 1000
      const p = c.progress
      const turn = p * 1.4
      group.rotation.set(.16+.12*Math.cos(t*.43)+c.y*.24, -.52+.16*Math.sin(t*.33)+turn+c.x*.38, .39+.045*Math.sin(t*.5)+turn*.32)
      const spread = .177
      fins.forEach((fin,i) => {
        const v = (i - 10)/10
        const envelope = Math.sqrt(1.03 - v*v)
        const twist = v * (1.62+.45*Math.sin(t*.36)+turn*.4) + t*.27
        fin.position.set(v*10*spread,.25*Math.sin(v*3.4+t*.65),0)
        fin.rotation.x = twist
        fin.scale.y = (.36+.8*envelope) * (1+.13*Math.sin(v*5+t))
        fin.scale.z = .28+.76*envelope
        fin.material.uniforms.phase.value = v*2.5+t*.5
      })
      const distance = 8.3 - 3.8*p*p
      camera.position.z = distance / Math.min(1,camera.aspect)
      renderer.render(scene,camera)
    }
    const resize = () => {
      const w = el.clientWidth, h = el.clientHeight
      if (!w || !h) return
      camera.aspect = w/h
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(Math.min(1.7, devicePixelRatio))
      renderer.setSize(w,h,false)
      render()
    }
    const loop = (now:number) => {
      if (now-last >= 1000/30) {
        c.elapsed += Math.min(now-last,50)
        c.x += (aim.x-c.x)*.08
        c.y += (aim.y-c.y)*.08
        render()
        last = now
      }
      frame = requestAnimationFrame(loop)
    }
    const play = () => {
      cancelAnimationFrame(frame)
      if (visible && !frozen && !document.hidden) frame = requestAnimationFrame(loop)
    }
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; play() })
    const size = new ResizeObserver(resize)
    observer.observe(el)
    size.observe(el)
    resize()
    const tween = frozen ? null : gsap.fromTo(c, {progress:0}, {progress:1,ease:'none',
      scrollTrigger:{trigger:el.closest('section'), start:'top top', end:'bottom top', scrub:.45}})
    if (!frozen) window.addEventListener('pointermove',move)
    document.addEventListener('visibilitychange',play)
    return () => {
      tween?.scrollTrigger?.kill()
      tween?.kill()
      cancelAnimationFrame(frame)
      observer.disconnect()
      size.disconnect()
      window.removeEventListener('pointermove',move)
      document.removeEventListener('visibilitychange',play)
      fins.forEach(fin => fin.material.dispose())
      geometry.dispose()
      renderer.dispose()
    }
  }, [fallback,frozen])
  if (fallback) return <SignalField paused={frozen}/>
  return <canvas className="absolute inset-0 size-full" aria-hidden ref={canvas} data-testid="welcome-art" />
}
