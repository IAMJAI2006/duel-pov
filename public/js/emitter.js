import { lengths, makePulseModel } from './pulse-geometry.js'
import { basis, createRaster } from './pulse-raster.js'

const clamp = t => Math.min(1,Math.max(0,t))
const mix = (a,b,t) => a + (b-a)*t
function ease(lo,hi,t) {
  const p = clamp((t-lo)/(hi-lo))
  return p*p*(3-2*p)
}
function cell(weapon) {
  return weapon==='carbine' ? [0,-107,-145] : [0,-135,-18]
}

export function drawWeaponPreview(canvas, weapon='pistol') {
  if (!lengths[weapon]) weapon='pistol'
  const w=canvas.clientWidth||240, h=canvas.clientHeight||130
  const scale=Math.min(3,Math.max(1,780/w))
  canvas.width=Math.round(w*scale)
  canvas.height=Math.round(h*scale)
  const model=makePulseModel(weapon,true)
  const raster=createRaster()
  const long=weapon==='carbine'
  const x=canvas.width,y=canvas.height
  const m=basis(1.35,.075,-.025)
  const bounds=long ? [420,224,162,20] : weapon==='heavy' ? [300,211,110,38] : [268,193,94,47]
  const zoom=Math.min(.96*x/bounds[0],.92*y/bounds[1])
  const cam=[x/2,y/2,zoom*2000,2000,bounds[2],bounds[3]]
  raster.begin(x,y)
  for(const key of ['body','top','drum'])raster.draw(model[key],m,0,0,0,cam)
  raster.draw(model.battery,m,...cell(weapon),cam)
  raster.commit()
  canvas.getContext('2d').drawImage(raster.buffer,0,0)
  raster.dispose()
}

function paintWeapon(renderer,model,weapon,cam,angles,slide,reload,ammo) {
  const long=weapon==='carbine'
  const [yaw,pitch,roll]=angles
  const m=basis(yaw,pitch,roll)
  const draw=(part,x=0,y=0,z=0,rotation=m)=>renderer.draw(model[part],rotation,x,y,z,cam)
  draw('body')
  draw('hand')
  draw('top',0,0,(long?3:12)*slide)
  if(weapon==='heavy') {
    // Index in local space about the rotor, independent of the wrist.
    const spin=(ammo+slide)*Math.PI/4
    const a=Math.cos(spin),b=Math.sin(spin)
    const rotation=m.slice()
    for(let i=0;i<9;i+=3){
      rotation[i]=m[i]*a+m[i+1]*b
      rotation[i+1]=m[i+1]*a-m[i]*b
    }
    draw('drum',0,0,0,rotation)
  }

  // The first cell slips out under gravity. The second rises with the
  // supporting palm and seats firmly before the wrist rolls forward.
  const [,baseY,baseZ]=cell(weapon)
  const free=ease(.105,.43,reload)
  const approach=ease(.27,.65,reload)
  const seat=ease(.605,.695,reload)
  const release=ease(.722,.91,reload)
  const lift=1-approach
  if (reload<.43) draw('battery',-free*48,baseY-free*free*315,baseZ-free*37)
  const packX=-143*lift, packY=baseY-96*(1-seat)-162*lift, packZ=baseZ-28*lift
  if(reload>.3) draw('battery',packX,packY,packZ)
  const support=ease(.07,.29,reload)*(1-ease(.78,.945,reload))
  draw('support',mix(long?-4:-13,packX-release*124,support),
    mix(long?-37:-91,packY-9-release*202,support),mix(long?-230:-64,packZ,support))
  renderer.commit()
}

function flash(c,x,y,size,alpha) {
  const g=c.createRadialGradient(x,y,0,x,y,size)
  g.addColorStop(0,'#f5ffff')
  g.addColorStop(.15,'#a7f7fdcf')
  g.addColorStop(1,'#0bd5fa00')
  c.globalAlpha=alpha
  c.fillStyle=g
  c.fillRect(x-size,y-size,2*size,2*size)
}

