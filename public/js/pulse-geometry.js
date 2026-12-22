// Original view models in a right-handed local frame. Z points toward the
// player. Independent parts let the hands, cell and pulse jacket move freely.
export const lengths = { pistol: 216, carbine: 365, heavy: 253 }
const steel = 0x585b5c, black = 0x22252a, nickel = 0x928979
const rubber = 0x171b20, sand = 0xc5b9a4, blue = 0x70e8eb, brass = 0x94704a
const PI = Math.PI
const normalize = a => {
  const m = Math.hypot(...a) || 1
  return a.map(x => x/m)
}
const cross = ([x,y,z],[a,b,c]) => [y*c-z*b,z*a-x*c,x*b-y*a]

function mesh() {
  const vertices = [], indices = []
  // Swept rings. The last profile coordinates are edge exposure and radius.
  function sweep(rings, col, kind=0, segments=12, square=false) {
    const start = vertices.length
    let u = 0, tangent
    const point = (n,v) => rings[n][v]
    for (let i=0; i<rings.length; i++) {
      const next=Math.min(rings.length-1,i+1), prev=Math.max(0,i-1)
      const [x,y,z,w,h=w,ao=1] = rings[i]
      const axis=normalize([0,1,2].map(j=>point(next,j)-point(prev,j)))
      if (!tangent) tangent=Math.abs(axis[0]) < .88 ? [1,0,0] : [0,1,0]
      const b = normalize(cross(axis,tangent))
      tangent = cross(b,axis)
      if(i)u+=Math.hypot(x-point(prev,0),y-point(prev,1),z-point(prev,2))
      for(let j=0;j<=segments;j++){
        const angle = j*2*PI/segments
        let dx = Math.cos(angle), dy = Math.sin(angle)
        let nx = dx, ny = dy
        if(square){
          // Chamfered flat panels with rolled edges.
          const a = (j%8)*PI/4
          const bevel = .13
          const xx = [1,1-bevel,-1+bevel,-1,-1,-1+bevel,1-bevel,1]
          const yy = [1-bevel,1,1,1-bevel,-1+bevel,-1,-1,-1+bevel]
          dx=xx[j%8];dy=yy[j%8]
          nx=Math.cos(a+.12);ny=Math.sin(a+.12)
          if(j%2) {nx=Math.cos(a+PI/4-.12);ny=Math.sin(a+PI/4-.12)}
        }
        const n = [0,1,2].map(k=>tangent[k]*nx+b[k]*ny)
        const p = [0,1,2].map(k=>tangent[k]*dx*w+b[k]*dy*h)
        const slope = i===0 ? -1.3 : i===rings.length-1 ? 1.3 : 0
        const norm=normalize(n.map((v,k)=>v+axis[k]*slope))
        vertices.push([x+p[0],y+p[1],z+p[2], ...norm, u,angle*(w+h)*.5,ao,col,kind])
        if(i&&j){
          const l=vertices.length-1,k=l-segments-1
          indices.push(k-1,k,l,l,k-1,l-1)
        }
      }
      if(!i||i===rings.length-1){
        const end = vertices.length-1
        for(let j=1;j<segments-1;j++)indices.push(end-segments,end-j,end-j-1)
      }
    }
  }
  function solid(x,y,z,w,h,d,col,kind=0,round=false) {
    const b=Math.min(w,h,d)*.15
    sweep([[x,y,z-d/2,w*.45,h*.45,.82],[x,y,z-d/2+b,w*.5,h*.5],
      [x,y,z+d/2-b,w*.5,h*.5],[x,y,z+d/2,w*.45,h*.45,.83]],col,kind, round?16:8,!round)
  }
  return {vertices,indices,sweep,solid}
}

function sleeve(m, rings, col, kind=1) {
  const arr=[]
  for(let i=0;i<rings.length;i++){
    const [x,y,z,w,h=w,ambient=1] = rings[i]
    arr.push([x,y,z,w,h,ambient])
  }
  m.sweep(arr,col,kind,16)
}

