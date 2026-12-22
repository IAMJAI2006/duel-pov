import test from 'node:test'
import assert from 'node:assert/strict'
import { projection, visibleShield, contains, fitShield, clearShield, sameTrack, torsoColor, appearanceChanged, spansShield } from '../public/js/tag-math.js'

function pose() {
  const points = []
  for (const [id,x,y] of [[11,.67,.28],[12,.33,.28],[23,.59,.63],[24,.41,.63]]) {
    points[id] = {x,y,visibility:.96}
  }
  return points
}

const marker = (x,y) => ({corners:[[0,0],[36,0],[36,36],[0,36]].map(([u,v])=>({x:x+u-18,y:y+v-18}))})

test('a torso shield excludes the head, off-body badges and uncertain poses',()=>{
  const p=pose()
  const chest=marker(240,340)
  const fit=fitShield([p],chest,480,800)
  assert.ok(contains(fit.quad,.5,.5))
  assert.ok(!contains(fit.quad,.5,.16))
  assert.ok(!contains(fit.quad,.74,.5))
  assert.equal(fitShield([p],marker(100,340),480,800),null)
  assert.equal(fitShield([p,p],chest,480,800),null)
  assert.equal(fitShield([],chest,480,800),null)
  p[23].visibility=.23
  assert.equal(fitShield([p],chest,480,800),null)
})

test('portrait and landscape crops project the centered reticle onto the same camera ray',()=>{
  const quad=[[.4,.36],[.6,.36],[.6,.65],[.4,.65]]
  const shifted=quad.map(([x,y])=>[x+.16,y])
  for(const [w,h] of [[390,844],[320,568],[1024,768],[375,500]]) {
    const projected=projection(quad,480,800,w,h)
    assert.ok(contains(projected,.5,.5))
    assert.ok(!contains(projection(shifted,480,800,w,h),.5,.5))
    assert.ok(Math.abs((projected[0][0]+projected[1][0])/2-.5)<1e-8)
  }
})

test('badge-free tracking requires exactly one confident pose and a clear shield',()=>{
  const p=pose()
  const fit=fitShield([p],null,480,800)
  assert.ok(contains(fit.quad,.5,.5))
  assert.equal(fitShield([p],undefined,480,800),null)
  assert.equal(fitShield([p,p],null,480,800),null)
  assert.equal(fitShield([],null,480,800),null)
  p[11].visibility=.69
  assert.equal(fitShield([p],null,480,800),null)
  p[11].visibility=.95
  p[23].y=1.01
  assert.equal(fitShield([p],null,480,800),null)
  const values=new Float32Array(100*100).fill(.95)
  const mask={width:100,height:100,getAsFloat32Array:()=>values}
  assert.equal(clearShield(fit.quad,mask,true),true)
  values[5050]=.1
  assert.equal(clearShield(fit.quad,mask,true),false)
  values.fill(.1)
  values[5050]=1
  assert.equal(clearShield(fit.quad,mask,true),false)
  assert.equal(clearShield(fit.quad,null,true),false)
})

test('stability resets across time gaps and sudden changes in position or color',()=>{
  const {quad}=fitShield([pose()],null,480,800)
  const old={quad,time:100}
  assert.ok(sameTrack(old,{quad,time:220}))
  assert.ok(!sameTrack(old,{quad,time:321}))
  assert.ok(!sameTrack(old,{quad:quad.map(([x,y])=>[x+.25,y]),time:180}))
  const image={width:100,height:100,data:new Uint8ClampedArray(4*100*100).fill(70)}
  const original=torsoColor(image,quad)
  assert.ok(!appearanceChanged(original,torsoColor(image,quad)))
  image.data.fill(200,4*100*34,4*100*60)
  assert.ok(appearanceChanged(original,torsoColor(image,quad)))
})

test('ordinary changes in exposure retain pairing while a new uniform obstruction blocks shots',()=>{
  const shirt = {rgb:[40,65,104],flat:false}
  assert.equal(appearanceChanged(shirt,{rgb:[121,146,185],flat:false}),false)
  assert.equal(appearanceChanged(shirt,{rgb:[170,170,170],flat:true}),true)
  assert.equal(appearanceChanged(shirt,{rgb:[220,33,21],flat:false}),true)
})

test('a smaller processing frame preserves the physical size of the target',()=>{
  const p=pose()
  p[11].x=.525
  p[12].x=.475
  p[23].x=.52
  p[24].x=.48
  assert.deepEqual(fitShield([p],null,512,288),fitShield([p],null,800,450))
  assert.ok(fitShield([p],null,512,288))
})

test('a flat barrier spanning the shield blocks a shot even with inferred pose landmarks',()=>{
  const {quad}=fitShield([pose()],null,480,800)
  const image={width:100,height:100,data:new Uint8ClampedArray(4*100*100).fill(42)}
  for(let row=0;row<100;row++) image.data.fill(99,4*(100*row+37),4*(100*row+63))
  assert.equal(spansShield(image,quad),false,'a plain shirt has visible edges')
  image.data.fill(125,4*100*43,4*100*56)
  assert.ok(spansShield(image,quad))
})

test('a wide screen trims a small crop in the shield without creating a larger hit area',()=>{
  const original=[[.35,-.08],[.65,-.08],[.6,.9],[.4,.9]]
  const cropped=visibleShield(original)
  assert.ok(cropped.every(([x,y])=>x>=0 && x<=1 && y>=0 && y<=1))
  assert.ok(contains(cropped,.5,.5))
  assert.ok(!contains(cropped,.35,0))
  assert.equal(visibleShield(original.map(([x,y])=>[x,2*y])),null)
  assert.equal(visibleShield(original.map(([x,y])=>[x+.45,y])),null)
})
