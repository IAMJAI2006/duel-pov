import { basis, createRaster } from './pulse-raster.js'
import { infected } from './zombie-model.js'

const clamp=t=>Math.min(1,Math.max(0,t))
const mix=(a,b,t)=>a+(b-a)*t
const smooth=t=>clamp(t)**2*(3-2*clamp(t))
const stride=20, strike=10
const span=100, left=96, top=70, width=left*2, height=254, distance=315

function transform(m,origin,x,y,z) {
  return [origin[0]+m[0]*x+m[1]*y+m[2]*z,
    origin[1]+m[3]*x+m[4]*y+m[5]*z,origin[2]+m[6]*x+m[7]*y+m[8]*z]
}
function glow(c,x,y,r,tint) {
  const g=c.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,tint+'af')
  g.addColorStop(.31,tint+'63')
  g.addColorStop(1,tint+'00')
  c.fillStyle=g
  c.fillRect(x-r,y-r,r*2,r*2)
}

// Render in chest space with a perspective depth pass. Poses are independent
// of world bearings so all enemies can share one compact set of frames.
function bake(model,render,key,density) {
  const attacking=key>=stride
  const cycle=attacking ? 0 : Math.PI*2*key/stride
  const p=attacking?(key-stride)/(strike-1):0
  const drawBack=smooth(p/.55),lunge=smooth((p-.55)/.45)
  const reach=drawBack-lunge
  const strideX=Math.sin(cycle),swing=Math.cos(cycle)
  const bob=1-Math.abs(strideX)
  const stagger=strideX*.102
  const roll=stagger+.06-.14*reach+.21*lunge
  const pitch=.24+reach*.04+lunge*.1
  const torso=basis(.157*strideX-.29*reach+.24*lunge,pitch,roll)
  const chest=[0,0,-14]
  const head=[-strideX*4+3*reach,29+1.9*swing-3*reach-4*lunge,9+11*lunge]
  const neck=basis(-.14*swing,.016+reach*.22,-.16+swing*.124+.34*lunge)
  const waist=[-4*strideX,-51-bob*3,-14-8*lunge]
  const hips=basis(-.16*strideX,0,-stagger)
  const rasterWidth=Math.round(width*density),rasterHeight=Math.round(height*density)
  render.begin(rasterWidth,rasterHeight)
  function draw(mesh,m,origin) {
    const [x,y,z]=origin
    render.draw(mesh,m,0,0,0,[left*density,top*density,distance*density,distance-z,x,y])
  }
  draw(model.trunk,torso,chest)
  draw(model.skull,neck,head)
  draw(model.pelvis,hips,waist)
  const feet=[]
  for(const {s,arm,forearm,fingers,thigh,shin,foot} of model.limbs){
    const step=s*strideX,plant=Math.max(0,s*swing)
    const shoulder=transform(torso,chest,34*s,7,.5)
    // The unarmored arm reaches farther. On attack it draws back across
    // the body, opens and then swings down toward the camera.
    const high=s>0?1:0
    const lift=(high?1.06:.35)-step*.22
    const upperPitch=mix(-lift,high?-1.81:-.95,lunge)-reach*(high?.48:.27)
    const upper=basis(0,upperPitch,s*(.32+.13*step+reach*.59))
    const elbow=transform(upper,shoulder,2*s,-33,0)
    const lowerPitch=-(high?1.44:.85)+step*.29-reach*.88-lunge*(high?.21:.47)
    const lower=basis(-s*(.13+.57*lunge),lowerPitch,s*.14)
    const wrist=transform(lower,elbow,0,-31,0)
    const claw=basis(-s*.26,lowerPitch+.87+.19*swing,s*.34+.1*step)
    draw(arm,upper,shoulder)
    draw(forearm,lower,elbow)
    draw(fingers,claw,wrist)
    // Bend the advancing knee and let the planted foot trail the hips.
    const hip=transform(hips,waist,13*s,-4,0)
    const bend=.25+plant*.43+reach*.18
    const upperLeg=basis(0,-bend-.32*step,s*(.17-.07*step))
    const knee=transform(upperLeg,hip,0,-49,0)
    const lowerLeg=basis(0,bend-.24*step,s*.035)
    const ankle=transform(lowerLeg,knee,0,-49,0)
    draw(thigh,upperLeg,hip)
    draw(shin,lowerLeg,knee)
    draw(foot,basis(s*.18,-.18*step,0),ankle)
    const k=distance/(distance-ankle[2]-11)
    feet.push([ankle[0]*k,(-ankle[1]+13)*k])
  }
  render.commit()
  const image=document.createElement('canvas')
  image.width=rasterWidth
  image.height=rasterHeight
  const c=image.getContext('2d')
  c.drawImage(render.buffer,0,0)
  c.setTransform(density,0,0,density,left*density,top*density)
  c.globalCompositeOperation='lighter'
  for(const s of [-1,1]) {
    const [x,y,z]=transform(neck,head,s*6,0,12)
    const k=distance/(distance-z)
    glow(c,x*k,-y*k,12,'#ff3907')
  }
  glow(c,0,1,attacking?21:14,'#ff3b09')
  return {image,feet}
}

function frameBank() {
  const model=infected(),render=createRaster(),frames=new Map()
  // Bound the pose cache to ~19 MB even across device rotation. Each frame
  // is generated at most once, on demand, and downsampled at display size.
  const density=1.85
  return {
    get(key) {
      if(!frames.has(key))frames.set(key,bake(model,render,key,density))
      return frames.get(key)
    },
    release(){
      for(const {image} of frames.values())image.width=image.height=0
      frames.clear()
      render.dispose()
    }
  }
}

