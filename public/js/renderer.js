import * as THREE from '../vendor/three.module.js'
import { enamel, scout } from './models.js'
import { createFallback, makeBolt } from './fallback.js'

const clamp = THREE.MathUtils.clamp
const focus = 1.6 // camera focal length in viewport heights
const depth = 16

function haloTexture() {
  const n = 64, data = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const r = Math.hypot(x - n / 2, y - n / 2) / (n / 2)
      const i = (y * n + x) * 4
      data[i] = data[i + 1] = data[i + 2] = 255
      data[i + 3] = Math.round(255 * Math.max(0, 1 - r) ** 2)
    }
  }
  const texture = new THREE.DataTexture(data, n, n)
  texture.magFilter = texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

function halo(texture, color) {
  return new THREE.Sprite(new THREE.SpriteMaterial({
    map: texture, color, transparent: true, depthWrite: false
  }))
}

function streaks() {
  // One expanding, fading mesh for all the fragments of a pulse impact.
  const vertices = [], colors = []
  for (let i = 0; i < 18; i++) {
    const a = i * 2.4, c = Math.cos(a), s = Math.sin(a)
    const d = .52 + (i % 7) * .05
    const tint = new THREE.Color([0xcffff9, 0xceff46, 0xf1ffb4][i % 3])
    for (const [r, v] of [[d, .027], [d, -.027], [d + .16 + (i % 3) * .04, 0]]) {
      vertices.push(c * r - s * v, s * r + c * v, 0)
      colors.push(tint.r, tint.g, tint.b)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, depthTest: false
  }))
}

// Freeze the launch point when the server reports an opponent miss. Aim
// changes during flight must not drag the bolt back across the screen.
function launch({ x, y, width, height, roll }, index) {
  const unit = Math.min(width, height)
  const side = x < width * .32 ? 1 : x > width * .68 ? -1 : (index % 2 ? -1 : 1)
  const slope = Math.abs(y - height / 2) > .12 * unit
    ? Math.sign(y - height / 2)
    : (index % 4 < 2 ? 1 : -1)
  const startX = x + Math.cos(roll) * side * .105 * unit
  const startY = y + Math.sin(roll) * side * .105 * unit
  const dx = (side > 0 ? width : 0) + side * .08 * unit - startX
  const dy = height / 2 + slope * (.14 + .044 * (index % 3)) * unit - startY
  const angle = Math.atan2(dy, dx)
  const length = Math.hypot(dx, dy)
  const start = performance.now()
  // A projectile at constant speed in depth accelerates in projection.
  const travel = p => p * (.38 + .91 * p * p)
  return time => {
    const p = Math.max(0, (time - start) / 260)
    if (p >= 1) return null
    const lead = travel(p), tail = travel(Math.max(0, p - .24))
    const center = lead - (lead - tail) * 3 / 7
    return {
      x: startX + center * dx, y: startY + center * dy, angle,
      w: Math.max(unit * .034, length * (lead - tail) * 8 / 7),
      h: unit * (.032 + .12 * p * p),
      alpha: Math.min(1, p * 10, (1 - p) * 6),
      bank: -.18 * side * Math.sin(Math.PI * p) * (1 - p)
    }
  }
}

// Incoming bolts and server-confirmed impact fragments use projection space.
function makeEffects() {
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2)
  camera.position.z = 1
  const spark = streaks()
  const map = new THREE.CanvasTexture(makeBolt())
  map.colorSpace = THREE.SRGBColorSpace
  const tracer = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, depthTest: false
  }))
  scene.add(spark,tracer)
  function update(frame) {
    const { width, height, reduced, burst, hit, bolt } = frame
    spark.visible = hit && burst > 0 && !reduced
    tracer.visible = !!bolt
    if (!spark.visible && !bolt) return false
    const unit = Math.min(width, height)
    camera.right = width / (2 * unit)
    camera.top = height / (2 * unit)
    camera.left = -camera.right
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    if (bolt) {
      tracer.position.set((bolt.x - width / 2) / unit, (height / 2 - bolt.y) / unit, 0)
      tracer.rotation.z = -bolt.angle
      tracer.scale.set(bolt.w / unit, bolt.h / unit, 1)
      tracer.material.opacity = bolt.alpha
    }
    if (spark.visible) {
      spark.material.opacity = Math.sqrt(burst)
      spark.scale.setScalar(.04 + .18 * (1 - burst * burst))
      spark.position.y = -.052 * (1 - burst) ** 2
    }
    return true
  }
  return { scene, camera, update }
}

