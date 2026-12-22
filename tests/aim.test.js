import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraDirection, makeAim } from '../public/js/camera.js'

test('rear camera view correctly handles portrait and landscape at the same orientation', () => {
  const up = cameraDirection({alpha:0,beta:90,gamma:0})
  const side = cameraDirection({alpha:90,beta:0,gamma:-90})
  assert.ok(Math.abs(up.pitch) < 1e-8 && Math.abs(side.pitch) < 1e-8)
  assert.ok(Math.abs(up.yaw - side.yaw) < 1e-8)
  const tilt = cameraDirection({alpha:0,beta:55,gamma:0})
  assert.ok(Math.abs(tilt.pitch - Math.PI * 35 / 180) < 1e-8)
  assert.equal(cameraDirection({alpha:null,beta:90,gamma:0}),null)
  assert.equal(cameraDirection({alpha:0,beta:0,gamma:0}),null)
})

test('survival pans through the rear bearing, limits pitch and resets on exit', () => {
  const aim = makeAim()
  aim.setSurvival(true)
  aim.pan(Math.PI - .1,1.5)
  aim.pan(.2,0)
  assert.ok(Math.abs(aim.sample(16).x - (-Math.PI + .1)) < 1e-8)
  assert.equal(aim.sample(16).y,.85)
  aim.pan(-2*Math.PI-.1,-2)
  assert.ok(Math.abs(Math.abs(aim.sample(16).x) - Math.PI) < 1e-8)
  assert.equal(aim.sample(16).y,-.85)
  aim.recenter()
  assert.deepEqual(aim.sample(16),{x:0,y:0})
  aim.pan(2.5,.1)
  aim.setSurvival(false)
  assert.deepEqual(aim.sample(16),{x:0,y:0})
  aim.pan(Math.PI,2)
  assert.deepEqual(aim.sample(16),{x:1.8,y:1.8})
})

test('first valid motion reading clears fallback offsets and ignores panning until motion is disabled', async () => {
  const old = globalThis.window
  const events = new EventTarget()
  events.DeviceOrientationEvent = {}
  globalThis.window = events
  const aim = makeAim()
  const orient = (alpha,beta) => events.dispatchEvent(Object.assign(new Event('deviceorientation'),{alpha,beta,gamma:0}))
  try {
    aim.setSurvival(true)
    assert.ok(await aim.enable())
    orient(null,null)
    assert.equal(aim.tracking,false)
    aim.pan(.25,.15)
    assert.ok(aim.sample(20).x > .2)
    orient(32,90)
    assert.equal(aim.tracking,true)
    assert.deepEqual(aim.sample(16),{x:0,y:0})
    orient(65,75)
    assert.ok(Math.abs(aim.sample(300).x)>.5)
    aim.recenter()
    aim.pan(-1,.7)
    assert.deepEqual(aim.sample(16),{x:0,y:0})
    assert.equal(aim.downAngle,0)
    aim.disable()
    orient(80,55)
    aim.pan(.6,.4)
    assert.ok(aim.sample(100).x>.55)
  } finally {
    aim.disable()
    if (old === undefined) delete globalThis.window
    else globalThis.window = old
  }
})
