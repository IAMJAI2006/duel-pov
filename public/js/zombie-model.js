// Broken service automaton. Each rigid part uses a different local joint
// origin. The triangles share the view models' brushed metal rasterizer.
const black=0x10161a, dark=0x283237, iron=0x515e64, steel=0x869396
const bone=0xb4b1a0, copper=0xa86039, rust=0x754638, lead=0x394449
const fire=0xff4110, core=0xffcc66, ember=0xd62909
const sides=[-1,1]
const normalize=v=>{const n=Math.hypot(...v)||1;return v.map(a=>a/n)}
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x]
const lit=col=>col===fire||col===core||col===ember

function part() {
  const vertices=[], indices=[]
  function vertex(p,n,u,v,light,col) {
    vertices.push([...p,...n,u,v,light,col,lit(col)?2:0])
  }
  function bridge(start,count) {
    for(let i=0;i<count;i++){
      const a=start+i,b=start+(i+1)%count
      indices.push(a,b,b+count,a,b+count,a+count)
    }
  }
  function cap(start,count) {
    for(let j=1;j<count-1;j++)indices.push(start,start+j,start+j+1)
  }
  // Rings around the long axis with rolled lips and directional highlights.
  function rod(a,b,r,col,end=r,segments=9) {
    const d=b.map((v,i)=>v-a[i]), length=Math.hypot(...d)
    const z=normalize(d),x=normalize(cross(z,Math.abs(z[0])>.8?[0,1,0]:[1,0,0])),y=cross(z,x)
    const inset=Math.min(.2,.18*r/length)
    for (const [t,width,slope] of [[0,r*.83,-1],[inset,r,0],[1-inset,end,0],[1,end*.83,1]]){
      const start=vertices.length
      for(let i=0;i<segments;i++){
        const theta=i*Math.PI*2/segments
        const n=x.map((u,k)=>u*Math.cos(theta)+y[k]*Math.sin(theta))
        vertex(n.map((u,k)=>a[k]+t*d[k]+u*width),
          normalize(n.map((u,k)=>u+slope*z[k])),theta*r,t*length,slope ? .8 : 1,col)
      }
      if(t===0||t===1)cap(start,segments)
      if(t)bridge(start-segments,segments)
    }
  }
  // XY silhouettes swept in depth. Small facets at the lip catch the key light.
  function panel(shape,z,depth,col,bevel=.9) {
    const count=shape.length,cx=shape.reduce((a,b)=>a+b[0],0)/count,cy=shape.reduce((a,b)=>a+b[1],0)/count
    for (const level of [0,1,2]){
      const start=vertices.length
      for(const [x,y] of shape){
        const dx=x-cx,dy=y-cy
        const n=normalize([dx,dy,0]),rim=level===2?Math.min(bevel,Math.hypot(dx,dy)*.4):0
        const normal=normalize([n[0],n[1],level===2?2.1:level===1?.12:-.45])
        vertex([x-rim*n[0],y-rim*n[1],z-(level===0?depth:level===1?Math.min(bevel,depth*.5):0)],
          normal,x,y,level===0?.46:level===1?.87:1,col)
      }
      if(level!==1)cap(start,count)
      if(level)bridge(start-count,count)
    }
  }
  function plate(x,y,z,w,h,d,col,b=.85) {
    const a=w/2,e=h/2,f=Math.min(a*.45,e*.45,b)
    panel([[x-a+f,y+e],[x+a-f,y+e],[x+a,y+e-f],[x+a,y-e+f],
      [x+a-f,y-e],[x-a+f,y-e],[x-a,y-e+f],[x-a,y+e-f]],z,d,col,b)
  }
  function circle(x,y,z,r,d,col) { rod([x,y,z-d],[x,y,z],r,col,r,14) }
  return {vertices,indices,panel,rod,plate,circle}
}

