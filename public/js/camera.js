const feed = globalThis.document?.querySelector('#feed')
const preview = globalThis.document?.querySelector('#preview')
let stream, generation = 0

export function stopCamera() {
  generation++
  stream?.getTracks().forEach(track => track.stop())
  stream = null
  feed.srcObject = preview.srcObject = null
  feed.hidden = preview.hidden = true
}

export const cameraActive = () => !!stream?.active

export async function enableCamera(onLost, inMatch = false) {
  stopCamera()
  const request = generation
  const media = await navigator.mediaDevices.getUserMedia({
    audio:false,
    video:{facingMode:{ideal:'environment'}, width:{ideal:1280}, height:{ideal:720}}
  })
  if (generation !== request) {
    media.getTracks().forEach(track => track.stop())
    return false
  }
  stream = media
  stream.getVideoTracks()[0].onended = () => {
    if (request === generation) {
      stopCamera()
      onLost()
    }
  }
  const video = inMatch ? feed : preview
  video.hidden = false
  video.srcObject = stream
  // Give the caller a chance to make the preview visible before iOS plays it.
  video.play().catch(() => {
    if (generation === request && video.srcObject === media) {
      stopCamera()
      onLost()
    }
  })
  return generation === request
}

export function useFeed(active) {
  if (!stream) return
  const video = active ? feed : preview
  const other = active ? preview : feed
  if (video.srcObject !== stream) {
    other.srcObject = null
    other.hidden = true
    video.srcObject = stream
  }
  video.hidden = false
  video.play().catch(() => { video.hidden = true })
}

// Derive the rear-camera vector from the W3C Z-X'-Y'' device rotation.
// This avoids the alpha discontinuity when a portrait phone passes vertical.
export function cameraDirection({alpha,beta,gamma}) {
  if (![alpha,beta,gamma].every(Number.isFinite)) return null
  const [a,b,g] = [alpha,beta,gamma].map(angle => angle * Math.PI / 180)
  const x = -Math.cos(a)*Math.sin(g)-Math.sin(a)*Math.sin(b)*Math.cos(g)
  const y = -Math.sin(a)*Math.sin(g)+Math.cos(a)*Math.sin(b)*Math.cos(g)
  const z = -Math.cos(b)*Math.cos(g)
  if (Math.hypot(x,y) < .08) return null
  return {yaw:Math.atan2(x,y), pitch:Math.atan2(-z,Math.hypot(x,y))}
}

export function makeAim() {
  let enabled = false, anchor, current, survival = false
  let permissionRequest = 0
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a))
  const pitch = v => Math.max(-.85,Math.min(.85,v))
  let x = 0, y = 0, panX = 0, panY = 0
  const limit = v => Math.max(-1.8, Math.min(1.8, v))
  function listen(event) {
    const next = cameraDirection(event)
    if (!next) return
    // Some phones don't report a usable orientation until the player lifts
    // the device. Do not carry a touch offset into the new sensor origin.
    if (!current) x = y = panX = panY = 0
    current = next
    anchor ??= current
  }
  function recenter() {
    x = y = panX = panY = 0
    anchor = current
  }
  function disable() {
    permissionRequest++
    window.removeEventListener('deviceorientation', listen)
    enabled = false
    current = anchor = null
    recenter()
  }
  return {
    disable, recenter,
    setSurvival(value) { survival = value; recenter() },
    get tracking() { return enabled && !!current },
    get downAngle() { return current && anchor ? current.pitch - anchor.pitch : 0 },
    async enable() {
      if (enabled) return true
      const request = ++permissionRequest
      const orientation = window.DeviceOrientationEvent
      if (!orientation) return false
      try {
        if (orientation.requestPermission && await orientation.requestPermission() !== 'granted') return false
        if (request !== permissionRequest) return false
        enabled = true
        window.addEventListener('deviceorientation', listen)
        return true
      } catch { return false }
    },
    pan(dx,dy) {
      if (enabled && current) return
      if (survival) {
        panX = wrap(panX + dx)
        panY = pitch(panY + y + dy) - y
        return
      }
      panX = limit(panX + dx)
      panY = limit(panY + dy)
    },
    sample(dt) {
      if (current && anchor) {
        const delta = current.yaw - anchor.yaw
        const smoothing = 1 - Math.exp(-dt / 42)
        const yaw = wrap(delta)
        if (survival) {
          // Interpolate across the ±π seam along the shorter arc.
          x = wrap(x + wrap(yaw - x) * smoothing)
          y += (current.pitch - anchor.pitch - y) * smoothing
          return {x:wrap(x+panX),y:pitch(y+panY)}
        }
        // Perspective about the calibrated viewing ray. Clamp before tan's
        // singularity so looking backward never brings the drone into view.
        const project = angle => 1.16 * Math.tan(Math.max(-1.04,Math.min(1.04,angle)))
        x += (project(yaw) - x) * smoothing
        y += (project(current.pitch - anchor.pitch) - y) * smoothing
      }
      return survival ? {x:wrap(panX),y:pitch(panY)} : {x:limit(x+panX),y:limit(y+panY)}
    }
  }
}
