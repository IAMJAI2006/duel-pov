// All coordinates are fractions of the raw camera frame, before object-fit: cover.
export function contains(quad, x, y) {
  return quad.every(([a,b],i) => {
    const [c,d] = quad[(i+1)%4]
    return (c-a)*(y-b) - (d-b)*(x-a) >= 0
  })
}
const point = p => [p.x,p.y]
const mix = ([x,y],[u,v],t) => [x+t*(u-x),y+t*(v-y)]
const cross = ([a,b],[c,d],[x,y]) => (c-a)*(y-b)-(d-b)*(x-a)

// The two-phone mode passes null explicitly. A missing marker in a badge
// room must never silently enable unmarked tracking.
export function fitShield(poses,badge,frameWidth,frameHeight) {
  if (poses.length !== 1) return null
  const pose = poses[0]
  const joints = [pose[11],pose[12],pose[23],pose[24]]
  if (joints.some(p => !p || !Number.isFinite(p.x+p.y+p.visibility))) return null
  const confidence = Math.min(...joints.map(p => p.visibility))
  if (confidence < (badge === null ? .7 : .55)) return null
  const [tl,tr] = joints.slice(0,2).map(point).sort((a,b)=>a[0]-b[0])
  const [bl,br] = joints.slice(2,4).map(point).sort((a,b)=>a[0]-b[0])
  const width = (tr[0]-tl[0])*frameWidth
  const height = (br[1]+bl[1]-tl[1]-tr[1])*frameHeight*.5
  const scale = badge === null ? Math.min(1,Math.max(frameWidth,frameHeight)/800) : 1
  if (width < 35*scale || height < 40*scale) return null
  const left = mix(tl,bl,.05), right = mix(tr,br,.05)
  const lowerLeft = mix(tl,bl,.91), lowerRight = mix(tr,br,.91)
  const quad = [mix(left,right,.07),mix(right,left,.07),lowerRight,lowerLeft]
  if (quad.some((p,i)=>cross(p,quad[(i+1)%4],quad[(i+2)%4]) < .0001)) return null

  if (badge === null) {
    // Require both shoulders and both hips inside the camera frame.
    if (joints.some(p=>p.x<0 || p.x>1 || p.y<0 || p.y>1)) return null
  } else {
    if (!badge?.corners || badge.corners.length !== 4) return null
    const [bx,by] = badge.corners.reduce(([x,y],p) => [x+p.x/(4*frameWidth),y+p.y/(4*frameHeight)],[0,0])
    const side = Math.hypot(badge.corners[0].x-badge.corners[1].x,badge.corners[0].y-badge.corners[1].y)
    if (side < 13 || side < width*.065 || side > width*.74 || !contains(quad,bx,by)) return null
  }
  return {quad,confidence}
}

// Check several points inside the torso because pose landmarks can be
// estimated behind an obstruction. Also require the exact reticle pixel.
export function clearShield(quad,mask,duo) {
  const aimed = contains(quad,.5,.5)
  if (!duo && !aimed) return true
  if (!mask) return false
  const {width,height} = mask
  const values = mask.getAsFloat32Array()
  const visible = ([x,y]) => values[Math.floor(y*height)*width+Math.floor(x*width)] >= .6
  if (aimed && !visible([.5,.5])) return false
  if (!duo) return true
  const top = mix(quad[0],quad[1],.5), bottom = mix(quad[3],quad[2],.5)
  const center = mix(top,bottom,.5)
  // Use a small majority vote away from the reticle. The exact center
  // pixel above must still be clear, even at the edge of a real obstruction.
  function patch([x,y]) {
    const dx = 2/width, dy = 2/height
    return [[x,y],[x-dx,y],[x+dx,y],[x,y-dy],[x,y+dy]].filter(visible).length >= 3
  }
  return visible(center) && quad.every(corner=>patch(mix(center,corner,.5)))
}