function skull() {
  const m=part(), {plate,panel,circle,rod}=m
  plate(0,0,6,26,27,20,black,4)
  panel([[-14,3],[-11,13],[-6,16],[8,15],[12,12],[14,4],[8,-9],[-9,-11]],8,13,iron,2.4)
  // Split crown, asymmetrical fractured faceplate and exposed lens trench.
  panel([[-13,5],[-9,13],[-3,15],[2,14],[-1,5],[-5,2]],10.4,7,bone,1.4)
  panel([[0,5],[3,14],[8,13],[12,10],[14,4],[5,2]],10.1,5,steel,1)
  panel([[-13,5],[0,2],[13,5],[11,-3],[0,-6],[-11,-3]],11,5,black)
  for (const s of sides){
    const side=(p,z,d,col,b)=>panel(p.map(([x,y])=>[x*s,y]),z,d,col,b)
    side([[1,-1],[12,3],[10,-1.5],[3,-3]],12.1,1.4,fire,.1)
    side([[2,-.4],[10,1.8],[7,-.7],[4,-1.4]],12.4,.6,core,.1)
    side([[13,-1],[8,-4],[4,-7],[6,-13],[12,-8]],10,6,s<0?bone:steel)
    rod([s*13,3,-2],[s*14,-5,-1],2.5,dark)
    rod([s*10,-7,8],[s*6,-14,7],1.8,s===1?rust:steel)
  }
  panel([[-6,-8],[0,-4],[6,-8],[4,-15],[-4,-16]],11,4,dark)
  for(let i=-2;i<=2;i++)plate(i*2,-10,11.7,1,6-Math.abs(i),1,i===-1?ember:black,.22)
  circle(-7,10,10.6,1.3,1,black)
  rod([2,11,10.6],[6,14,10.7],.76,ember)
  rod([2,11,10.6],[5,7,10.6],.55,ember)
  rod([5,7,10.6],[0,5,10.5],.57,fire,.33)
  rod([-10,5,10.4],[-4,9,10.5],.55,rust,.28)
  panel([[-4,-12],[5,-12],[6,-16],[3,-20],[-5,-18]],7,4,black,.5)
  for(const x of [-3,0,3])rod([x,-17,9],[x,-15,11],.62,steel,.3)
  return m
}

function trunk() {
  const m=part(), {rod,plate,panel,circle}=m
  plate(0,2,8,56,30,27,dark,5)
  plate(0,6,3,68,22,18,black,3)
  rod([0,5,-8],[0,30,10],10,black,7)
  rod([0,3,-4],[0,-49,-9],16,black,10)
  for(let i=0;i<4;i++){
    const y=-17-i*7
    plate(0,y,6-i,28-i*2,6,19,i%2?iron:lead,1.6)
    plate(0,y,7-i,8,5,2,black)
    plate(0,y,7.4-i,2.2,3.2,1,ember,.3)
  }
  for(const s of sides){
    const side=(p,z,d,col,b)=>panel(p.map(([x,y])=>[x*s,y]),z,d,col,b)
    rod([s*12,6,2],[s*31,8,0],8,steel,7)
    rod([s*10,11,0],[s*28,13,-6],8,dark,6)
    rod([s*18,-17,0],[s*12,-41,-3],4,iron,2)
    rod([s*22,-14,-4],[s*15,-44,-4],1.7,s>0?rust:steel)
    for(let i=0;i<3;i++){
      const y=-8-i*6,x=24-2*i
      rod([s*8,y-4,8],[s*x,y,3],3.7,black)
      rod([s*10,y-5,10],[s*x,y,5],2,s>0?iron:steel)
    }
    side([[2,12],[13,18],[29,13],[25,0],[10,-10],[4,-4]],13,11,s>0?iron:steel,2)
    side([[7,12],[14,15],[26,11],[23,7],[13,5]],14.3,2,s===1?lead:bone)
    side([[11,-1],[22,6],[21,2],[13,-3]],14.2,2,s>0?black:rust)
    side([[8,-7],[22,-2],[17,-12],[11,-15]],10,6,dark)
    for(let i=0;i<3;i++)rod([s*(7+i*2),13,0],[s*(9+i*3),20,12],1.2,i===1?copper:dark)
  }
  // Fractures in the left breastplate reveal a hot seam.
  rod([-8,5,15],[-16,7,15],.8,ember,.47)
  rod([-16,7,15],[-13,9,15],.52,fire)
  rod([-13,9,15],[-21,12,15],.6,ember,.28)
  for(let i=0;i<3;i++){
    rod([16+i*2,10,14.4],[14+i*2,7,14.5],.48,rust,.14)
  }
  // A damaged heat exchanger, with a recessed hot aperture at the aim point.
  circle(0,0,15,11.2,12,black)
  circle(0,0,16,9.6,2.8,copper)
  circle(0,0,17,8.3,2.4,black)
  circle(0,0,18,6.8,2,fire)
  circle(0,0,19,4.7,2,ember)
  circle(0,0,19.6,3,1,core)
  for(const s of sides)rod([s*6,5,19],[s*8,8,19],1.2,steel)
  rod([-23,-9,7],[-25,-25,6],1,rust)
  rod([-25,-25,6],[-22,-33,3],.9,copper)
  return m
}