export function createEmitter(canvas, weapon='pistol') {
  if(!lengths[weapon])weapon='pistol'
  const c=canvas.getContext('2d'), raster=createRaster(), model=makePulseModel(weapon)
  const long=weapon==='carbine', heavy=weapon==='heavy'
  const length=lengths[weapon]
  let last, fired=-Infinity, focus=0, down=0, muzzle=null, disposed=false, previousKey
  function draw({time=performance.now(),aiming=false,reduced=false,covered=false,
    reload=null,ammo=12}={}) {
    if(disposed)return
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    const unit=Math.min(w,h)
    const dpr=Math.min(window.devicePixelRatio||1,2.5,Math.sqrt(2304000/(w*h)))
    const width=Math.round(w*dpr),height=Math.round(h*dpr)
    if(canvas.width!==width)canvas.width=width
    if(canvas.height!==height)canvas.height=height
    c.setTransform(width/w,0,0,height/h,0,0)
    c.clearRect(0,0,w,h)
    const step=reduced||last===undefined?1:1-Math.exp(-Math.max(0,time-last)/51)
    last=time
    const r=reduced?0:clamp(reload||0)
    const tilt=ease(0,.22,r)*(1-ease(.76,1,r))
    focus=mix(focus,+(aiming&&!covered&&!reload),step)
    down=mix(down,+covered,step)
    const age=Math.max(0,time-fired)
    const cycle=long?146:heavy?295:218
    const kick=reduced||covered||r?0:ease(0,38,age)*(1-ease(38,cycle,age))*(1-.84*focus)*(long?.48:heavy?1.21:1)
    const slide=ease(0,25,age)*(1-ease(25,127,age))*+(kick>0)
    const snap=Math.sin(Math.PI*clamp((r-.643)/.093))
    const wide=clamp((w/h-.92)/.89)
    const stance=weapon==='pistol'?wide*(1-focus)*(1-tilt):0
    const distance=long?493:heavy?462:398
    const zoom=(long?431:heavy?423:429+40*stance)*unit/390
    const cx=w*.5,cy=mix(h-.514*unit,h*.5,wide)
    const yaw=mix(.025,long?.17:.224,wide)*(1-focus)+tilt*.54+.084*stance
    const pitch=.073+kick*.19+tilt*.038-.12*down
    const roll=.021-kick*.052-tilt*.5
    const worldX=mix(42,long?182:145,wide)*(1-focus)+kick*12+tilt*5
    const worldY=-(long?152:98)-down*115+kick*50+tilt*(long?145:100)-snap*9+focus*(long?19:1)+25*stance
    const m=basis(yaw,pitch,roll)
    const ratio=zoom/(distance+length*m[8])
    muzzle={x:cx+(worldX-m[2]*length)*ratio, y:cy-(worldY-m[5]*length)*ratio}

    // Screen-space pose stays fixed while the world turns. Only weapon
    // actions and cover move the hands. Cache poses on high-DPR phones.
    const resolution=Math.min(920/unit,Math.max(2,dpr))
    const left=Math.max(0,cx-unit*.61),top=Math.max(0,cy-unit*.43)
    const patchWidth=Math.ceil((Math.min(w,cx+unit*.92)-left)*resolution)
    const patchHeight=Math.ceil((h-top)*resolution)
    const key=[width,height,Math.round(focus*50),Math.round(down*35),Math.round(kick*50),
      Math.round(slide*15),Math.round(r*90),heavy?ammo:0].join(',')
    if(key!==previousKey) {
      raster.begin(patchWidth,patchHeight)
      const cam=[(cx-left)*resolution,(cy-top)*resolution,zoom*resolution,distance,worldX,worldY]
      paintWeapon(raster,model,weapon,cam,[yaw,pitch,roll],slide,r,ammo)
      previousKey=key
    }
    c.save()
    c.globalAlpha=1-down*.23
    c.drawImage(raster.buffer,left,top,patchWidth/resolution,patchHeight/resolution)
    if(!reduced&&age<102&&!covered)flash(c,muzzle.x,muzzle.y,unit*.065,(1-age/102)**2)
    c.restore()
  }
  return {
    draw,
    get muzzle() { return muzzle },
    shoot(){fired=performance.now()},
    dispose(){
      if(disposed)return
      disposed=true
      c.setTransform(1,0,0,1,0,0)
      c.clearRect(0,0,canvas.width,canvas.height)
      raster.dispose()
      muzzle=null
    }
  }
}