function signature(id) {
  let code=13
  for(const n of String(id))code=(Math.imul(code,31)+n.charCodeAt(0))>>>0
  // Scatter nearby numeric IDs across the cycle without changing identity.
  return Math.imul(code,2654435761)>>>0
}
function shadow(c,x,y,rx,ry) {
  c.save()
  c.translate(x,y)
  c.scale(rx,ry)
  const g=c.createRadialGradient(0,0,0,0,0,1)
  g.addColorStop(0,'#02070bef')
  g.addColorStop(1,'#02070b00')
  c.fillStyle=g
  c.fillRect(-1,-1,2,2)
  c.restore()
}
function burst(c,x,y,unit,p) {
  c.save()
  c.translate(x,y)
  c.scale(unit,unit)
  c.globalAlpha=1-p
  glow(c,0,0,37*(1-p),'#fff49a')
  c.lineWidth=1.5
  c.lineCap='round'
  for(let i=0;i<14;i++){
    const a=i*2.4
    const h=(1-(1-p)**2)*(20+17*(i%4))
    const u=Math.cos(a),v=Math.sin(a)
    c.strokeStyle=['#fff6bf','#ffb143','#fc6738'][i%3]
    c.beginPath()
    c.moveTo(u*h,v*h+27*p*p)
    c.lineTo(u*(h+8*(1-p)),v*(h+8*(1-p))+27*p*p)
    c.stroke()
  }
  c.restore()
}

export function createZombieRenderer(canvas) {
  const c=canvas.getContext('2d'),bank=frameBank()
  const tracks=new Map(),sparks=[]
  let disposed=false,damageAt=-Infinity
  function draw({targets=[],time=performance.now(),reduced=false}) {
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(disposed||!w||!h)return
    const unit=Math.min(w,h)
    const ratio=Math.min(window.devicePixelRatio||1,2.5,Math.sqrt(2304000/(w*h)))
    const W=Math.round(w*ratio),H=Math.round(h*ratio)
    if(canvas.width!==W)canvas.width=W
    if(canvas.height!==H)canvas.height=H
    c.setTransform(W/w,0,0,H/h,0,0)
    c.clearRect(0,0,w,h)
    if(reduced)sparks.length=0
    const ordered=[...targets].sort((a,b)=>(a.approach||0)-(b.approach||0))
    for(const target of ordered){
      const {x,y,id,charging,approach=0,windup}=target
      const S=unit*(.15+.15*clamp(approach))
      if(x<-S||x>w+S||y<-2*S||y>h+.8*S)continue
      if(!tracks.has(id))tracks.set(id,{seed:signature(id),shot:-Infinity})
      const track=tracks.get(id)
      const seed=track.seed
      const ready=!!charging||windup!=null
      const remaining=windup??700
      const p=ready?clamp(1-remaining/690):0
      const thrust=reduced?0:smooth((p-.56)/.44)
      const f=(time*(.00073+(seed%11)*.000009)+(seed%53)/53)%1
      const key=reduced?(ready?stride+4:seed%stride)
        :p>0?stride+Math.round((strike-1)*p):Math.floor(f*stride)
      const {image,feet}=bank.get(key)
      const impact=reduced?0:Math.max(0,1-(time-track.shot)/240)
      const kick=Math.sin(impact*Math.PI)*.96
      const recoil=reduced?0:Math.max(0,1-(time-damageAt)/270)
      const mirror=(seed&1)?1:-1
      const scale=S/span
      Object.assign(track,{x,y,scale,last:time})
      c.save()
      c.translate(x,y)
      c.scale(scale*mirror,scale)
      const ground=Math.max(...feet.map(foot=>foot[1]))
      shadow(c,0,ground-2,53,9)
      for(const [fx,fy] of feet)shadow(c,fx,fy,20,6)
      c.translate(0,-2*kick+3*recoil)
      c.rotate(.084*kick)
      const size=1+thrust*.09-.04*kick
      c.scale(size,size)
      c.drawImage(image,-left,-top,width,height)
      if(ready) {
        c.globalCompositeOperation='lighter'
        c.globalAlpha=reduced ? .6 : .48+.5*p
        glow(c,0,0,26+thrust*10,'#ff420a')
        if(!reduced&&thrust>.05) {
          c.lineCap='round'
          c.lineWidth=2.1
          c.globalAlpha=.45*thrust
          c.strokeStyle='#ff773c'
          for(let j=0;j<3;j++){
            c.beginPath()
            c.moveTo(58+j*4,-54+j*4)
            c.quadraticCurveTo(49+j*4,-17,39+j*4-42*thrust,19*thrust)
            c.stroke()
          }
        }
      }
      c.restore()
    }
    for(const [id,track] of tracks)if(time-track.last>900)tracks.delete(id)
    for(let i=sparks.length-1;i>=0;i--){
      const event=sparks[i],p=clamp((time-event.at)/335)
      if(p===1){sparks.splice(i,1);continue}
      const spot=tracks.get(event.id)||event
      burst(c,spot.x,spot.y,spot.scale,p)
    }
  }
  return {
    draw,
    shoot(confirmed,id) {
      const track=tracks.get(id)
      if(!confirmed||!track||disposed)return
      track.shot=performance.now()
      sparks.push({...track,id,at:track.shot})
    },
    damage() { damageAt=performance.now() },
    dispose() {
      if(disposed)return
      disposed=true
      bank.release()
      tracks.clear()
      sparks.length=0
      c.setTransform(1,0,0,1,0,0)
      c.clearRect(0,0,canvas.width,canvas.height)
    }
  }
}
