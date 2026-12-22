// Rigid parts are baked together, including their paint and emissive inlays.
// Each assembled part costs one draw call, even on a high-DPI mobile canvas.
import * as THREE from '../vendor/three.module.js'

const TITANIUM = 0x707d80, SLATE = 0x465257, CARBON = 0x172024, BLACK = 0x080e11
const GRAPHITE = 0x323b40, VOLT = [0xceff46, 1]
const CYAN = [0x68fff0, 1], ICE = [0xe8ffff, 1], GLASS = [0x268888, .85]
const FRONT = [Math.PI / 2, 0, 0]

// Fillet the edges of each casing. The positions and smooth normals come
// from the nearest point on a smaller box inside the original one.
function panel([w, h, d], radius) {
  if (!radius) return new THREE.BoxGeometry(w, h, d)
  const r = Math.min(radius, w / 2, h / 2, d / 2)
  const g = new THREE.BoxGeometry(w, h, d, 5, 5, 5)
  const { position, normal } = g.attributes
  const size = new THREE.Vector3(w, h, d).multiplyScalar(0.5)
  const core = size.clone().subScalar(r)
  const p = new THREE.Vector3(), n = new THREE.Vector3()
  for (let i = 0; i < position.count; ++i) {
    p.fromBufferAttribute(position, i)
    // Preserve the flat face, with two segments per edge on each side.
    for (const axis of ['x', 'y', 'z']) {
      const u = p[axis] / size[axis]
      const angle = Math.max(0, (Math.abs(u) - 0.2) / 0.8) * Math.PI / 2
      n[axis] = Math.sign(u) * Math.sin(angle)
      p[axis] = Math.sign(u) * core[axis]
    }
    n.normalize()
    p.addScaledVector(n, r)
    position.setXYZ(i, p.x, p.y, p.z)
    normal.setXYZ(i, n.x, n.y, n.z)
  }
  return g
}

function assembly() {
  const positions = [], normals = [], pigments = [], indices = []
  function add(g, paint, at, turn = [0, 0, 0]) {
    const [hex, emission] = Array.isArray(paint) ? paint : [paint, 0]
    const tint = new THREE.Color(hex)
    const matrix = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn))
    g.applyMatrix4(matrix.setPosition(...at))
    const start = positions.length / 3
    positions.push(...g.attributes.position.array)
    normals.push(...g.attributes.normal.array)
    for (let i = 0; i < g.attributes.position.count; i++) {
      pigments.push(tint.r, tint.g, tint.b, emission)
    }
    for (const index of g.index.array) indices.push(start + index)
    g.dispose()
  }
  return {
    box(paint, at, size, r, turn) {
      add(panel(size, r), paint, at, turn)
    },
    drum(paint, at, radius, length, turn, base = radius) {
      add(new THREE.CylinderGeometry(radius, base, length, 24), paint, at, turn)
    },
    oval(paint, at, radii, turn) {
      add(new THREE.SphereGeometry(1, 28, 18).scale(...radii), paint, at, turn)
    },
    indicator(paint, at) {
      const led = new THREE.PlaneGeometry(.114, .056, 2, 1)
      const p = led.attributes.position
      for (const i of [1, 4]) p.setY(i, p.getY(i) + .062)
      add(led, paint, at, [-Math.PI / 2, 0, 0])
    },
    mesh(material) {
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
      geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
      geometry.setAttribute('pigment', new THREE.Float32BufferAttribute(pigments, 4))
      geometry.setIndex(indices)
      return new THREE.Mesh(geometry, material)
    }
  }
}