function createThree(canvas, context) {
  const gpu = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true })
  gpu.setClearColor(0, 0)
  gpu.autoClear = false
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(2 * Math.atan(.5 / focus) * 180 / Math.PI, 1, .1, 40)
  const texture = haloTexture()
  const { body, left, right } = scout(enamel())
  const beacon = halo(texture, 0xceff46)
  beacon.position.z = .936
  beacon.scale.setScalar(1.16)
  beacon.material.opacity = .29
  body.add(beacon)
  for (const pod of [left, right]) {
    const jet = halo(texture, 0x56ffd9)
    jet.position.set(0, -.68, .13)
    pod.add(jet)
  }
  scene.add(body)
  const fleet = [body]
  // Share hull and thruster geometry, but let each drone light up independently.
  function instance(index) {
    if (!fleet[index]) {
      const copy = body.clone()
      const paint = body.material.clone()
      copy.traverse(node => { if (node.isMesh) node.material = paint })
      copy.children[2].material = beacon.material.clone()
      fleet.push(copy)
      scene.add(copy)
    }
    return fleet[index]
  }
  const effects = makeEffects()
  let oldW, oldH, oldDPR

  function render(frame) {
    const { width, height, t, hit, burst, reduced } = frame
    const unit = Math.min(width, height)
    // Limit fill cost on high-density tablets and desktop monitors.
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2304000 / (width * height)))
    if (width !== oldW || height !== oldH || dpr !== oldDPR) {
      gpu.setSize(Math.round(width * dpr), Math.round(height * dpr), false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      oldW = width
      oldH = height
      oldDPR = dpr
    }

    const targets = frame.targets || (frame.visible ? [frame] : [])
    for (let i=0; i<fleet.length; i++) fleet[i].visible = i < targets.length
    targets.forEach(({x,y,roll,tilt,charging,impact},index) => {
      const body = instance(index)
      const [left,right,beacon] = body.children
      body.visible = true
      beacon.material.color.setHex(charging ? 0xff481a : 0xceff46)
      beacon.material.opacity = charging ? 1 : .29
      beacon.scale.setScalar(charging ? 2.3 : 1.16)
      const pixel = depth / (focus * height)
      body.position.set((x - width / 2) * pixel, (height / 2 - y) * pixel, -depth)
      body.scale.setScalar(unit * pixel * .097)
      body.rotation.set(tilt, clamp((width / 2 - x) / height, -.28, .28), -roll)
      body.material.uniforms.impact.value = !reduced && (impact ?? hit) ? .63 * burst ** 4 : 0
      const bank = reduced ? .15 : .15 + .06 * Math.cos(4.2 * t)
      const exhaust = reduced ? .83 : .89 + .12 * Math.sin(21 * t)
      left.rotation.z = -bank + .5 * roll
      right.rotation.z = bank + .5 * roll
      for (const pod of [left, right]) {
        pod.children[0].scale.set(.76, exhaust, 1)
      }
    })

    gpu.clear()
    gpu.render(scene, camera)
    if (effects.update(frame)) {
      gpu.clearDepth()
      gpu.render(effects.scene, effects.camera)
    }
  }

  function dispose() {
    const resources = new Set([texture])
    for (const root of [scene, effects.scene]) {
      root.traverse(node => {
        if (node.geometry) resources.add(node.geometry)
        if (node.material) resources.add(node.material)
        if (node.material?.map) resources.add(node.material.map)
      })
    }
    resources.forEach(resource => resource.dispose())
    gpu.dispose()
  }

  return { render, dispose }
}

// The caller supplies the projected target and authoritative shot confirmations.
// This presentation layer never infers a hit from the target's screen position.
export function createRenderer(canvas) {
  let context
  try {
    context = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' })
  } catch { /* Some privacy settings disable GPU access. */ }
  const view = context ? createThree(canvas, context) : createFallback(canvas)
  let fired = -Infinity, hit = false, targetId, disposed = false
  let anchor, flight, misses = 0
  function draw({ x, y, visible, targets, incoming, reduced = false, time = performance.now(), aimY = 0 }) {
    const width = canvas.clientWidth, height = canvas.clientHeight
    if (disposed || !width || !height || context?.isContextLost()) return
    const t = time / 1000
    const age = Math.max(0, time - fired)
    const burst = Math.max(0, 1 - age / 285)
    const bolt = !reduced && (incoming || (visible && flight ? flight(time) : null))
    if (!bolt) flight = null
    const roll = reduced ? 0 : .09 * Math.sin(t * 2.8) + (hit ? .16 * burst : 0) + (bolt?.bank ?? 0)
    const tilt = reduced ? 0 : .068 * Math.cos(t * 3.1) + clamp(aimY * .16, -.12, .12) - (hit ? burst * .22 : 0)
    anchor = visible && !reduced ? { x, y, width, height, roll } : null
    targets?.forEach((target,i) => {
      target.impact = hit && target.id === targetId
      target.roll = reduced ? 0 : .1*Math.sin(t*2.8 + 3*i) + (target.impact ? .16*burst : 0)
      target.tilt = reduced ? 0 : .075*Math.cos(t*3.1+i) - (target.impact ? burst*.22 : 0)
    })
    view.render({ width, height, x, y, t, visible, targets, reduced, roll, tilt, hit, burst, bolt })
  }
  return {
    draw,
    shoot(confirmed,id) { fired = performance.now(); hit = confirmed; targetId = id },
    incoming() { if (anchor && !disposed) flight = launch(anchor, ++misses) },
    damage() { flight = null },
    dispose() {
      if (!disposed) view.dispose()
      disposed = true
    }
  }
}
