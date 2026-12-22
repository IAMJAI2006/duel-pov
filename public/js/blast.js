// Screen-space light and particles anchored to the same world bearings as the
// swarm. Only the server decides what was hit. The wavefront is illustrative.
import { GRENADE_RADIUS as radius } from './rewards.js'

const tau = 2*Math.PI
const clamp = p => Math.max(0,Math.min(1,p))
const wrap = angle => Math.atan2(Math.sin(angle),Math.cos(angle))
const ease = p => 1-(1-clamp(p))**3
const travel = 158
let textures

function tile(n) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = n
  return canvas
}

function flare(colors) {
  const image = tile(128)
  const c = image.getContext('2d')
  const g = c.createRadialGradient(64,64,0,64,64,64)
  for (const [offset,color] of colors) g.addColorStop(offset,color)
  c.fillStyle = g
  c.fillRect(0,0,128,128)
  return image
}

// A few small, reusable volumetric-looking sprites. Turbulence breaks up the
// edge of each cloud, and local density drives the heat and self-shadowing.
function makeTextures() {
  const field = Float32Array.from({length:4096},() => Math.random()-.5)
  function noise(x,y) {
    const a = Math.floor(x), b = Math.floor(y)
    const i = a&63, j = (a+1)&63, k = (b&63)*64, l = ((b+1)&63)*64
    const tx=x-a, ty=y-b
    const u=tx*tx*(3-2*tx), v=ty*ty*(3-2*ty)
    return (field[k+i]*(1-u)+field[k+j]*u)*(1-v)+(field[l+i]*(1-u)+field[l+j]*u)*v
  }
  const smoke = tile(112), flame = tile(112)
  const ash = smoke.getContext('2d'), fire = flame.getContext('2d')
  const dark = ash.createImageData(112,112), hot = fire.createImageData(112,112)
  for(let i=0;i<112*112;i++) {
    const x=(i%112-56)/56, y=(Math.floor(i/112)-56)/56
    let f=0
    for(let k=3;k<=48;k*=2)f+=noise(k*x+6,k*y+19)*Math.pow(3/k,.76)
    const d = 1-Math.hypot(x,y)*1.32+f*.42
    const a = 4*i, shade = 45+49*f-24*y+12*x
    const temp = clamp(d+.25*f-.05)
    dark.data[a]=shade+6
    dark.data[a+1]=shade+3
    dark.data[a+2]=shade+2
    dark.data[a+3]=196*clamp(d*3)*clamp((1-Math.hypot(x,y))*7)
    hot.data[a]=Math.min(255,110+360*temp)
    hot.data[a+1]=24+213*temp**1.6
    hot.data[a+2]=6+156*temp**3
    hot.data[a+3]=250*clamp(d*3.3)*clamp((1-Math.hypot(x,y))*7)
  }
  ash.putImageData(dark,0,0)
  fire.putImageData(hot,0,0)
  return {
    smoke, flame,
    amber:flare([[0,'#fff4c2'],[.1,'#ffca66e8'],[.33,'#ff791779'],[.62,'#fe4b082a'],[1,'#ff350000']]),
    plasma:flare([[0,'#eaffff'],[.16,'#92ffffeb'],[.36,'#51e7ff82'],[.7,'#13bfff21'],[1,'#0190ff00']])
  }
}

function sprite(c,image,x,y,r,alpha,aspect=1) {
  if(alpha<=0 || r<=0)return
  c.globalAlpha=clamp(alpha)
  c.drawImage(image,x-r,y-r*aspect,2*r,2*r*aspect)
}

function particles(n) {
  const turn = Math.random()*tau
  return Array.from({length:n},(_,i) => {
    // The first few particles are heavier fragments. A golden-angle fan
    // distributes those fragments evenly without separating them from sparks.
    const a=turn+i*2.399963+Math.random()*.38
    const speed=.43+Math.random()*.9
    return {x:Math.cos(a)*speed,y:Math.sin(a)*speed,spin:Math.random()*tau,
      size:.55+Math.random()*.77,life:.4+Math.random()*.57}
  })
}

// Project a tumbling piece of plated metal, including its still-hot cut edge.
function shard(c,p,x,y,t,alpha,side) {
  c.save()
  c.translate(x,y)
  c.rotate(p.spin+t*(7+p.spin*2)*side)
  c.scale(p.size*(.23+.77*Math.abs(Math.cos(p.spin+t*11))),p.size)
  c.globalAlpha=alpha
  c.fillStyle='#101a1d'
  c.beginPath()
  c.moveTo(-7,-2); c.lineTo(3,-6); c.lineTo(9,-3)
  c.lineTo(5,6); c.lineTo(-6,5); c.closePath(); c.fill()
  c.fillStyle='#6f7776'
  c.beginPath()
  c.moveTo(-7,-2); c.lineTo(3,-6); c.lineTo(9,-3)
  c.lineTo(1,-2); c.lineTo(-3,2); c.closePath(); c.fill()
  c.strokeStyle=t<.37?'#ffc26d':'#ae6137'
  c.lineWidth=1.2
  c.beginPath(); c.moveTo(5,6); c.lineTo(-6,5); c.stroke()
  c.restore()
}