function holdingHand(hand) {
  const cloth=0xbcaa90, leather=0x857762
  // Wrist, cuff, back panel, curved webbing and individual curled fingers.
  sleeve(hand,[[8,-63,-35,22,33,.47],[13,-78,-8,38,43,.56],
    [18,-86,14,37,43,.73],[25,-99,39,35,38,.95],[38,-120,74,34,34],[62,-150,127,36,35],[100,-204,211,46,42]],cloth)
  sleeve(hand,[[30,-107,50,34],[32,-110,56,39],[39,-120,73,40],[44,-126,81,38]],leather)
  sleeve(hand,[[31,-109,54,39],[32,-110,57,40],[33,-112,59,39]],0xc6b89b)
  sleeve(hand,[[41,-125,78,39],[43,-127,81,40],[45,-129,85,39]],rubber,0)
  sleeve(hand,[[47,-130,86,41],[54,-143,105,42],[59,-148,113,40],[64,-150,120,43],[100,-210,221,55]],0x474844)
  for(let i=0;i<4;i++){
    const y=-52-20*i,z=-51+i*4,r=11-i*.48
    sleeve(hand,[[22,y,z+22,r],[17,y+1,z-6,r+2],[7,y,z-15,r+1],
      [-8,y,z-15,r+.5],[-20,y,z-9,r],[-25,y-1,z+4,r*.94],[-24,y,z+14,r*.72],[-21,y,z+18,3]],i?cloth:0xd0c3ab)
    sleeve(hand,[[-18,y,z-10,r+.2],[-20,y,z-8,r+.9],[-21,y,z-6,r+.1]],leather)
  }
  // Thumb crosses the grip diagonally toward the nose. The contrast patch
  // follows the thumb joint to keep its seam visible as the hand rotates.
  sleeve(hand,[[26,-107,51,22,21,.87],[15,-99,40,25,23,.9],[-2,-84,23,25,23],[-17,-72,4,21,19],
    [-26,-61,-18,17,16],[-29,-55,-38,15,15],[-30,-49,-56,14,13],[-30,-47,-62,9],[-30,-46,-66,4]],cloth)
  sleeve(hand,[[-28,-57,-32,16,15],[-29,-55,-38,16,15.6],
    [-30,-49,-56,15,14],[-30,-47,-63,10],[-30,-46,-67,3]],0xe2d6c3)
  for(let i=0;i<3;i++)sleeve(hand,[[-26,-61+i*2,-17-i*6,17.1,16.2],
    [-27,-60+i*2,-19-i*6,17.4,16.5],[-27,-60+i*2,-20-i*6,17,16]],i===2?leather:0xb2a288)
  sleeve(hand,[[-35,-69,8,1.4],[-26,-77,22,1.5],[-11,-89,39,1.65],[-3,-102,55,1.35],[3,-116,69,1.3]],0xa9957b)
  for (let j=0;j<5;j++) {
    const x=j*4,y=-80-j*4,z=29+j*5
    sleeve(hand,[[x-21,y,z,1],[x-19,y-2,z+2,1]],0xe3d6bb)
  }
}

function supportHand(hand) {
  sleeve(hand,[[-126,-125,76,36],[-86,-84,42,34],[-55,-52,23,29],[-30,-21,5,32],[-17,2,-5,27]],0xafa18a)
  sleeve(hand,[[-75,-75,33,37],[-67,-65,31,38],[-59,-55,26,34]],0x706452)
  sleeve(hand,[[-229,-197,159,51],[-147,-119,90,46],[-91,-87,48,42],[-77,-73,34,39]],0x494944)
  for(let i=0;i<4;i++){
    const z=-26+i*16
    sleeve(hand,[[-37,-21,z,10],[-14,-8,z,11],[9,0,z,10],[21,12,z,9],[21,27,z,8],[20,32,z,3]],0xc4b498)
  }
  sleeve(hand,[[-56,-45,25,17],[-39,-20,22,17],[-29,3,17,15],[-26,24,13,13],[-22,33,10,4]],0xd4c7ad)
}