function upperArm(s) {
  const m=part(), {rod,plate,panel,circle}=m
  rod([0,1,0],[s*2,-35,0],7.7,black,5.7)
  rod([s*5,-10,0],[s*6,-31,2],3.5,steel,2)
  rod([-s*4,-11,2],[-s*3,-30,4],2.4,copper,1.5)
  plate(0,-18,7,13,17,14,lead,2)
  circle(0,0,9,10,16,black)
  if(s<0) {
    panel([[-16,4],[-8,13],[7,10],[10,0],[7,-6],[-6,-10],[-14,-8]],12,24,steel,2.3)
    panel([[-16,4],[-8,12],[6,10],[9,5],[-7,3],[-15,-1]],13,8,bone,1)
    plate(-4,-3,13,14,2,3,copper)
  } else {
    circle(0,0,11,8,12,iron)
    circle(0,0,13,5,3,black)
    circle(0,0,13.5,3,1.4,ember)
    panel([[-9,6],[-7,12],[9,9],[14,4],[13,-5],[8,-1],[5,5]],9,20,lead)
    panel([[-8,7],[-6,24],[0,16],[2,20],[5,8]],3,8,iron,.7)
    panel([[0,8],[9,17],[9,12],[17,15],[12,6]],4,7,dark,.6)
    rod([6,9,6],[12,14,5],.95,ember,.35)
    for(let i=0;i<3;i++)rod([8+i,6,2],[9+i*3,11-i*4,1],1,i===1?copper:iron,.4)
  }
  rod([0,-27,0],[0,-35,0],7.4,dark)
  return m
}

function forearm(s) {
  const m=part(), {rod,plate,circle}=m
  circle(0,0,7,6.5,13,iron)
  rod([0,-1,0],[0,-33,0],6.2,black,4.3)
  for(const a of sides)rod([a*5,-3,1],[a*4,-29,3],1.5,a>0?steel:rust)
  if(s>0)plate(1,-12,7,14,19,15,steel,2)
  else rod([0,-8,2],[0,-13,2],8,lead)
  rod([0,-23,0],[0,-29,0],6,dark)
  rod([0,-26,0],[0,-27.4,0],6.3,s<0?fire:copper)
  return m
}

function fingers(s) {
  const m=part(),{plate,rod}=m
  plate(0,-3,4,14,14,10,iron,2)
  plate(0,-3,5,10,7,2,black)
  for(let i=0;i<4;i++){
    const x=(i-1.5)*3.6,y=i===1||i===2?-19:-16
    rod([x,-7,0],[x*1.43,y,2],1.8,iron,1.6,6)
    rod([x*1.43,y,2],[x*1.4,y-4,8+i*.7],1.7,i===1?copper:steel,.56,6)
  }
  rod([-s*5,-1,0],[-s*11,-5,2],2.7,dark,2)
  rod([-s*11,-5,2],[-s*10,-11,7],2.2,steel,.8)
  return m
}

function legs(s) {
  const thigh=part(),shin=part(),foot=part()
  thigh.rod([0,0,0],[0,-49,1],10.7,dark,6.7)
  thigh.rod([s*7,-3,-1],[s*7,-42,-2],4,iron,2.4)
  thigh.plate(0,-20,9,18,30,18,s===1?iron:lead,3)
  thigh.plate(0,-17,10,11,17,3,dark)
  if(s<0) {
    thigh.panel([[-9,-6],[-3,-9],[4,-28],[-4,-24],[-8,-31]],11,4,steel,.7)
    thigh.rod([-4,-22,11],[4,-27,11],.95,rust)
    thigh.rod([1,-12,11],[2,-20,11],.85,ember)
  } else {
    thigh.plate(0,-10,11,15,4,3,black)
    thigh.plate(0,-21,11,15,4,3,black)
    thigh.plate(6,-15,12,4,12,3,copper)
  }
  shin.rod([0,0,0],[0,-49,0],7,black,5)
  shin.rod([s*6,-5,-2],[s*6,-47,-1],2.9,steel,1.6)
  shin.circle(0,0,10,8.7,17,black)
  shin.plate(0,1,11,14,13,7,steel,2)
  shin.plate(0,-20,7,13,28,13,s>0?lead:iron,2)
  shin.plate(0,-17,8,7,16,2,s>0?iron:lead)
  for(let i=0;i<3;i++)shin.plate(0,-22+i*5,9,8,2,2,black,.45)
  shin.rod([-6,-31,6],[-5,-38,5],1.8,steel,.65)
  shin.plate(0,-33,6,11,5,12,copper)
  foot.plate(0,-5,12,16,14,23,dark,3)
  foot.plate(0,-7,19,18,9,22,iron,2)
  foot.plate(0,-6,20,12,3,4,dark)
  foot.plate(0,-12,19,19,4,30,black,1)
  return {thigh,shin,foot}
}

export function infected() {
  const pelvis=part()
  pelvis.plate(0,0,5,38,17,22,black,4)
  pelvis.plate(0,-4,7,22,13,18,lead,2)
  for(const s of sides)pelvis.plate(s*15,0,8,11,10,14,iron)
  return {
    skull:skull(), trunk:trunk(), pelvis,
    limbs:sides.map(s=>({s,arm:upperArm(s),forearm:forearm(s),fingers:fingers(s),...legs(s)}))
  }
}