// Do not carry a stable lock across a gap or an abrupt change in framing.
export function sameTrack(before,after) {
  if (!before?.quad || !after?.quad || after.time <= before.time || after.time-before.time > 220) return false
  const span = frame => frame.quad[1][0]-frame.quad[0][0]
  const a = span(before), b = span(after)
  if (a < b*.60 || b < a*.60) return false
  const [x,y] = mix(before.quad[0],before.quad[2],.5)
  const [u,v] = mix(after.quad[0],after.quad[2],.5)
  return Math.abs(x-u) < Math.min(a,b)*.7 && Math.abs(y-v) < (before.quad[2][1]-before.quad[0][1])*.65
}

export function projection(quad,frameWidth,frameHeight,width,height) {
  const scale = Math.max(width/frameWidth,height/frameHeight)
  const sx = scale*frameWidth/width, sy = scale*frameHeight/height
  return quad.map(([x,y])=>[.5+(x-.5)*sx,.5+(y-.5)*sy])
}

// Segmentation can fill in an occluded torso. If the reticle sees the
// same flat surface well past both sides of the shield, it may be a barrier.
export function spansShield(image,quad) {
  if (!contains(quad,.5,.5)) return false
  const span = quad[1][0]-quad[0][0]
  if (span <= 0) return false
  const {width,height,data} = image
  const origin = (Math.floor(width/2)+width*Math.floor(height/2))*4
  const radius = Math.min(.44,span*1.08)
  for (let step=-7; step<=7; step++) {
    const x = Math.floor(width*(.5+radius*step/7))
    for (const dy of [-2,0,2]) {
      const base = (x+width*(Math.floor(height/2)+dy))*4
      for (let channel=0; channel<3; channel++) {
        if (Math.abs(data[origin+channel]-data[base+channel])>14) return false
      }
    }
  }
  return true
}

// A second local check for occlusions when the model infers a hidden torso.
// Only a few summary statistics of the shirt survive the current frame.
export function torsoColor(image,quad) {
  const samples = [[],[],[]]
  for (let row=0; row<9; row++) {
    const f = .3 + row*.05
    const left = mix(quad[0],quad[3],f), right = mix(quad[1],quad[2],f)
    for (let col=0; col<9; col++) {
      const [u,v] = mix(left,right,.24+col*.065)
      const index = (Math.floor(u*image.width)+image.width*Math.floor(v*image.height))*4
      for (let i=0; i<3; i++) samples[i].push(image.data[index+i])
    }
  }
  const rgb = samples.map(values=>values.sort((a,b)=>a-b)[40])
  const flat = samples.every(values=>values[68]-values[12]<12)
  return {rgb,flat}
}

export function appearanceChanged(reference,current) {
  if (!reference || !current) return true
  const delta = reference.rgb.map((c,i)=>current.rgb[i]-c)
  // A newly solid surface where a patterned shirt was visible can be cover.
  if (current.flat && !reference.flat) return Math.hypot(...delta) > 68
  // Auto-exposure tends to move all three channels together. Discount
  // the common shift but keep the color difference and extreme changes.
  const shift = Math.max(-55,Math.min(55,(delta[0]+delta[1]+delta[2])/3))
  return Math.hypot(...delta.map(d=>d-shift)) > 115
}

// Ultrawide phones crop the top and bottom of a 16:9 stream. Trim the
// shield along its sides when only a small part is outside the viewport.
// Both shoulders and hips still have to be inside the sensor frame.
export function visibleShield(quad) {
  if (quad.some(([x,y])=>!Number.isFinite(x+y) || x<0 || x>1)) return null
  if (quad.every(([,y])=>y>=0 && y<=1)) return quad
  const trimmed = quad.slice()
  for (const [a,b] of [[0,3],[1,2]]) {
    const top=quad[a], bottom=quad[b], height=bottom[1]-top[1]
    if (height<=0) return null
    const insetTop=Math.max(0,-top[1]/height)
    const insetBottom=Math.max(0,(bottom[1]-1)/height)
    if (insetTop+insetBottom>.3) return null
    if (insetTop) trimmed[a] = [mix(top,bottom,insetTop)[0],0]
    if (insetBottom) trimmed[b] = [mix(bottom,top,insetBottom)[0],1]
  }
  return trimmed.every((p,i)=>cross(p,trimmed[(i+1)%4],trimmed[(i+2)%4])>=1e-5) ? trimmed : null
}
