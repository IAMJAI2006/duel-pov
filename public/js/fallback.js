// A single reusable sprite for both renderers. The amber point is at 7/8 of
// the width. A transparent tail keeps a passing bolt distinct from a hit.
export function makeBolt() {
  const sprite = document.createElement('canvas')
  sprite.width = 256
  sprite.height = 64
  const brush = sprite.getContext('2d')
  const halo = brush.createRadialGradient(222, 32, 1, 222, 32, 32)
  halo.addColorStop(0, '#fff7b0')
  halo.addColorStop(.45, '#ff871cb2')
  halo.addColorStop(1, '#ff361600')
  brush.fillStyle = halo
  brush.fillRect(0, 0, 256, 64)
  const trail = brush.createLinearGradient(0, 0, 222, 0)
  trail.addColorStop(0, '#ff380000')
  trail.addColorStop(.62, '#ff4505bb')
  trail.addColorStop(1, '#ff7219')
  brush.fillStyle = trail
  brush.fill(new Path2D('M0 32L218 18Q246 32 218 46Z M36 21L177 12L151 16Z M64 41L150 48L164 54Z'))
  brush.fillStyle = '#ffc344'
  brush.fill(new Path2D('M61 32L219 23Q238 32 219 41Z'))
  brush.fillStyle = '#fffad3'
  brush.fill(new Path2D('M116 32L220 28Q232 32 220 36Z'))
  return sprite
}

// The same screen-space anchors as the 3D scene, for phones without WebGL.
export function createFallback(canvas) {
  const ctx = canvas.getContext('2d')
  let tracer
  const shapes = new Map()
  const ink = '#091113', slate = '#37494c', ice = '#e8ffff', cyan = '#68fff0', volt = '#ceff46'
  const titanium = ['#99a8ab', '#707d80', '#405158', '#263339']
  const graphitePaint = ['#677579', '#3f4c50', '#303b3f', '#162126']
  const dark = ['#3b4a4c', '#172426', ink]

  function paint(path, fill, stroke, thickness) {
    if (fill) {
      ctx.fillStyle = fill
      ctx.fill(path)
    }
    if (stroke) {
      ctx.lineWidth = thickness
      ctx.strokeStyle = stroke
      ctx.stroke(path)
    }
  }

  function shape(d, fill, stroke = ink, thickness = 5) {
    if (!shapes.has(d)) shapes.set(d, new Path2D(d))
    paint(shapes.get(d), fill, stroke, thickness)
  }

  function oval(x, y, rx, ry, fill, stroke, thickness = 4) {
    const p = new Path2D()
    p.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    paint(p, fill, stroke, thickness)
  }

  function shade(x1, y1, x2, y2, colors) {
    const g = ctx.createLinearGradient(x1, y1, x2, y2)
    colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
    return g
  }

  function glow(x, y, r, color) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, color)
    g.addColorStop(1, color.slice(0, 7) + '00')
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }

  function mirror(draw) {
    for (const direction of [-1, 1]) {
      ctx.save()
      ctx.scale(direction, 1)
      draw()
      ctx.restore()
    }
  }

  function drone(roll, tilt, pulse) {
    ctx.rotate(roll)
    // Paired vectoring thrusters with a translucent ion plume.
    mirror(() => {
      ctx.translate(100, -8)
      ctx.rotate(-0.16)
      glow(0, 64, 64, '#53ffdd99')
      oval(0, 57, 12, 29 + pulse * 6, cyan)
      oval(0, 55, 6, 21 + pulse * 4, '#fff')
      shape('M-21 4 L-16 42 Q0 52 16 42 L21 4Z', slate)
      shape('M-21 23 L-26 -26 L-12 -55 Q7 -62 19 -42 L28 -4 L21 26Z',
        shade(-24, -47, 22, 20, graphitePaint))
      shape('M-17 -28 Q12 -34 22 -23 M-15 34 Q0 37 15 34', null, volt, 4)
      oval(5, 1, 11, 15, ink)
      oval(5, 1, 5, 8, slate)
    })
    oval(0, 56, 42, 27, slate, ink, 6)
    oval(0, 67, 25, 12, cyan, ink)
    glow(0, 78, 41, '#58ffda88')
    oval(0, -3, 90, 84, shade(-20, -70, 30, 70, graphitePaint), ink, 6)
    ctx.translate(0, Math.sin(tilt) * 30)
    oval(0, 0, 71, 71, shade(-30, -72, 28, 70, titanium), ink, 7)
    oval(0, 0, 58, 58, ink)
    oval(0, 0, 45, 45, shade(0, -40, 0, 38, dark), '#268888', 4)
    oval(0, 0, 34, 34, ink)
    glow(0, 0, 37, '#ceff4677')
    oval(0, 0, 23, 23, volt)
    oval(0, 0, 13, 13, '#f5ffd6')
  }

  function render({ width, height, x, y, visible, targets, reduced, t, roll, tilt, burst, hit, bolt }) {
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.round(width * dpr), h = Math.round(height * dpr)
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    ctx.lineJoin = ctx.lineCap = 'round'
    const unit = Math.min(width, height) / 1000
    if (!unit) return
    const cx = width / 2, cy = height / 2
    for (const target of targets || (visible ? [{x,y,roll,tilt}] : [])) {
      ctx.save()
      ctx.translate(target.x, target.y)
      ctx.scale(unit, unit)
      drone(target.roll, target.tilt, reduced ? 0 : Math.sin(23 * t))
      if (target.charging) glow(0,0,115,'#ff501aff')
      ctx.restore()
    }
    if (bolt) {
      tracer ??= makeBolt()
      ctx.save()
      ctx.translate(bolt.x, bolt.y)
      ctx.rotate(bolt.angle)
      ctx.globalAlpha = bolt.alpha
      ctx.drawImage(tracer, -bolt.w / 2, -bolt.h / 2, bolt.w, bolt.h)
      ctx.restore()
    }
    if (hit && burst > 0 && !reduced) {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.scale(unit, unit)
      ctx.globalAlpha = burst
      for (let i = 0; i < 12; i++) {
        ctx.rotate(Math.PI / 6)
        ctx.fillStyle = i % 2 ? ice : volt
        ctx.fillRect(24 + (1 - burst) * (125 + (i % 3) * 15), -3, 32 * burst, 6)
      }
      ctx.restore()
    }
  }

  return { render, dispose() { shapes.clear() } }
}