export function makePulseModel(weapon,preview=false) {
  const body=mesh(), top=mesh(), drum=mesh(), battery=mesh(), hand=mesh(), support=mesh()
  const {solid:box,sweep} = body
  const shell=top.solid
  const heavy=weapon==='heavy', long=weapon==='carbine'
  const length=lengths[weapon]
  const tint=heavy?0xf6b65d:blue
  const cyl=(x,y,z,d,l,c,k=0)=>box(x,y,z,d,d,l,c,k,true)
  const forBoth=fn=>{fn(-1);fn(1)}
  // Scalloped polymer grip incorporating the power pack socket.
  sweep([[0,-23,-36,17,30,.6],[0,-38,-38,17,29,.67],
    [0,-62,-33,16,25],[0,-117,-20,17,26],[0,-130,-18,19,27]],black,0,8,true)
  for(let i=0;i<8;i++)box(0,-53-9*i,-36+2*i,34,4,49,rubber)
  box(0,-25,-63,33,17,123,steel)
  box(0,-31,-34,31,11,85,black)
  box(0,-26,-4,29,7,33,nickel)
  for(let i=0;i<4;i++)box(0,-27+i*2,12,24,1,4,black)
  // A beveled collar retains the low profile aperture cap.
  box(0,-9,-44,36,22,89,black)
  box(0,-7,-2,29,24,10,steel)
  cyl(0,-6,4,15,4,rubber)
  cyl(0,-6,6,10,3,nickel)
  cyl(0,-6,8,5,2,tint,2)
  if(long){
    // Open reflex arch, slotted shroud and independent optical rings.
    shell(0,0,-94,45,54,194,0x33383c)
    shell(0,17,-102,38,19,203,0x797972)
    for(let i=0;i<13;i++)shell(0,28,-12-i*14,36,6,7,steel)
    forBoth(s=>{
      shell(s*21,52,-79,9,43,24,black)
      shell(s*19,73,-79,11,10,23,steel)
      shell(s*22,14,-95,6,15,151,nickel)
      for(let i=0;i<7;i++)shell(s*25,15,-38-i*17,3,11,9,rubber)
      shell(s*14,33,-67,3,2,5,tint,2)
    })
    shell(0,79,-79,41,8,22,black)
    shell(0,36,-79,48,14,28,steel)
    shell(0,44,-66,8,4,4,tint,2)
    box(0,1,-242,46,44,122,steel)
    for(let i=0;i<7;i++){
      box(0,22,-193-i*16,34,6,8,black)
      box(0,5,-193-i*16,48,12,10,rubber)
    }
    cyl(0,5,-313,21,77,black)
    cyl(0,5,-339,30,44,steel)
    for(let i=0;i<4;i++)cyl(0,5,-323-i*9,31,4,black)
    box(0,-39,-145,42,37,66,black)
    box(0,-54,-145,43,7,67,steel)
  } else if(heavy){
    shell(0,26,-122,40,20,233,nickel)
    shell(0,35,-142,31,8,181,black)
    shell(0,2,-31,45,49,60,steel)
    shell(0,0,-182,45,47,115,0x46484a)
    shell(0,-23,-170,37,13,131,brass)
    for(let i=0;i<4;i++)shell(0,11,-157-i*19,47,14,12,black)
    drum.solid(0,-1,-92,71,71,66,black,0,true)
    for(let i=0;i<8;i++){
      const a=i*PI/4
      drum.solid(Math.cos(a)*29,Math.sin(a)*29-1,-92,14,14,58,nickel,0,true)
    }
    for(const z of [-62,-121])cyl(0,-1,z,75,7,brass)
    cyl(0,-1,-66,74,2,tint,2)
    cyl(0,3,-242,38,20,steel)
  } else {
    shell(0,0,-104,37,36,206,0x514f4b)
    shell(0,12,-104,37.5,18,206,0x998d7b)
    shell(0,19,-103,31,7,201,sand)
    shell(0,21,-101,21,5,55,black)
    shell(0,24,-104,12,1,35,steel)
    shell(0,25,-118,10,1,4,tint,2)
    shell(0,0,-4,38,37,9,nickel)
    shell(0,1,2,22,27,6,black)
    shell(0,-9,-145,32,25,110,black)
    box(0,-21,-153,29,10,89,steel)
    forBoth(s=>{
      shell(s*18.5,-1,-113,1.5,19,116,0x343435)
      shell(s*18.7,-10,-113,1.6,1,113,nickel)
      for(let i=0;i<8;i++)shell(s*19,0,-15-i*5,2,32,2.6,black)
      for(let i=0;i<4;i++)shell(s*19,0,-179-i*5,1.5,26,2.4,black)
      box(s*17,-21,-51,4,5,40,nickel)
      box(s*17,-20,-75,5,8,13,steel)
    })
  }
  const opticHeight=heavy?39:long?25:23
  const opticZ=long?-288:-length+28
  shell(0,opticHeight+4,opticZ,6,11,14,black)
  shell(0,opticHeight+6,opticZ+8,3,4,2,tint,2)
  if(!long){
    shell(0,opticHeight,-19,32,7,24,black)
    forBoth(s=>{
      shell(s*10,opticHeight+5,-16,10,11,16,black)
      shell(s*9,opticHeight+6,-7,3.5,3.5,2,sand,2)
    })
  }
  cyl(0,3,-length+6,long?31:32,10,black)
  cyl(0,3,-length+3,32,2,tint,2)
  cyl(0,3,-length,29,4,rubber)
  const pack=battery.solid
  pack(0,37,0,27,87,43,steel)
  pack(0,0,0,40,13,58,black)
  pack(0,8,0,34,3,49,nickel)
  forBoth(s=>{
    pack(s*14,42,0,2,54,29,rubber)
    for(let i=0;i<5;i++)pack(s*16,22+i*10,0,2,4,18,tint,2)
  })
  if(!preview){holdingHand(hand);supportHand(support)}
  return {body,top,drum,battery,hand,support}
}
