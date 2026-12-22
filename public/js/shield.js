// The video stays behind this transparent layer. No camera pixels are read.
const SEA = '#68fff0'
const VOLT = '#c4f768'
const clamp = (value, lo, hi) => Math.min(hi, Math.max(lo, value))
const distance = ([x, y], [a, b]) => Math.hypot(x - a, y - b)

function line(points, closed = false) {
  const path = new Path2D()
  path.moveTo(...points[0])
  for (let i = 1; i < points.length; i++) path.lineTo(...points[i])
  if (closed) path.closePath()
  return path
}

// Size the brackets in screen pixels, following the tracked shoulder and hip angles.
function plate(quad) {
  const [a, b, c, d] = quad
  const w = (distance(a, b) + distance(c, d)) / 2
  const h = (distance(a, d) + distance(b, c)) / 2
  if (Math.min(w, h) < 7) return
  function point(u, v) {
    const top = (1 - u) * (1 - v), right = u * (1 - v), bottom = u * v, left = (1 - u) * v
    return [
      a[0] * top + b[0] * right + c[0] * bottom + d[0] * left,
      a[1] * top + b[1] * right + c[1] * bottom + d[1] * left
    ]
  }
  const brackets = new Path2D()
  const reach = clamp(Math.min(w, h) * .16, 8, 22)
  function along(p, q) {
    const t = Math.min(.32, reach / Math.max(distance(p, q), 1))
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
  }
  for (let i = 0; i < 4; i++) {
    brackets.moveTo(...along(quad[i], quad[(i + 3) % 4]))
    brackets.lineTo(...quad[i])
    brackets.lineTo(...along(quad[i], quad[(i + 1) % 4]))
  }
  return { w, h, point, brackets, outline: line(quad, true) }
}

export function createShield(canvas) {
  const ctx = canvas.getContext('2d', { alpha: true })
  let disposed = false, hit = false, taken = false, side = 1
  let fired = -Infinity, incoming = -Infinity

  function stroke(path, color, px, opacity) {
    ctx.globalAlpha = opacity
    ctx.lineWidth = px
    ctx.strokeStyle = color
    ctx.stroke(path)
  }

  // Give each pulse a narrow white core and a soft, tapered trail.
  function trace(from, to, color, alpha, scale) {
    const [x, y] = from, [u, v] = to
    if (alpha <= 0 || Math.hypot(x - u, y - v) < 1) return
    const ray = line([from, to])
    const tint = ctx.createLinearGradient(x, y, u, v)
    tint.addColorStop(0, color + '00')
    tint.addColorStop(.55, color + 'aa')
    tint.addColorStop(1, color)
    stroke(ray, tint, 7 * scale, alpha * .16)
    stroke(ray, tint, 2.8 * scale, alpha * .9)
    stroke(ray, '#f6fff2', scale, alpha * .9)
  }

  function draw({ quad, visible, locked = false, reduced = false, preview = false, time = performance.now() }) {
    if (disposed) return
    const width = canvas.clientWidth, height = canvas.clientHeight
    if (!width || !height) {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      return
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5, Math.sqrt(2600000 / (width * height)))
    const px = Math.round(width * dpr), py = Math.round(height * dpr)
    if (canvas.width !== px) canvas.width = px
    if (canvas.height !== py) canvas.height = py
    ctx.setTransform(px / width, 0, 0, py / height, 0, 0)
    ctx.clearRect(0, 0, width, height)

    const valid = visible && quad?.length === 4 && quad.every(p =>
      Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]))
    const shape = valid && plate(quad)
    if (!shape || reduced || preview) fired = incoming = -Infinity
    if (!shape) return

    const { w, h, point, brackets, outline } = shape
    const short = Math.min(w, h), unit = Math.min(width, height)
    const weight = clamp(short / 106, .68, 1.4)
    const tint = locked ? VOLT : '#ffffff'
    const shotAge = Math.max(0, time - fired)
    const phase = Math.min(shotAge / 285, 1)
    const pulse = hit && phase < 1 ? Math.sin(Math.PI * phase) * (1 - phase) : 0
    ctx.save()
    ctx.lineJoin = 'miter'
    ctx.miterLimit = 2
    ctx.lineCap = 'butt'
    ctx.fillStyle = tint
    ctx.globalAlpha = locked ? .045 : .03
    ctx.fill(outline)

    if (pulse > 0) {
      ctx.save()
      ctx.clip(outline)
      const ripple = new Path2D()
      ripple.arc(width / 2, height / 2, Math.hypot(w, h) * (.04 + .65 * phase), 0, 2 * Math.PI)
      stroke(ripple, VOLT, 8 * weight, .24 * pulse)
      stroke(ripple, '#f7ffe4', 1.35 * weight, .86 * pulse)
      ctx.restore()
    }
    // A narrow dark edge keeps the corners legible on bright clothing.
    const thickness = clamp(2 * weight, 1.5, 2.25)
    stroke(brackets, '#080a09', thickness + 1.5, .52)
    stroke(brackets, tint, thickness, 1)

    const pass = clamp((time - incoming) / 235, 0, 1)
    if (pass < 1) {
      const [x, y] = point(.5 + side * .39, .59)
      const dx = taken ? width / 2 - x : (side > 0 ? width : 0) + side * unit * .08 - x
      const dy = taken ? height - y : height / 2 + unit * .22 - y
      const travel = t => [x + dx * t * t, y + dy * t * t]
      trace(travel(Math.max(0, pass - .23)), travel(pass), taken ? '#ffc089' : SEA,
        .84 * Math.sin(Math.PI * pass), .65 + pass * 1.8)
    }
    ctx.restore()
  }
  function opponentShot(damage) {
    taken = damage
    side *= -1
    incoming = performance.now()
  }
  return {
    draw,
    shoot(confirmed) {
      hit = confirmed
      fired = performance.now()
    },
    damage() { opponentShot(true) },
    incoming() { opponentShot(false) },
    dispose() {
      if (disposed) return
      disposed = true
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
  }
}
