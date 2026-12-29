import { useEffect, useRef, useState } from 'react'
import {
  CanvasTexture, CircleGeometry, Color, CylinderGeometry, Group, IcosahedronGeometry,
  Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, ShaderMaterial, TorusGeometry, WebGLRenderer,
  type BufferGeometry, type Material,
} from 'three'
import type { MotionValue } from 'motion/react'
import { Coins, Orbit } from 'lucide-react'
import { vertexShader, fragmentShader } from './metal'

function metal(tint:number,phase:number) {
  return new ShaderMaterial({vertexShader,fragmentShader, defines:{MIDNIGHT:1}, uniforms:{
    tint:{value:new Color(tint)},phase:{value:phase},
  }})
}

// A decorative engraved token. No market data or currency amount is drawn on it.
function engraving() {
  const stamp=document.createElement('canvas')
  stamp.width=stamp.height=512
  const ink=stamp.getContext('2d')!
  ink.translate(256,256)
  ink.fillStyle='#132338'
  ink.textAlign='center'
  ink.font='italic bold 218px Georgia, serif'
  ink.fillText('Rs',-6,62)
  for(let i=0;i<72;i++){
    ink.fillRect(-2,192,4,i%6===0 ? 31 : 16)
    ink.rotate(Math.PI/36)
  }
  return new CanvasTexture(stamp)
}

function sculpture(coins:boolean) {
  const group=new Group()
  const silver=metal(0xacc9df,.75)
  const copper=metal(0xf59e41,2.8)
  const parts:Mesh[]=[]
  const add=(parent:Group,shape:BufferGeometry,finish:Material)=>{
    const mesh=new Mesh(shape,finish)
    parts.push(mesh)
    parent.add(mesh)
    return mesh
  }
  const pieces:Group[]=[]
  let stamp:CanvasTexture | undefined
  if(coins){
    stamp=engraving()
    const print=new MeshBasicMaterial({map:stamp,transparent:true})
    for(let i=0;i<3;i++){
      const token=new Group()
      group.add(token)
      pieces.push(token)
      const body=add(token,new CylinderGeometry(1,1,.18,96),i===1 ? copper : silver)
      body.rotation.x=Math.PI/2
      for(const z of [-.082,.082]){
        const edge=add(token,new TorusGeometry(.97,.036,10,96),silver)
        edge.position.z=z
      }
      const ring=add(token,new TorusGeometry(.85,.014,8,96),copper)
      ring.position.z=.095
      add(token,new CircleGeometry(.94,96),print).position.z=.1
    }
  } else {
    add(group,new IcosahedronGeometry(.72,0),copper)
    for(let i=0;i<4;i++){
      const band=new Group()
      group.add(band)
      pieces.push(band)
      add(band,new TorusGeometry(.91+i*.21,.064,16,110),i%2 ? silver : copper)
    }
  }
  const pose=(p:number)=>{
    if(coins){
      group.rotation.set(-.29,-.55+p*.8,.12)
      pieces.forEach((token,i)=>{
        const depth=i-1
        token.position.set(depth*(.66+.34*p),depth*(.18+.35*p),depth*.42)
        token.rotation.set(-.34+i*.13,.56-depth*.25+(1-p)*3.6,.12*depth)
      })
    }else{
      group.rotation.set(.22+p*1.2,-.8+p*2.6,.45)
      pieces.forEach((band,i)=>band.rotation.set(i*.73+p*1.2,i*.29-p*.8,0))
    }
    group.scale.setScalar(.77+.23*p)
  }
  return {group,pose,dispose:()=>{
    for(const mesh of parts) mesh.geometry.dispose()
    for(const material of new Set(parts.map(m=>m.material as Material))) material.dispose()
    stamp?.dispose()
  }}
}

export default function FolioObject({coins,progress,still}: {coins:boolean; progress:MotionValue<number>; still:boolean}) {
  const canvas=useRef<HTMLCanvasElement>(null)
  const [fallback,setFallback]=useState(false)
  useEffect(()=>{
    const el=canvas.current
    if(!el) return
    const context=el.getContext('webgl2',{alpha:true,antialias:true})
    if(!context){setFallback(true);return}
    // A previous mount may have left 2D texture flags on this canvas.
    // Three creates 3D placeholder textures during renderer initialization.
    context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false)
    context.pixelStorei(context.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    const renderer=new WebGLRenderer({canvas:el,context,alpha:true,antialias:true})
    const scene=new Scene()
    const camera=new PerspectiveCamera(36,1,.1,35)
    const model=sculpture(coins)
    scene.add(model.group)
    const paint=()=>{
      model.pose(still ? .94 : progress.get())
      renderer.render(scene,camera)
    }
    const resize=()=>{
      const w=el.clientWidth,h=el.clientHeight
      if(!w || !h) return
      renderer.setPixelRatio(Math.min(devicePixelRatio,2))
      renderer.setSize(w,h,false)
      camera.aspect=w/h
      camera.position.z=(coins ? 5.8 : 5.55)/Math.min(1,camera.aspect/(coins ? 1.28 : 1))
      camera.updateProjectionMatrix()
      paint()
    }
    const observer=new ResizeObserver(resize)
    observer.observe(el)
    resize()
    const unsubscribe=still ? undefined : progress.on('change',paint)
    return ()=>{
      unsubscribe?.()
      observer.disconnect()
      model.dispose()
      renderer.dispose()
    }
  },[coins,progress,still])
  const Icon=coins ? Coins : Orbit
  return fallback ? <Icon size={132} strokeWidth={1}/> : <canvas ref={canvas} className="size-full"/>
}
