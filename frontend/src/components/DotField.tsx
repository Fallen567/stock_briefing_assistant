import { useEffect, useRef } from 'react'
import { BufferGeometry, Float32BufferAttribute, PerspectiveCamera, Points, PointsMaterial, Scene, WebGLRenderer } from 'three'

export function DotField({paused}: {paused:boolean}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || paused) return
    const context = canvas.getContext('webgl2', {alpha:true})
    if (!context) return
    const renderer = new WebGLRenderer({canvas, context, alpha:true})
    const scene = new Scene()
    const camera = new PerspectiveCamera(55,1,.1,40)
    camera.position.z = 8
    const vertices:number[] = []
    for (let x=-90;x<=90;x++) for (let z=-32;z<=32;z++) {
      vertices.push(x*.17, Math.sin(x*.06+z*.07)*.65-1.8,z*.17)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position',new Float32BufferAttribute(vertices,3))
    const material = new PointsMaterial({color:0x80c6ff,size:.017})
    const wave = new Points(geometry,material)
    scene.add(wave)
    let frame=0, last=0, visible=false
    function draw(now:number) {
      if(now-last>=1000/30) {
        wave.rotation.y = Math.sin(now*.00014)*.17
        renderer.render(scene,camera)
        last=now
      }
      frame=requestAnimationFrame(draw)
    }
    const sync=()=>{
      cancelAnimationFrame(frame)
      if(visible && !document.hidden) frame=requestAnimationFrame(draw)
    }
    const resize=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect
      if(!width || !height) return
      camera.aspect=width/height
      camera.updateProjectionMatrix()
      renderer.setSize(width,height,false)
    })
    const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync()})
    resize.observe(canvas)
    observer.observe(canvas)
    document.addEventListener('visibilitychange',sync)
    return ()=>{
      document.removeEventListener('visibilitychange',sync)
      observer.disconnect()
      resize.disconnect()
      cancelAnimationFrame(frame)
      material.dispose()
      geometry.dispose()
      renderer.dispose()
    }
  },[paused])
  return <canvas className="dots" ref={ref} aria-hidden="true"/>
}