// Broad highlights over satin graphite with a cool edge against the arena.
export function enamel(rimStrength = 1) {
  return new THREE.ShaderMaterial({
    uniforms: { impact: { value: 0 }, rimStrength: { value: rimStrength } },
    vertexShader: `
      attribute vec4 pigment;
      varying vec4 paint;
      varying vec3 N, V;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        paint = pigment;
        N = normalMatrix * normal;
        V = -p.xyz;
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: `
      uniform float impact, rimStrength;
      varying vec4 paint;
      varying vec3 N, V;
      void main() {
        vec3 n = normalize(N), v = normalize(V);
        vec3 r = reflect(-v, n);
        vec3 sun = normalize(vec3(-.65, .85, .5));
        float key = max(dot(sun, n), 0.);
        float sky = n.y * .5 + .5;
        vec3 fill = mix(vec3(.18,.21,.24), vec3(.51,.59,.63), sky);
        vec3 color = paint.rgb * (fill + key * vec3(.81,.7,.51));
        float glint = max(dot(r, sun), 0.);
        color += vec3(.87,.96,1.) * (.12 * pow(glint, 6.) + .23 * pow(glint, 22.));
        float rim = pow(1. - clamp(dot(n,v), 0., 1.), 3.);
        color += rimStrength * rim * mix(vec3(.07,.11,.12), vec3(.22,.43,.46), sky);
        color += vec3(.74,.93,1.) * .28 * smoothstep(.93,.99, dot(r,normalize(vec3(1.,.6,-.3))));
        color = mix(color, paint.rgb, paint.a);
        color = mix(color, vec3(.72,1.,.36), impact);
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }
    `
  })
}

export function scout(material) {
  const hull = assembly()
  hull.oval(CARBON, [0, 0, 0], [.95, .87, .74])
  hull.oval(SLATE, [0, .015, .015], [.9, .84, .75])
  hull.oval(GRAPHITE, [0, .51, .04], [.73, .39, .59])
  // A single optical beacon in a recessed, concentric ceramic bezel.
  hull.drum(CARBON, [0, 0, .48], .733, .41, FRONT)
  hull.drum(TITANIUM, [0, 0, .69], .646, .095, FRONT)
  hull.drum(BLACK, [0, 0, .727], .595, .118, FRONT)
  hull.drum(GLASS, [0, 0, .78], .494, .061, FRONT)
  hull.drum(CARBON, [0, 0, .806], .45, .06, FRONT)
  hull.drum(BLACK, [0, 0, .842], .36, .038, FRONT)
  hull.oval(VOLT, [0, 0, .85], [.24, .24, .055])
  hull.oval([0xf5ffd6, 1], [0, 0, .895], [.14, .14, .027])
  hull.drum(CARBON, [0, -.78, 0], .48, .23, undefined, .30)
  hull.drum(CYAN, [0, -.91, 0], .28, .065)
  for (const side of [-1, 1]) {
    hull.box(GRAPHITE, [.76 * side, 0, .19], [.23, .72, .49], .092)
    hull.box(CARBON, [.91 * side, -.09, -.03], [.36, .31, .39], .07)
  }

  const pod = assembly()
  pod.drum(CARBON, [0, -.02, 0], .255, .78, undefined, .225)
  pod.drum(SLATE, [0, .39, 0], .185, .17, undefined, .26)
  pod.drum(GRAPHITE, [0, .11, 0], .278, .43)
  pod.drum(VOLT, [0, .26, 0], .281, .047)
  pod.drum(TITANIUM, [0, -.195, 0], .266, .115)
  pod.drum(SLATE, [0, -.36, 0], .255, .13, undefined, .205)
  pod.drum(CYAN, [0, -.456, 0], .195, .07)
  pod.drum(ICE, [0, -.545, 0], .14, .12, undefined, .08)
  pod.box(CARBON, [0, .068, .28], [.124, .23, .034], .016)
  pod.box(SLATE, [0, .095, .303], [.046, .13, .015], .007)
  const body = hull.mesh(material)
  const left = pod.mesh(material), right = left.clone()
  left.position.set(-1.08, -.04, 0)
  right.position.set(1.08, -.04, 0)
  body.add(left, right)
  return { body, left, right }
}