function debris(c,parts,t,floor,grenade) {
  c.save()
  const speed=grenade?655:415
  const count=grenade?10:8
  for(let i=0;i<parts.length;i++) {
    const p=parts[i], heavy=i<count
    const life=p.life+(heavy ? .36 : 0)
    if(t>=life)continue
    const alpha=clamp((life-t)*4)
    const drag=1-Math.exp(-3.6*t)
    const dx=p.x*speed, dy=(p.y-.47)*speed
    const x=dx*drag/3.6
    const y=dy*drag/3.6+t*t*(heavy?305:179)
    if(heavy) {
      // Larger casings strike the ground once before coming to rest.
      const bounce=y>floor ? floor-Math.min(18,(y-floor)*.3)*clamp(1-(y-floor)/118) : y
      shard(c,p,x,bounce,t,alpha,i%2?1:-1)
    } else {
      if(y>floor)continue
      const tail=Math.max(0,t-.043*p.size)
      const prev=(1-Math.exp(-3.6*tail))/3.6
      c.globalAlpha=alpha
      c.lineWidth=(1.8-t)*p.size
      c.strokeStyle=grenade && i%3===0?'#99faff':i%2?'#fff3bf':'#ff9943'
      c.beginPath()
      c.moveTo(dx*prev,dy*prev+179*tail*tail)
      c.lineTo(x,y)
      c.stroke()
      if(i%3===0)sprite(c,textures.amber,x,y,5,alpha*.7)
    }
  }
  c.restore()
}

function ring(c,r,stroke,weight,alpha,aspect=1) {
  if(r<=0||alpha<=0)return
  c.globalAlpha=alpha
  c.strokeStyle=stroke
  c.lineWidth=weight
  c.beginPath()
  c.ellipse(0,0,r,r*aspect,0,0,tau)
  c.stroke()
}

function fireball(c,event,t,scale,reduced) {
  const {parts,grenade,floor}=event
  const {smoke,flame,amber,plasma}=textures
  const strength=grenade?1.32:1
  // The aura is local to the impact. No full-screen additive flash.
  if(reduced) {
    const alpha=clamp((.58-t)*3)
    sprite(c,smoke,0,-9,60,alpha*.65)
    ring(c,grenade ? radius*scale : 41,grenade?'#94ffff':'#ffc083',2.2,.8*alpha)
    ring(c,25,'#ffc083',1.6,.82*alpha)
    return
  }
  if(grenade) {
    const r=radius*scale*ease(t/.56)
    const fade=clamp(1-t/.7)
    c.save()
    c.globalCompositeOperation='lighter'
    ring(c,r,'#31d9ff',19*fade,.09*fade)
    ring(c,r,'#6ceaff',7*fade,.26*fade)
    ring(c,r,'#dbffff',1+2*fade,.88*fade)
    ring(c,r*.91,'#86eaff',1.8,fade*.34)
    c.restore()
  }
  if(floor<220) {
    c.save()
    c.translate(0,floor)
    sprite(c,amber,0,0,102,clamp(1-t/.56)*.54,.12)
    ring(c,89*ease(t/.53),'#ffb863',2,clamp(1-t/.53)*.68,.12)
    for(let i=0;i<4;i++) {
      const q=parts[i*3]
      sprite(c,smoke,q.x*60*ease(t/.56),-6*t,24+19*t,.54*clamp(1-t/1.05),.48)
    }
    c.restore()
  }
  c.save()
  c.scale(strength,strength)
  const grow=ease(t/.26)
  const heat=clamp(1-t/.53)
  const haze=clamp((1.25-t)*1.24)
  // Smoke advects upwards at different rates behind the faster fire front.
  for(let i=0;i<8;i++){
    const p=parts[(i*5)%parts.length]
    const u=ease(t/.73)
    const x=p.x*(14+u*35)+t*12
    const y=p.y*(12+u*24)-t*(32+24*p.size)
    const r=p.size*(24+u*43)
    sprite(c,smoke,x,y,r,haze*.77*clamp(t*12))
    if(i%3===0)sprite(c,amber,x,y,r*.87,heat*.57)
  }
  if(heat>0) {
    for(let i=0;i<8;i++){
      const q=parts[(i*7)%parts.length]
      const a=q.spin
      const d=(8+grow*31)*q.size
      c.save()
      c.translate(Math.cos(a)*d,Math.sin(a)*d*.83-t*37)
      c.rotate(a+t*q.x*2)
      sprite(c,flame,0,0,q.size*(27+grow*19),clamp((heat-.18+.18*q.life)*2.35))
      c.restore()
    }
    c.globalCompositeOperation='lighter'
    sprite(c,amber,0,-4,119*grow+38,heat*.77)
    sprite(c,flame,0,-6,45+21*grow,heat*.9)
    const flash=clamp(1-t/.21)**2
    const light=grenade?plasma:amber
    sprite(c,light,0,0,71,flash)
    sprite(c,light,0,0,157,flash*.87,.076)
    if(!grenade)ring(c,92*ease(t/.34),'#ffd08c',1.35,clamp(1-t/.31)*.69)
  }
  c.restore()
  debris(c,parts,t,floor,grenade)
}

