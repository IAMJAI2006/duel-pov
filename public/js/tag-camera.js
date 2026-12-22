import { contains, visibleShield, projection, sameTrack, appearanceChanged } from './tag-math.js'

const maxAge = 220
const surface = document.createElement('canvas')
const ctx = surface.getContext('2d',{willReadFrequently:true,alpha:false})
let worker, engine, pending, epoch = 0, loading = 0, ready = false, busy = false
let reference, source, expected, lastTime, lastFrame, latest, consecutive = 0

let videoWidth, videoHeight, sentAt, lastGood, slowFrames = 0, longEdge = 800

function reset() {
  epoch++
  source = expected = latest = lastGood = undefined
  lastTime = -Infinity
  lastFrame = -1
  consecutive = 0
}
function dispose(keepPartner = false) {
  reset()
  ready = busy = false
  if (!keepPartner) {
    reference = undefined
    longEdge = 800
    slowFrames = 0
  }
  loading++
  worker?.terminate()
  engine?.close()
  worker = engine = pending = undefined
  surface.width = surface.height = 1
}
function result(data) {
  busy = false
  if (data.epoch !== epoch) return
  consecutive = data.status === 'found' ? consecutive+1 : 0
  if (expected === null) {
    // A slow phone can spend its entire valid shot window processing one
    // frame. Reduce input resolution without relaxing observation freshness.
    if (performance.now()-data.time > 155) slowFrames++
    else slowFrames = Math.max(0,slowFrames-1)
    if (slowFrames >= 3 && longEdge > 512) {
      longEdge = longEdge === 800 ? 640 : 512
      slowFrames = 0
    }
    if (data.status === 'found' && reference && appearanceChanged(reference,data.color)) {
      data = {status:'cover',time:data.time}
    }
    if (data.status === 'found') {
      const continuous = sameTrack(lastGood,data)
      data.since = continuous ? lastGood.since : data.time
      lastGood = data
    } else if (data.status !== 'pose' || latest?.status !== 'found') {
      // One missed landmark may bridge a short gap in a continuous track.
      // Never bridge cover, multiple people, a stale frame or a camera reset.
      lastGood = undefined
    }
  }
  latest = data
}
function background() {
  return new Promise((resolve,reject) => {
    const w = worker = new Worker('/js/tag-worker.js')
    const timeout = setTimeout(()=>reject(Error('Model startup timed out')),35000)
    function error(e) {
      clearTimeout(timeout)
      if (w !== worker) return
      if (!ready) reject(e)
      else { ready = busy = false; latest = undefined }
    }
    w.onerror = error
    w.onmessage = ({data}) => {
      if (w !== worker) return
      if (data.status === 'ready') { clearTimeout(timeout); resolve() }
      else if (data.status === 'error') error(Error(data.reason))
      else result(data)
    }
  })
}
// Some mobile browsers support WebGL in a page but not on an OffscreenCanvas.
async function start(generation) {
  try { await background() }
  catch (error) {
    if (generation !== loading) return
    worker?.terminate()
    worker = undefined
    if (!globalThis.Vision) await new Promise((resolve,reject)=>{
      const script = document.createElement('script')
      script.onload = resolve
      script.onerror = reject
      script.src = '/vendor/vision_bundle.js'
      document.head.append(script)
    })
    const {openVision} = await import('./tag-vision.js')
    if (generation !== loading) return
    const fallback = await openVision()
    if (generation !== loading) return fallback.close()
    engine = fallback
  }
  if (generation === loading) ready = true
}
function load() {
  if (ready) return Promise.resolve()
  if (!pending) {
    dispose(true)
    const request = loading
    pending = start(request).finally(()=>{ if (request === loading) pending = null })
  }
  return pending
}
function read(video,badge,width,height) {
  const now = performance.now()
  if (!ready) return {status:'error'}
  if (video !== source || badge !== expected || video.videoWidth !== videoWidth || video.videoHeight !== videoHeight) {
    reset()
    videoWidth = video.videoWidth
    videoHeight = video.videoHeight
    source = video
    expected = badge
  }
  const track = video.srcObject?.getVideoTracks()[0]
  if (document.hidden || !track || track.readyState !== 'live' || track.muted ||
      video.paused || video.hidden || !video.videoWidth || video.readyState < 2 || !width || !height) {
    if (source) reset()
    return {status:'camera'}
  }
  // Keep one job in flight. Never let old detections queue behind newer frames.
  if (busy && now-sentAt > 6000) {
    // A suspended worker may never return after the camera was interrupted.
    dispose(true)
    return {status:'error'}
  }
  if (!busy && now-lastTime >= 55 && lastFrame !== video.currentTime) {
    lastTime = now
    lastFrame = video.currentTime
    const scale = Math.min(1,(badge === null ? longEdge : 800)/Math.max(videoWidth,videoHeight))
    // Keep pixel rows aligned for WebGL mask readback, including 9:16 feeds.
    const w = Math.max(4,Math.round(video.videoWidth*scale/4)*4)
    const h = Math.max(4,Math.round(video.videoHeight*scale/4)*4)
    if (surface.width !== w || surface.height !== h) {surface.width = w; surface.height = h}
    try {
      ctx.drawImage(video,0,0,w,h)
      const image = ctx.getImageData(0,0,w,h)
      sentAt = now
      busy = true
      if (worker) worker.postMessage({image,badge,time:now,epoch},[image.data.buffer])
      else result({...engine.analyze(image,badge,now),epoch,time:now})
    } catch {
      ready = busy = false
      return {status:'error'}
    }
  }
  if (!latest || performance.now()-latest.time > maxAge) return {status:'search'}
  if (latest.status !== 'found') return {status:latest.status}
  const duo = badge === null
  const projected = projection(latest.quad,videoWidth,videoHeight,width,height)
  const quad = duo ? visibleShield(projected) : projected
  if (!quad || quad.flat().some(n=>n<0 || n>1)) return {status:'pose'}
  const stableMs = duo ? latest.time-latest.since : 0
  const stable = duo ? stableMs>=250 : consecutive>=2
  const locked = contains(quad,.5,.5) && (!duo || stable)
  // A page restored into an already-paired room can start with an empty
  // local reference. Seed only on a stable, centered, unobstructed pose.
  if (duo && locked && !reference && video.id === 'feed') reference = latest.color
  return {status:duo && !stable ? 'steady' : 'found',locked,stable,stableMs,
    quad:quad.map(([x,y])=>[x*width,y*height]),
    time:latest.time,normalized:quad,
    confidence:latest.confidence,badge,epoch}
}

