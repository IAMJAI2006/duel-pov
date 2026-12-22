// Small CPU triangle renderer. Only the occupied patch is rasterized, idle
// poses are cached, and no extra WebGL context competes with camera tracking.
const clamp = (n, low, high) => Math.max(low, Math.min(high,n))
let grain
function textures() {
  if (grain) return grain
  let seed=93
  const noise=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)-.5
  grain=new Int8Array(131072)
  for(let y=0;y<256;y++) {
    const band=noise()*12
    for(let x=0;x<256;x++) {
      const i=(y<<8)+x
      grain[i]=band+noise()*12+(noise()>.485 ? 42 : 0)
      const woven=Math.sin(x*1.6+y*.7)*10 + Math.sin(y*2.4-x*.6)*8
      grain[65536+i]=woven+noise()*51+9*Math.sin(x*.27+y*.15)+8*Math.sin(y*.085+Math.sin(x*.08))
    }
  }
  for(let i=0;i<120;i++) {
    const a=Math.floor((noise()+.5)*65536)
    for(let j=0;j<9;j++)grain[(a+j)&65535]+=26-j*2
  }
  return grain
}

export function basis(yaw,pitch,roll) {
  const a=Math.cos(yaw),b=Math.sin(yaw),c=Math.cos(pitch),d=Math.sin(pitch),e=Math.cos(roll),f=Math.sin(roll)
  return [a*e,b*d*e-c*f,b*c*e+d*f, a*f,b*d*f+c*e,b*c*f-d*e, -b,a*d,a*c]
}

export function createRaster() {
  const buffer=document.createElement('canvas')
  const ctx=buffer.getContext('2d')
  const texture=textures()
  let pixels,depth,colors,width,height,frame
  let projected=new Float32Array(0)

  function begin(w,h) {
    if(w!==width||h!==height) {
      buffer.width=width=w
      buffer.height=height=h
      frame=ctx.createImageData(w,h)
      pixels=new Uint32Array(frame.data.buffer)
      colors=frame.data
      depth=new Float32Array(w*h)
    } else pixels.fill(0)
    depth.fill(-Infinity)
  }

  // Orthogonal surface coordinates are interpolated across each triangle.
  function face(i,j,k,r,g,b,material) {
    const v=projected
    const x=v[i],y=v[i+1]
    const dx=v[j]-x,dy=v[j+1]-y,ex=v[k]-x,ey=v[k+1]-y
    const det=dx*ey-dy*ex
    if(Math.abs(det)<.02)return
    const xmin=Math.max(0, Math.ceil(x+Math.min(0,dx,ex)))
    const xmax=Math.min(width-1, Math.floor(x+Math.max(0,dx,ex)))
    const ymin=Math.max(0, Math.ceil(y+Math.min(0,dy,ey)))
    const ymax=Math.min(height-1, Math.floor(y+Math.max(0,dy,ey)))
    if(xmin>xmax||ymin>ymax)return
    const ax=ey/det,ay=-ex/det,bx=-dy/det,by=dx/det
    const z=v[i+2],za=v[j+2]-z,zb=v[k+2]-z
    const u=v[i+3],ua=v[j+3]-u,ub=v[k+3]-u
    const t=v[i+4],ta=v[j+4]-t,tb=v[k+4]-t
    const l=v[i+5],la=v[j+5]-l,lb=v[k+5]-l
    const s=v[i+6],sa=v[j+6]-s,sb=v[k+6]-s
    for(let row=ymin;row<=ymax;row++) {
      let a=(xmin-x)*ax+(row-y)*ay, q=(xmin-x)*bx+(row-y)*by
      let idx=row*width+xmin
      for(let col=xmin;col<=xmax;col++,idx++,a+=ax,q+=bx){
        if(a<-.00001||q<-.00001||a+q>1.00001)continue
        const d=z+za*a+zb*q
        if(d<=depth[idx])continue
        depth[idx]=d
        const lum=l+la*a+lb*q
        const tex=(((u+ua*a+ub*q)&255)+(((t+ta*a+tb*q)&255)<<8))
        const brilliance=s+sa*a+sb*q+(material===2?0:texture[tex+65536*material]*lum)
        const n=idx*4
        colors[n]=r*lum+brilliance
        colors[n+1]=g*lum+brilliance
        colors[n+2]=b*lum+brilliance*1.06
        colors[n+3]=255
      }
    }
  }

  function draw(mesh,m,ox,oy,oz,cam) {
    const {vertices,indices}=mesh
    if(!indices.length)return
    if(projected.length<vertices.length*7)projected=new Float32Array(vertices.length*7)
    const v=projected
    const [a,b,c,d,e,f,g,h,k]=m
    const [cx,cy,focus,distance,worldX,worldY]=cam
    for(let i=0,j=0;i<vertices.length;i++,j+=7){
      const vert=vertices[i]
      const x=vert[0]+ox,y=vert[1]+oy,z=vert[2]+oz
      const w=Math.max(45,distance-(g*x+h*y+k*z))
      const scale=focus/w
      v[j]=cx+scale*(worldX+a*x+b*y+c*z)
      v[j+1]=cy-scale*(worldY+d*x+e*y+f*z)
      v[j+2]=-w
      v[j+3]=vert[6]*3.3
      v[j+4]=vert[7]*3.3
      const nx=vert[3],ny=vert[4],nz=vert[5]
      const iX=a*nx+b*ny+c*nz, iY=d*nx+e*ny+f*nz, iZ=g*nx+h*ny+k*nz
      const facing=clamp(-.46*iX+.85*iY+.24*iZ,0,1)
      const sky=clamp(iY*.5+.5,0,1)
      const spec=Math.max(0,-.26*iX+.55*iY+.79*iZ)
      const rim=Math.max(0,.82*iX+.53*iY+.14*iZ)
      const occlusion=vert[8],fabric=vert[10]===1
      v[j+5]=(.25+.4*sky+.63*facing)*occlusion
      v[j+6]=(Math.pow(spec,fabric?6:21)*(fabric?16:151)+Math.pow(rim,7)*(fabric?22:144))*occlusion
      if(vert[10]===2){ v[j+5]=1.1;v[j+6]=13 }
    }
    for(let n=0;n<indices.length;n+=3){
      const input=vertices[indices[n]]
      const color=input[9]
      face(indices[n]*7,indices[n+1]*7,indices[n+2]*7,color>>16,color>>8&255,color&255,input[10])
    }
  }

  return {
    begin,draw,buffer,
    commit(){ ctx.putImageData(frame,0,0) },
    dispose(){pixels=colors=depth=frame=projected=null;buffer.width=buffer.height=0}
  }
}
