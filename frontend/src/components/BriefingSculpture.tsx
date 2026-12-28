import { useEffect, useRef, useState } from 'react'
import { Color, Group, Mesh, PerspectiveCamera, Scene, ShaderMaterial, WebGLRenderer } from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SignalField } from './SignalField'

gsap.registerPlugin(ScrollTrigger)

// A stack of machined fins. The bands simulate long studio lights reflected in the bevels.
// The object illustrates a sound wave and carries no stock data.
const vertexShader = `
varying vec3 n, eye, local;
void main(){
  vec4 p = modelViewMatrix * vec4(position, 1.);
  n = normalMatrix * normal;
  eye = -p.xyz;
  local = position;
  gl_Position = projectionMatrix * p;
}`
const fragmentShader = `
varying vec3 n, eye, local;
uniform vec3 tint;
uniform float phase;
float strip(float position, float width){
  return 1. - smoothstep(0.,width,abs(position));
}
void main(){
  vec3 N = normalize(n);
  vec3 V = normalize(eye);
  vec3 R = reflect(-V, N);
  float edge = pow(1.-max(0.,dot(N,V)),2.);
  float y = R.y + .22 * R.x + .14 * sin(R.x*4.+phase+local.y);
  float glint = strip(y-.62,.32) + strip(y+.35,.085) + strip(R.x-.72,.13);
  float softbox = smoothstep(-.28,.66,y) * .66 + strip(y+.80,.24)*.45;
  float grain = fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  vec3 base = mix(vec3(.046,.036,.111),tint,.27 + .3*sin(phase + local.y*1.6)+.16*R.z);
  vec3 color = mix(base,vec3(.73,.74,.95),softbox);
  color += tint * edge * .58 + vec3(.91,.92,1.) * glint * .77;
  color += strip(y-.15,.025) * vec3(.6,.52,.87);
  color *= .86 + .14*local.y;
  gl_FragColor = vec4(color + (grain-.5)*.026,1.);
}`

export function BriefingSculpture({ tour = false, frozen }: {tour?: boolean; frozen: boolean}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [fallback,setFallback] = useState(false)
  const clock = useRef({ elapsed: 0, progress: 0, x: 0, y: 0 })
  useEffect(() => {
    const el = canvas.current
    if (!el || fallback) return
    const context = el.getContext('webgl2', {alpha:true, antialias:true, preserveDrawingBuffer:true})
    if (!context) { setFallback(true); return }
    const renderer = new WebGLRenderer({canvas:el,context,alpha:true,antialias:true})
    const scene = new Scene()
    const camera = new PerspectiveCamera(33, 1, .1, 60)
    const group = new Group()
    scene.add(group)
    const geometry = new RoundedBoxGeometry(.135, 2.4, 1.85, 5, .066)
    const fins = Array.from({length: 21},(_,index) => {
      const violet = index % 7 === 2 || index % 7 === 3
      const tint = violet ? new Color().setRGB(.54,.32,1.) : new Color().setRGB(.45,.47,.77)
      const fin = new Mesh(geometry, new ShaderMaterial({
        vertexShader,fragmentShader,uniforms:{tint:{value:tint},phase:{value:0}},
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
      const turn = tour ? p * Math.PI * 1.8 : p * 1.4
      group.rotation.set(.16+.12*Math.cos(t*.43)+c.y*.24, -.52+.16*Math.sin(t*.33)+turn+c.x*.38, .39+.045*Math.sin(t*.5)+turn*.32)
      const spread = tour ? .18 + .042*Math.sin(p*Math.PI*3) : .177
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
      const distance = tour ? 9.3 - 3.6*Math.sin(p*Math.PI)**2 : 9.4 - 4.9*p*p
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
      if (now-last >= 32) {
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
      scrollTrigger:{trigger:el.closest('section'), start:tour ? 'top 55%' : 'top top', end:tour ? 'bottom 60%' : 'bottom top', scrub:.45}})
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
  }, [fallback,frozen,tour])
  if (fallback) return <div data-testid={tour ? undefined : 'welcome-art'} className="absolute inset-0"><SignalField compact paused={frozen}/></div>
  return <canvas className="absolute inset-0 size-full" aria-hidden ref={canvas} data-testid={tour ? 'tour-art' : 'welcome-art'} />
}