function confirmPartner(frame) {
  if (!frame?.locked || frame.badge !== null || frame.epoch !== epoch || frame.time !== latest?.time ||
      !latest?.color || performance.now()-frame.time > maxAge) return false
  reference = latest.color
  return true
}

function shot(frame) {
  if (!ready || document.hidden || !source || source.paused || frame?.epoch !== epoch ||
      !frame.locked || (frame.badge === null && !reference) || frame.time !== latest?.time || source.srcObject?.getVideoTracks()[0]?.muted) return
  const age = performance.now()-frame.time
  if (age > maxAge) return
  const observation = {age,quad:frame.normalized,confidence:frame.confidence}
  return frame.badge === null
    ? {...observation,people:1,stableMs:frame.stableMs}
    : {...observation,badge:frame.badge}
}
export const tracker = {load,read,shot,confirmPartner,reset,dispose,get ready(){return ready}}
export function hint(status,badge) {
  switch (status) {
    case 'error': return 'Tracking unavailable'
    case 'camera': return 'Waiting for camera'
    case 'pose': return 'Frame shoulders and hips'
    case 'crowd': return 'One player in view only'
    case 'cover': return 'Shield obscured'
    case 'steady': return 'Hold steady'
    case 'found': return 'Center the shield'
    default: return badge === null ? 'Frame your partner' : 'Find badge #'+badge
  }
}