// A short arcing throw converges on the authoritative yaw/pitch. Both
// endpoints respond to camera movement through the current projection.
function projectile(c,dx,dy,t) {
  const p=clamp(t/travel)
  const x=u=>dx*(1-u), y=u=>dy*(1-u)-95*4*u*(1-u)
  c.save()
  c.globalCompositeOperation='lighter'
  c.lineCap='round'
  for(let i=0;i<7;i++){
    const q=Math.max(0,p-i*.037),a=Math.max(0,q-.037)
    c.strokeStyle='#68ecff'
    c.globalAlpha=(7-i)*.1
    c.lineWidth=6*(1-i/8)
    c.beginPath();c.moveTo(x(a),y(a));c.lineTo(x(q),y(q));c.stroke()
  }
  c.translate(x(p),y(p))
  sprite(c,textures.plasma,0,0,39-12*p,.72)
  c.globalCompositeOperation='source-over'
  c.globalAlpha=1
  c.rotate(8*p)
  c.scale(1.45-.75*p,1.45-.75*p)
  c.fillStyle='#1c3036'
  c.beginPath();c.arc(0,0,10,0,tau);c.fill()
  ring(c,10,'#e0fdfc',1.5,.92)
  ring(c,6,'#74faff',2,1)
  c.fillStyle='#beffff'
  c.fillRect(-13,-1.6,26,3.2)
  c.restore()
}

export function createBlasts(scene) {
  const canvas=document.createElement('canvas')
  canvas.id='blastScene'
  canvas.setAttribute('aria-hidden','true')
  canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none'
  scene.after(canvas)
  const c=canvas.getContext('2d')
  const effects=[]
  let dirty=false

  function add(x,y,size,floor,start,grenade=false) {
    if(effects.length>=18)effects.shift()
    const event={x,y,size,floor,start,grenade,parts:particles(grenade?46:31)}
    effects.push(event)
    return event
  }

  function draw({time,w,h,aimX,aimY,reduced}) {
    if(!effects.length&&!dirty)return
    const dpr=Math.min(window.devicePixelRatio||1,2,Math.sqrt(1600000/(w*h)))
    const W=Math.round(w*dpr),H=Math.round(h*dpr)
    if(canvas.width!==W)canvas.width=W
    if(canvas.height!==H)canvas.height=H
    c.setTransform(W/w,0,0,H/h,0,0)
    c.clearRect(0,0,w,h)
    dirty=false
    const unit=Math.min(w,h)
    for(let i=effects.length-1;i>=0;i--){
      const event=effects[i]
      const age=time-event.start
      if(age>(reduced?580:1330)){effects.splice(i,1);continue}
      const x=w/2+wrap(event.x-aimX)*unit,y=h/2+(event.y-aimY)*unit
      const margin=unit*(event.grenade ? .82 : .64)
      if(x < -margin || x>w+margin || y < -margin || y>h+margin)continue
      textures ||= makeTextures()
      dirty=true
      const size=unit*event.size/390
      c.save()
      c.translate(x,y)
      c.scale(size,size)
      if(age<0) {
        if(event.grenade&&!reduced)projectile(c,(w*.4-x)/size,(h*.95-y)/size,age+travel)
      } else fireball(c,event,age/1000,unit/size,reduced)
      c.restore()
    }
  }

  return {
    draw,
    grenade({x,y,hit,affected},local) {
      const start=performance.now()+(local?travel:0)
      const event=add(x,y,1,Infinity,start,true)
      event.affected=hit===false ? [] : affected
    },
    destroy(track,zombies,now) {
      const height=.15+.15*track.approach
      const size=zombies ? .58+track.approach*.55 : .91
      // Delay only kills within the area of a pulse still in flight.
      const flight=effects.find(e=>e.grenade && e.start>now && (e.affected
        ? e.affected.includes(track.drone.id)
        : Math.hypot(wrap(e.x-track.yaw),e.y-track.pitch)<radius+.05))
      add(track.yaw,track.pitch,size,zombies?1.59*height*390/size:Infinity,flight?.start??now)
    },
    reset() {
      effects.length=0
      c.clearRect(0,0,canvas.width,canvas.height)
      dirty=false
    },
    dispose() { effects.length=0; canvas.remove() }
  }
}
