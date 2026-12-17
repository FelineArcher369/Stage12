import { DoorMirror } from './mirrors'
import { Windshield } from './rain'
import { cluster, trip, walnut, paceNotes } from './instruments'
import { Crumple } from './damage'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { tunnel, clamp, mix, type Course, type Profile } from './course'
import type { State } from './sim'
export const paints = ['#ff5023', '#bce4d8', '#00b8bc', '#325eff', '#ffcb15', '#bb40aa']
type XYZ = [number, number, number]
export function paintTexture(w: number, h: number, fn: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  fn(g)
  const tex = new T.CanvasTexture(c)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}
function pbr(color: string, metalness = 0.12, roughness = 0.45) {
  return new T.MeshStandardMaterial({ color, metalness, roughness, side: T.DoubleSide })
}
// The side wrap is projected onto body vertices in metres, including the flared arches.
// Two atlas halves let the race numbers read left to right on either side.
export const trims = [
  ['#211e2a', '#fff7db'],
  ['#123151', '#f26333'],
  ['#003d49', '#f2dc6b'],
  ['#f9ebbf', '#f96539'],
  ['#1c2029', '#dc3c18'],
  ['#271943', '#f5c4b8'],
]
function livery(profile: Profile, local: boolean) {
  const [ink, accent] = trims[profile.paint]
  const base = paints[profile.paint],
    scale = local ? 1 : 0.5
  const map = paintTexture(2048 * scale, 1024 * scale, (g) => {
    g.scale(scale, scale)
    g.fillStyle = base
    g.fillRect(0, 0, 2048, 1024)
    for (let i = 0; i < 2; i++) {
      g.save()
      g.translate(1024, 512 * i + 512)
      g.scale(450, -450)
      // Swept rear quarter band with a parallel pinstripe, cut around the wheel opening.
      const sweep = (color: string, off: number, width: number) => {
        g.fillStyle = color
        g.beginPath()
        g.moveTo(-1.69, 0.235 + off)
        g.bezierCurveTo(0.6, 0.235 + off, 0.48, 0.235 + off, 0.978, 0.601 + off)
        g.bezierCurveTo(1.39, 0.901 + off, 1.47, 0.811 + off, 1.862, 0.811 + off)
        g.lineTo(1.862, 0.811 + off + width)
        g.bezierCurveTo(1.47, 0.811 + off + width, 1.34, 0.91 + off + width, 0.924, 0.61 + off + width)
        g.bezierCurveTo(0.49, 0.296 + off + width, 0.45, 0.235 + off + width, -1.69, 0.235 + off + width)
        g.closePath()
        g.fill()
      }
      sweep(ink, 0, 0.083)
      sweep(accent, 0.102, 0.031)
      g.translate(-0.187, 0.631)
      g.scale(i === 0 ? -1 : 1, -1)
      g.fillStyle = ink
      g.beginPath()
      g.arc(0, 0, 0.219, 0, Math.PI * 2)
      g.fill()
      g.beginPath()
      g.arc(0, 0, 0.197, 0, Math.PI * 2)
      g.strokeStyle = base
      g.lineWidth = 0.007
      g.stroke()
      g.scale(0.001, 0.001)
      g.font = 'italic 900 234px Arial'
      g.fillStyle = profile.paint === 3 ? '#142b51' : '#fffbed'
      g.textAlign = 'center'
      g.fillText(String(profile.no).padStart(2, '0'), -7, 82)
      g.restore()
    }
  })
  const material = pbr('#ffffff', 0.26, 0.31)
  material.map = map
  const wrap = (mesh: T.Mesh) => {
    const { position, uv } = mesh.geometry.attributes
    for (let i = 0; i < position.count; i++) {
      uv.setXY(
        i,
        0.5 + (position.getZ(i) * 450) / 2048,
        (position.getX(i) > 0 ? 0.5 : 0) + (position.getY(i) * 450) / 1024,
      )
    }
    mesh.material = material
    return mesh
  }
  // Stripes use the identical X coordinate across the roof, bonnet and spoiler.
  const top = pbr('#ffffff', 0.29, 0.26)
  top.map = paintTexture(512, 64, (g) => {
    g.fillStyle = base
    g.fillRect(0, 0, 512, 64)
    g.fillStyle = ink
    g.fillRect(129, 0, 35, 32)
    g.fillStyle = accent
    g.fillRect(168, 0, 10, 32)
  })
  const stripe = (mesh: T.Mesh) => {
    const { position, uv } = mesh.geometry.attributes

    for (let i = 0; i < position.count; i++)
      uv.setXY(
        i,
        0.5 + position.getX(i) / 2,
        position.getZ(i) > 1.47 && position.getY(i) < 1.33 ? 0.23 : 0.77,
      )
    mesh.material = top
  }
  return { wrap, stripe, material, top }
}
function add(parent: T.Object3D, geo: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0) {
  const o = new T.Mesh(geo, m)
  o.position.set(x, y, z)
  o.castShadow = true
  o.receiveShadow = true
  parent.add(o)
  return o
}
function box(p: T.Object3D, m: T.Material, size: XYZ, pos: XYZ, r = 0.01) {
  return add(p, r ? new RoundedBoxGeometry(...size, 2, r) : new T.BoxGeometry(...size), m, ...pos)
}
function pipe(p: T.Object3D, m: T.Material, r: number, a: XYZ, b: XYZ) {
  const u = new T.Vector3(...a),
    v = new T.Vector3(...b),
    dir = v.clone().sub(u)
  const o = add(p, new T.CylinderGeometry(r, r, dir.length(), 10), m)
  o.position.copy(u.lerp(v, 0.5))
  o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize())
  return o
}
function patch(p: T.Object3D, m: T.Material, rows: XYZ[][]) {
  const g = new T.BufferGeometry(),
    uv: number[] = [],
    idx: number[] = [],
    n = rows[0].length
  rows.forEach((row, i) =>
    row.forEach((_, j) => {
      uv.push(i / (rows.length - 1), 1 - j / (n - 1))
      const k = i * n + j
      if (i && j) idx.push(k - n - 1, k - n, k, k - n - 1, k, k - 1)
    }),
  )
  g.setAttribute('position', new T.Float32BufferAttribute(rows.flat(2), 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return add(p, g, m)
}
// Consolidate fixed trim by material, keeping suspension, lamps and damage separate.
function batch(root: T.Group, wheelMaterial?: T.Material) {
  const mats = new Map<T.Material, T.BufferGeometry[]>()
  for (const o of [...root.children])
    if (o instanceof T.Mesh) {
      o.updateMatrix()
      // Preserve shared vertices. Flattening every triangle here made every
      // scrape recalculate the same dent up to six times per vertex.
      const g = o.geometry as T.BufferGeometry
      if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i))
      g.applyMatrix4(o.matrix)
      // One draw per opponent wheel. Bake the rubber, rim and spoke colours
      // into the vertices so the wheel can still steer, spin and take damage.
      if (wheelMaterial) {
        const colors = new Float32Array(g.attributes.position.count * 3)
        for (let i = 0; i < colors.length; i += 3) o.material.color.toArray(colors, i)
        g.setAttribute('color', new T.BufferAttribute(colors, 3))
      }
      const mat = wheelMaterial ?? o.material
      if (!mats.has(mat)) mats.set(mat, [])
      mats.get(mat)!.push(g)
      root.remove(o)
    }
  mats.forEach((gs, m) => {
    add(root, mergeGeometries(gs), m)
    gs.forEach((g) => g.dispose())
  })
}
export class Car {
  root = new T.Group()
  shell = new T.Group()
  cabin = new T.Group()
  steering = new T.Group()
  wing = new T.Group()
  wheels: T.Group[] = []
  glass = pbr('#526270', 0.76, 0.085)
  shadows: T.Mesh[] = []
  shade!: T.Mesh
  led = new T.MeshBasicMaterial({ color: 0xfff4de, side: T.DoubleSide })
  tail = new T.MeshBasicMaterial({ color: 0xff1925, side: T.DoubleSide })
  body: T.Mesh
  deformation = new Crumple(this.shell, this.tail, this.led, this.glass)
  mirrors: DoorMirror[] = []
  windshield?: Windshield
  pendant = new T.Group()
  trip: T.CanvasTexture
  route?: T.CanvasTexture
  private noteTime = 0
  dash: T.CanvasTexture
  spin = [0, 0, 0, 0]
  dashTime = 0
  constructor(
    public profile: Profile,
    private course: Course,
    probe: T.Texture,
    local = true,
  ) {
    const car = this.shell,
      paint = pbr(paints[profile.paint], 0.29, 0.26),
      rubber = pbr('#12151a', 0.02, 0.78),
      dark = pbr('#191f27', 0.5, 0.32),
      alloy = pbr('#aebac2', 0.83, 0.27),
      white = pbr('#f9f9ed', 0.24, 0.28)
    const cockpit = this.cabin,
      wing = this.wing
    this.root.add(car)
    car.add(cockpit, wing)
    // A single swept perimeter. The same stations define the sides, bumper
    // returns and inset lamps, so they share the curvature at the corners.
    const steps = (n: number, f: (t: number) => XYZ) => Array.from({ length: n + 1 }, (_, i) => f(i / n))
    const surfaceGrid = (n: number, m: number, f: (u: number, v: number) => XYZ) =>
      Array.from({ length: n + 1 }, (_, i) => steps(m, (v) => f(i / n, v)))
    // Keep the same curves and panel boundaries at race distance. The
    // cockpit and camera car always use the full mesh.
    const segments = (n: number) => (local || n < 6 ? n : Math.ceil(n * 0.55))
    const grid = (n: number, m: number, f: (u: number, v: number) => XYZ) =>
      surfaceGrid(segments(n), segments(m), f)
    const profileAt = (z: number) => {
      const arch = Math.abs(Math.abs(z) - 1.275)
      const w = 0.925 + 0.071 * Math.exp(-((arch / 0.538) ** 4))
      const sill =
        0.208 +
        (0.14 + Math.sqrt(Math.max(0, 0.427 ** 2 - arch ** 2))) * clamp((0.438 - arch) / 0.018, 0, 1)
      const hood = clamp((-z - 0.84) / 1.04, 0, 1)
      const h = 0.968 + 0.026 * z - 0.119 * hood ** 1.5
      // [half width, height, end radius]. Roll the lower lip under the car.
      return [
        [w - 0.151, sill + 0.023, 0.232],
        [w - 0.082, sill, 0.277],
        [w - 0.037, sill + 0.012, 0.304],
        [w - 0.018, sill + 0.043, 0.316],
        [w - 0.005, mix(sill, h, 0.25), 0.358],
        [w, mix(sill, h, 0.36), 0.36],
        [w + 0.002, mix(sill, h, 0.43), 0.341],
        [w, mix(sill, h, 0.51), 0.305],
        [w - 0.004, mix(sill, h, 0.59), 0.303],
        [w - 0.008, mix(sill, h, 0.74), 0.319],
        [w - 0.005, mix(sill, h, 0.81), 0.318],
        [w - 0.012, mix(sill, h, 0.875), 0.312],
        [w - 0.035, mix(sill, h, 0.934), 0.295],
        [w - 0.071, h - 0.021, 0.265],
        [w - 0.12, h - 0.003, 0.213],
        [0.708, h + 0.008, 0.137],
        [0.633, h + 0.012, 0],
      ]
    }
    const skins: ((z: number, t: number, lift: number) => XYZ)[] = []
    const edge = 1.775
    const endProfile = [profileAt(-edge), profileAt(edge)]
    const endPoint = (k: number, t: number, r: number, extra = 0): XYZ => {
      const stations = endProfile[k < 0 ? 0 : 1]
      const j = Math.min(Math.floor(r), stations.length - 2),
        a = stations[j],
        b = stations[j + 1]
      const w = mix(a[0], b[0], r - j),
        h = mix(a[1], b[1], r - j),
        d = mix(a[2], b[2], r - j)
      const shoulder = Math.sqrt(Math.max(0, 1 - t ** 4))
      return [
        t * (w + extra * Math.abs(t) ** 6),
        h + 0.012 * (1 - t * t) * Math.max(0, r - 15),
        k * (edge + d * shoulder + extra),
      ]
    }
    const rows: XYZ[][] = []
    const endSteps = local ? 48 : 32,
      sideSteps = local ? 184 : 96
    const arc = (k: number) => {
      for (let i = 0; i <= endSteps; i++) {
        const t = Math.sin(Math.PI * (i / endSteps - 0.5))
        rows.push(steps(16, (r) => endPoint(k, k * t, r * 16)))
      }
    }
    const flank = (k: number) => {
      for (let i = 1; i < sideSteps; i++) {
        const z = k * (edge - (2 * edge * i) / sideSteps)
        rows.push(profileAt(z).map(([w, h]) => [k * w, h, z]))
      }
    }
    arc(1)
    flank(1)
    arc(-1)
    flank(-1)
    rows.push(rows[0])
    const { wrap, stripe, material, top } = livery(profile, local)
    // Use the same stage lighting across every body panel and both mirrors.
    for (const panel of [paint, material, top, alloy, this.glass]) {
      panel.envMap = probe
      panel.envMapIntensity =
        (panel === this.glass ? 2.18 : panel === alloy ? 1.25 : 1.06) * (1 - 0.34 * course.rain)
      if (panel !== this.glass && panel !== alloy) panel.roughness = 0.192 - 0.071 * course.rain
    }
    this.body = wrap(patch(car, paint, rows))
    car.remove(this.body)

    // Stop the bonnet and tailgate at the glass. Nothing crosses the driver's seat.
    for (const [a, b] of [
      [-edge, -0.93],
      [1.564, edge],
    ])
      stripe(
        patch(
          car,
          paint,
          grid(24, 20, (u, v) => {
            const z = mix(a, b, u),
              t = 2 * v - 1
            return [0.633 * t, profileAt(z)[16][1] + 0.012 * (1 - t * t), z]
          }),
        ),
      )
    box(car, rubber, [1.432, 0.157, 3.72], [0, 0.237, 0], 0.066)
    // Body-colour greenhouse surrounds. The glazing follows the same fitted
    // sections as the roof, with an extra few mm for the glass seals.
    const spine = new T.CatmullRomCurve3(
      [
        [-1.084, 0.916, 0.831],
        [-0.934, 1.017, 0.814],
        [-0.384, 1.393, 0.706],
        [-0.2, 1.465, 0.687],
        [0.17, 1.493, 0.679],
        [0.69, 1.494, 0.68],
        [1.014, 1.47, 0.688],
        [1.184, 1.411, 0.709],
        [1.651, 1.083, 0.805],
        [1.759, 0.987, 0.826],
      ].map(([z, y, w]) => new T.Vector3(z, y, w)),
    )
    const crown = (u: number, t: number, lift = 0): XYZ => {
      const { x: z, y, z: w } = spine.getPoint(u)
      const f = 1 - t * t
      return [t * w, y + 0.035 * f + lift, z + 0.056 * f * Math.cos(Math.PI * (1 - u))]
    }
    for (const rear of [false, true])
      for (const k of [-1, 1]) {
        this.deformation.crack(
          (x, y) => crown(mix(rear ? 0.75 : 0.078, rear ? 0.933 : 0.268, y), x, 0.009),
          (rear ? 2 : 0) + (k > 0 ? 1 : 0),
        )
      }
    const sidePane = (k: number, u: number, v: number, lift = 0): XYZ => {
      const [x, y, z] = crown(u, 1)
      return [
        k * (mix(0.855, x, v) + 0.012 * Math.sin(v * Math.PI) + lift),
        mix(0.924 + 0.029 * z, y, v),
        z,
      ]
    }
    for (const k of [-1, 1]) {
      // A radiused cant rail joins the compound curves of the roof and side windows.
      patch(
        car,
        paint,
        grid(54, 6, (u, v) => {
          const a = sidePane(k, u, 0.9),
            b = crown(u, k),
            c = crown(u, k * 0.919)
          return a.map((n, i) => n * (1 - v) ** 2 + 2 * v * (1 - v) * b[i] + v * v * c[i]) as XYZ
        }),
      )
      const glassArea = (mat: T.Material, margin: number, lift: number) => {
        patch(
          car,
          mat,
          grid(40, 10, (u, v) => {
            const curve = 0.024 * (2 * v - 1) ** 6
            const a = 0.091 + margin + curve + v * 0.154,
              b = 0.891 - margin - curve - v * 0.119
            return sidePane(k, mix(a, b, u), mix(0.078 + margin * 2, 0.914 - margin * 2, v), lift)
          }),
        )
      }
      for (const [a, b] of [
        [0, 0.082],
        [0.91, 0.92],
      ])
        patch(
          car,
          paint,
          grid(50, 2, (u, v) => sidePane(k, u, mix(a, b, v))),
        )
      for (const end of [0, 1])
        patch(
          car,
          paint,
          grid(12, 8, (u, v) => {
            const a = 0.096 + v * 0.154 + 0.024 * (2 * v - 1) ** 6,
              b = 0.886 - v * 0.119 - 0.024 * (2 * v - 1) ** 6
            return sidePane(k, end ? mix(b, 1, u) : a * u, mix(0.078, 0.914, v))
          }),
        )
      glassArea(this.glass, 0, 0.003)
      this.deformation.crack(
        (x, y) => sidePane(k, 0.362 + 0.183 * x, 0.11 + 0.747 * y, 0.009),
        k < 0 ? 4 : 5,
      )

      patch(
        car,
        dark,
        grid(3, 6, (u, v) => sidePane(k, 0.48 + 0.034 * u + 0.009 * v, 0.082 + 0.827 * v, 0.009)),
      )
    }
    // The transparent view from the cockpit uses only the window frames.
    for (const [a, b] of [
      [0, 0.063],
      [0.279, 0.739],
      [0.949, 1],
    ])
      stripe(
        patch(
          car,
          paint,
          grid(28, 18, (u, v) => crown(mix(a, b, u), 1.84 * v - 0.92)),
        ),
      )
    for (const [a, b] of [
      [0.063, 0.279],
      [0.739, 0.949],
    ]) {
      for (const k of [-1, 1])
        patch(
          car,
          paint,
          grid(14, 4, (u, v) => crown(mix(a, b, u), k * (0.846 + v * 0.076))),
        )
      const pane = (mat: T.Material, inset: number, lift: number) => {
        patch(
          car,
          mat,
          grid(32, 16, (u, v) => {
            const t = (u * 2 - 1) * (0.875 - inset)
            const round = 0.052 * t ** 12 + inset * 0.3
            return crown(mix(a, b, mix(round, 1 - round, v)), t, lift)
          }),
        )
      }
      pane(this.glass, 0, 0.002)
      if (a < 0.1 && local && course.rain) {
        this.windshield = new Windshield(course.rain)
        const drops = new T.MeshBasicMaterial({
          map: this.windshield.texture,
          transparent: true,
          depthWrite: false,
          side: T.DoubleSide,
          forceSinglePass: true,
        })
        patch(
          cockpit,
          drops,
          grid(20, 12, (u, v) => crown(mix(a + 0.008, b - 0.008, 1 - v), 1.68 * u - 0.84, -0.009)),
        )
      }
      // Narrow pinstripe seals instead of cylindrical window pillars.
      for (const k of [-1, 1]) {
        patch(
          car,
          rubber,
          grid(24, 2, (u, v) => crown(mix(a, b, u), k * (0.84 + 0.041 * v), 0.005)),
        )
        patch(
          car,
          rubber,
          grid(20, 2, (u, v) => crown((k === 1 ? a : b) + k * 0.009 * v, (2 * u - 1) * 0.858, 0.006)),
        )
      }
    }
    for (let j = 0; j < 6; j++)
      patch(
        car,
        alloy,
        grid(12, 1, (u, v) => crown(0.768 + 0.027 * j + 0.0013 * v, (2 * u - 1) * 0.832, 0.006)),
      )
    patch(
      car,
      rubber,
      grid(15, 2, (u, v) => crown(0.924 - 0.026 * u + 0.006 * v, 0.24 - u * 0.875, 0.009)),
    )
    // Flush lamp lenses and grille, parameterised over the front and rear panels.
    const insert = (
      mat: T.Material,
      k: number,
      l: number,
      r: number,
      a: number,
      b: number,
      depth: number,
      round = 0.06,
    ) => {
      // Keep the tight corner returns smooth, spending fewer vertices on narrow lenses.
      const across = Math.max(6, Math.ceil(Math.abs(r - l) * (local ? 30 : 21)))
      const down = b - a < 0.2 ? 2 : local ? 12 : 8
      patch(
        car,
        mat,
        surfaceGrid(across, down, (u, v) => {
          const trim = round * (2 * v - 1) ** 8
          return endPoint(k, mix(l, r, mix(trim, 1 - trim, u)), mix(b, a, v), depth)
        }),
      )
    }
    insert(rubber, 1, -0.984, 0.984, 7.88, 11.58, 0.007, 0.022)
    insert(dark, 1, -0.986, 0.986, 1.55, 5.58, 0.009, 0.035)
    insert(rubber, 1, -0.979, 0.979, 1.78, 3.33, 0.012, 0.011)
    insert(dark, -1, -0.966, 0.966, 7.12, 11.78, 0.007, 0.03)
    insert(rubber, -1, -0.648, 0.648, 3.09, 6.61, 0.006)
    insert(rubber, -1, -0.986, 0.986, 0.42, 2.12, 0.004)
    for (let i = 0; i < 6; i++)
      insert(alloy, -1, -0.599, 0.599, 3.39 + i * 0.531, 3.45 + i * 0.531, 0.009)
    for (const k of [-1, 1]) {
      insert(this.tail, 1, k * 0.538, k * 0.961, 8.19, 11.22, 0.015, 0.085)
      insert(white, 1, k * 0.554, k * 0.688, 8.36, 9.06, 0.019, 0.082)
      insert(this.tail, 1, k * 0.722, k * 0.924, 3.79, 4.16, 0.017, 0.041)
      insert(alloy, -1, k * 0.439, k * 0.94, 7.81, 11.31, 0.013, 0.095)
      insert(this.led, -1, k * 0.46, k * 0.922, 8.12, 11.08, 0.017, 0.101)
      for (const x of [0.562, 0.764]) {
        insert(white, -1, k * (x - 0.078), k * (x + 0.078), 8.37, 10.66, 0.021, 0.35)
        insert(this.led, -1, k * (x - 0.059), k * (x + 0.059), 8.64, 10.39, 0.024, 0.39)
      }
      insert(alloy, -1, k * 0.654, k * 0.668, 8.16, 11.06, 0.024, 0.04)
      insert(dark, 1, k * 0.703, k * 0.711, 8.21, 11.13, 0.021, 0.07)
      for (const h of [8.95, 9.86, 10.74])
        insert(rubber, 1, k * 0.719, k * 0.937, h, h + 0.072, 0.019, 0.048)
      insert(rubber, -1, k * 0.696, k * 0.916, 3.6, 6.39, 0.005, 0.08)
      insert(this.led, -1, k * 0.754, k * 0.877, 4.04, 4.77, 0.015, 0.1)
    }
    const intake = pbr('#444952', 0.52, 0.42)
    for (let i = 0; i < 4; i++)
      insert(intake, -1, -0.379, 0.379, 7.66 + i * 0.94, 7.84 + i * 0.94, 0.014, 0.022)
    insert(alloy, -1, -0.069, 0.069, 8.18, 10.97, 0.019, 0.215)
    insert(rubber, -1, -0.053, 0.053, 8.47, 10.74, 0.022, 0.22)
    const badge = paintTexture(768, 128, (g) => {
      g.clearRect(0, 0, 768, 128)
      g.fillStyle = '#f6f3e5'
      g.font = 'italic 900 65px Arial'
      g.fillText('R4', 29, 90)
      g.font = 'bold 38px Arial'
      g.fillText('S T A G E    1 2', 233, 81)
      g.font = 'italic 900 47px Arial'
      g.fillText('AWD', 606, 85)
    })
    const graphic = (map: T.Texture) =>
      new T.MeshBasicMaterial({ map, alphaTest: 0.35, side: T.DoubleSide })
    insert(graphic(badge), 1, -0.519, 0.519, 8.12, 11.39, 0.012, 0)
    const plate = paintTexture(512, 128, (g) => {
      g.fillStyle = '#0e171e'
      g.fillRect(0, 0, 512, 128)
      g.strokeStyle = '#889294'
      g.lineWidth = 5
      g.strokeRect(4, 4, 504, 120)
      g.fillStyle = '#eaf2e8'
      g.font = 'bold 96px monospace'
      g.textAlign = 'center'
      g.fillText('S12 · ' + String(profile.no).padStart(2, '0'), 256, 98)
    })
    insert(graphic(plate), 1, -0.306, 0.306, 3.37, 5.26, 0.014, 0.007)
    pipe(car, rubber, 0.007, [0, 1.505, 0.919], [0, 1.866, 1.13])
    // Low curved roof intake, swept hatch spoiler and two supported mirror pods.
    patch(
      car,
      paint,
      grid(22, 12, (u, v) => {
        const t = u * 2 - 1
        const [x, y, z] = crown(0.335 + v * 0.124, t * 0.364)
        return [x, y + 0.072 * (1 - t * t) ** 0.58 * (1 - v * v) - 0.003, z]
      }),
    )
    patch(
      car,
      rubber,
      grid(16, 3, (u, v) => {
        const t = u * 2 - 1,
          [x, y, z] = crown(0.334, t * 0.3)
        return [x, y + 0.004 + 0.047 * v * (1 - 0.6 * t * t), z]
      }),
    )
    const foil = (u: number, v: number, bottom = false): XYZ => {
      const t = u * 2 - 1
      return [
        t * (0.794 + 0.027 * v),
        1.519 + 0.041 * v * v - 0.034 * t * t - (bottom ? 0.041 - 0.021 * v : 0),
        1.077 + 0.332 * v - 0.064 * t * t,
      ]
    }
    stripe(
      patch(
        wing,
        paint,
        grid(24, 8, (u, v) => foil(u, v)),
      ),
    )
    patch(
      wing,
      dark,
      grid(24, 8, (u, v) => foil(u, v, true)),
    )
    for (const end of [0, 1]) {
      patch(
        wing,
        paint,
        grid(22, 1, (u, v) => foil(u, end, !!v)),
      )
      patch(
        wing,
        paint,
        grid(7, 1, (u, v) => foil(end, u, !!v)),
      )
    }
    for (const side of [-1, 1]) {
      const x = (n: number) => n * side
      patch(
        wing,
        dark,
        grid(6, 5, (u, v) => [
          x(0.614 + 0.064 * u + 0.04 * v),
          1.394 + 0.102 * v - 0.018 * u,
          1.16 + 0.092 * u + 0.068 * v,
        ]),
      )
      const mirror = new DoorMirror(car, side, paint, dark, alloy, local)
      if (local) this.mirrors.push(mirror)
      box(car, dark, [0.043, 0.029, 0.162], [x(0.91), 0.857, 0.285], 0.013)
      box(car, rubber, [0.121, 0.069, 1.65], [x(0.881), 0.206, 0], 0.029)
      for (const k of [-1, 1]) {
        const lip: XYZ[][] = [],
          liner: XYZ[][] = []
        const archSteps = local ? 48 : 24
        for (let j = -1; j <= archSteps + 1; j++) {
          const a = (Math.PI * clamp(j, 0, archSteps)) / archSteps,
            dy = j === -1 || j === archSteps + 1 ? -0.131 : 0
          const pt = (r: number, d: number): XYZ => [
            x(d - (dy < 0 ? 0.041 : 0.014 * (1 - Math.sin(a)))),
            0.35 + r * Math.sin(a) + dy,
            k * 1.275 + r * Math.cos(a),
          ]
          lip.push([
            pt(0.397, 1.002),
            pt(0.407, 1.011),
            pt(0.424, 1.012),
            pt(0.454, 0.994),
            pt(0.489, 0.915),
          ])
          liner.push([pt(0.397, 1.002), pt(0.42, 0.958), pt(0.422, 0.68)])
        }
        wrap(patch(car, paint, lip))
        patch(car, rubber, liner)
        // Dark inner wheel tub closes the gap above the suspension travel.
        const tub = add(
          car,
          new T.CircleGeometry(0.428, 44, 0, Math.PI),
          rubber,
          x(0.702),
          0.351,
          k * 1.275,
        )
        tub.rotation.y = Math.PI / 2
        tub.scale.x = 0.94
        box(car, rubber, [0.215, 0.302, 0.019], [x(0.884), 0.218, k * 1.275 + 0.452], 0.008).rotation.x =
          -0.145
      }
      // Follow the door surface for the panel gaps and printed number.
      const skin = (z: number, t: number, lift: number): XYZ => {
        const profile = profileAt(z)
        const u = 3 + 8 * t,
          j = Math.min(10, Math.floor(u)),
          a = profile[j],
          b = profile[j + 1]
        return [x(mix(a[0], b[0], u - j) + lift), mix(a[1], b[1], u - j), z]
      }
      skins.push(skin)
      for (const z of [-0.732, 0.481])
        patch(
          car,
          dark,
          grid(2, 18, (u, v) => skin(z + u * 0.006 + 0.022 * v * v, v, 0.002)),
        )
      if (side === 1) {
        pipe(car, alloy, 0.067, [x(0.577), 0.23, 1.918], [x(0.577), 0.23, 2.155])
        pipe(car, rubber, 0.055, [x(0.577), 0.23, 2.151], [x(0.577), 0.23, 2.162])
      }
    }
    const wheelMaterial = local
      ? undefined
      : new T.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.5,
          metalness: 0.18,
        })
    for (const z of [-1.275, 1.275])
      for (const side of [-1, 1]) {
        const wheel = new T.Group()
        wheel.position.set(0.866 * side, 0.348, z)
        this.root.add(wheel)
        this.wheels.push(wheel)
        const ax = (m: T.Material, r: number, len: number, x = 0) =>
          (add(wheel, new T.CylinderGeometry(r, r, len, local ? 48 : 18), m, x * side).rotation.z =
            Math.PI / 2)
        // Rounded shoulder, recessed rim, rotor, split spokes and hub fasteners.
        ax(rubber, 0.342, 0.232)
        ax(alloy, 0.244, 0.24)
        ax(rubber, 0.213, 0.244)
        ax(alloy, 0.176, 0.246)
        ax(dark, 0.119, 0.249)
        ax(white, 0.066, 0.273)
        ax(dark, 0.036, 0.293)
        const bead = (r: number, t: number, x: number, m: T.Material) =>
          (add(
            wheel,
            new T.TorusGeometry(r, t, local ? 9 : 4, local ? 40 : 18),
            m,
            x * side,
          ).rotation.y = Math.PI / 2)
        bead(0.294, 0.053, 0.083, rubber)
        bead(0.222, 0.013, 0.126, white)
        if (local) {
          bead(0.283, 0.004, 0.136, dark)
          bead(0.32, 0.003, 0.127, dark)
        }
        for (let i = 0; i < 10; i++) {
          const a = (i * Math.PI) / 5
          for (const k of [-1, 1]) {
            const u = a + k * 0.119
            const o = box(
              wheel,
              white,
              [0.018, 0.018, 0.174],
              [side * 0.135, 0.139 * Math.sin(u), 0.139 * Math.cos(u)],
              0,
            )
            o.rotation.x = -u - k * 0.1
          }
          if (local && i % 2 === 0)
            pipe(
              wheel,
              dark,
              0.01,
              [side * 0.131, 0.051 * Math.sin(a), 0.051 * Math.cos(a)],
              [side * 0.149, 0.051 * Math.sin(a), 0.051 * Math.cos(a)],
            )
        }
        if (local)
          for (let i = 0; i < 40; i++) {
            const a = (i * Math.PI) / 20
            const tread = box(
              wheel,
              rubber,
              [0.22, 0.034, 0.01],
              [0, 0.343 * Math.sin(a), 0.343 * Math.cos(a)],
              0,
            )
            tread.rotation.set(-a, 0, 0.15 * (i % 2 ? 1 : -1))
          }
        batch(wheel, wheelMaterial)
      }
    this.dash = paintTexture(local ? 1024 : 1, local ? 400 : 1, () => {})
    this.trip = paintTexture(local ? 512 : 1, local ? 208 : 1, () => {})
    if (local) {
      stripe(
        patch(cockpit, paint, [
          [
            [-0.855, 0.97, -0.983],
            [-0.43, 0.951, -0.983],
            [0.43, 0.951, -0.983],
            [0.855, 0.97, -0.983],
          ],
          [
            [-0.865, 0.839, -2.04],
            [-0.43, 0.826, -2.04],
            [0.43, 0.826, -2.04],
            [0.865, 0.839, -2.04],
          ],
        ]),
      )
      const felt = pbr('#292426', 0.01, 0.94)
      const walnutMat = pbr('#ffffff', 0.03, 0.46)
      walnutMat.map = paintTexture(1024, 256, walnut)
      walnutMat.emissiveMap = walnutMat.map
      walnutMat.emissive.set('#ac795a')
      const brass = pbr('#bea783', 0.62, 0.36)
      brass.emissive.set('#3a281b')
      const leather = pbr('#372522', 0.04, 0.73)
      leather.emissive.set('#251715')
      // Alcantara cowl over an inset analog cluster and veneered switch panel.
      box(cockpit, felt, [1.72, 0.13, 0.552], [0, 0.916, -0.722], 0.043)
      box(cockpit, walnutMat, [1.71, 0.373, 0.237], [0, 0.751, -0.525], 0.026)
      box(cockpit, rubber, [1.71, 0.06, 0.297], [0, 0.567, -0.506], 0.027)
      box(cockpit, brass, [1.71, 0.009, 0.03], [0, 0.925, -0.401], 0.003)
      box(cockpit, leather, [0.58, 0.276, 0.2], [-0.35, 0.832, -0.47], 0.046)
      box(cockpit, dark, [0.553, 0.218, 0.104], [-0.35, 0.849, -0.409], 0.022)
      add(
        cockpit,
        new T.PlaneGeometry(0.529, 0.205),
        new T.MeshBasicMaterial({ map: this.dash, toneMapped: false }),
        -0.35,
        0.851,
        -0.351,
      )
      for (const x of [-0.511, -0.189]) {
        add(cockpit, new T.TorusGeometry(0.102, 0.0058, 8, 56), brass, x, 0.85, -0.348)
        add(cockpit, new T.TorusGeometry(0.109, 0.005, 8, 48), rubber, x, 0.85, -0.35)
      }
      for (const side of [-1, 1]) {
        pipe(cockpit, alloy, 0.021, [0.813 * side, 0.82, -0.904], [0.679 * side, 1.448, -0.299])
        pipe(cockpit, alloy, 0.023, [0.68 * side, 1.445, -0.317], [0.683 * side, 1.43, 1.12])
        box(cockpit, felt, [0.556, 0.78, 0.208], [0.37 * side, 0.838, 0.738], 0.106)
        box(cockpit, leather, [0.135, 0.409, 1.59], [side * 0.821, 0.71, -0.045], 0.044)
        box(cockpit, rubber, [0.123, 0.062, 1.67], [0.815 * side, 0.935, -0.031], 0.018)
        box(cockpit, walnutMat, [0.031, 0.091, 1.315], [side * 0.759, 0.847, 0.032], 0.013)
        box(cockpit, brass, [0.016, 0.012, 1.324], [side * 0.739, 0.889, 0.032], 0.006)
        box(cockpit, dark, [0.067, 0.081, 0.248], [side * 0.733, 0.76, -0.182], 0.023)
        pipe(cockpit, alloy, 0.016, [side * 0.685, 0.762, -0.135], [side * 0.72, 0.762, -0.27])
        pipe(cockpit, brass, 0.005, [side * 0.685, 0.762, -0.135], [side * 0.685, 0.762, -0.24])
      }
      box(cockpit, felt, [1.38, 0.034, 1.2], [0, 1.466, 0.399], 0.011)
      box(cockpit, dark, [0.284, 0.329, 0.162], [0.111, 0.758, -0.376], 0.022)
      // Rally tripmeter, master switches, round air vents, brass detents and shift boot.
      box(cockpit, rubber, [0.25, 0.123, 0.08], [0.111, 0.748, -0.288], 0.012)
      add(
        cockpit,
        new T.PlaneGeometry(0.222, 0.092),
        new T.MeshBasicMaterial({ map: this.trip, toneMapped: false }),
        0.111,
        0.748,
        -0.244,
      )
      for (const x of [0.045, 0.177]) {
        add(cockpit, new T.TorusGeometry(0.043, 0.005, 8, 36), brass, x, 0.857, -0.289)
        add(cockpit, new T.CircleGeometry(0.041, 36), rubber, x, 0.857, -0.291)
        for (let i = -2; i < 3; i++)
          box(
            cockpit,
            alloy,
            [0.072 - Math.abs(i) * 0.009, 0.004, 0.006],
            [x, 0.857 + i * 0.013, -0.286],
            0.001,
          )
      }
      for (let j = 0; j < 6; j++) {
        const x = 0.015 + j * 0.038
        box(cockpit, brass, [0.029, 0.041, 0.01], [x, 0.642, -0.287], 0.004)
        pipe(cockpit, j === 0 ? paint : alloy, 0.006, [x, 0.64, -0.273], [x, 0.657, -0.236])
        const bulb = new T.MeshBasicMaterial({ color: j < 2 ? 0xff5022 : 0xffcf85 })
        add(cockpit, new T.SphereGeometry(0.0049, 8, 6), bulb, x, 0.678, -0.286)
      }
      box(cockpit, felt, [1.72, 0.55, 1.52], [0, 0.308, -0.18], 0.057)
      box(cockpit, rubber, [1.5, 0.044, 0.33], [0, 1.45, -0.195], 0.019)
      box(cockpit, leather, [0.281, 0.244, 0.842], [0.074, 0.45, -0.061], 0.061)
      add(cockpit, new T.CylinderGeometry(0.017, 0.067, 0.184, 16), rubber, 0.018, 0.583, -0.029)
      pipe(cockpit, alloy, 0.009, [0.018, 0.558, -0.029], [0.022, 0.757, -0.06])
      add(cockpit, new T.SphereGeometry(0.038, 22, 14), walnutMat, 0.022, 0.757, -0.06)
      add(cockpit, new T.TorusGeometry(0.036, 0.003, 8, 24), brass, 0.022, 0.763, -0.06).rotation.x =
        Math.PI / 2
      this.route = paintTexture(512, 396, () => {})
      const paceCard = add(
        cockpit,
        new T.PlaneGeometry(0.272, 0.21),
        new T.MeshBasicMaterial({ map: this.route, color: 0xe6d5bd }),
        0.476,
        0.783,
        -0.39,
      )
      paceCard.rotation.z = -0.04
      box(cockpit, brass, [0.076, 0.014, 0.007], [0.48, 0.884, -0.383], 0.002)
      // Hanger fixed to the mirror mount, swinging with the driver's acceleration.
      pipe(cockpit, dark, 0.011, [0.082, 1.47, -0.504], [0.082, 1.397, -0.493])
      box(cockpit, rubber, [0.31, 0.094, 0.049], [0.082, 1.363, -0.469], 0.017)
      this.pendant.position.set(0.126, 1.323, -0.445)
      cockpit.add(this.pendant)
      pipe(this.pendant, leather, 0.0017, [0, 0, 0], [0, -0.076, 0])
      add(this.pendant, new T.TorusGeometry(0.023, 0.004, 7, 26), brass, 0, -0.094, 0)
      add(this.pendant, new T.CircleGeometry(0.021, 24), paint, 0, -0.094, 0)
      pipe(cockpit, dark, 0.037, [-0.35, 0.694, -0.385], [-0.35, 0.65, -0.207])
      this.steering.position.set(-0.35, 0.648, -0.181)
      this.steering.rotation.x = -0.247
      cockpit.add(this.steering)
      const rim = pbr('#332728', 0.02, 0.66)
      rim.emissive.set('#211919')
      add(this.steering, new T.TorusGeometry(0.181, 0.021, 16, 64), rim)
      for (const a of [0, Math.PI, -Math.PI / 2]) {
        const o = box(
          this.steering,
          dark,
          [0.14, 0.034, 0.016],
          [0.106 * Math.cos(a), 0.106 * Math.sin(a), 0.003],
          0.007,
        )
        o.rotation.z = a
        for (let j = 0; j < 3; j++)
          add(
            this.steering,
            new T.CircleGeometry(0.0086 - j * 0.001, 14),
            brass,
            (0.081 + j * 0.023) * Math.cos(a),
            (0.081 + j * 0.023) * Math.sin(a),
            0.012,
          )
      }
      const hub = add(
        this.steering,
        new T.CylinderGeometry(0.052, 0.061, 0.035, 36),
        rubber,
        0,
        0,
        0.019,
      )
      hub.rotation.x = Math.PI / 2
      add(this.steering, new T.TorusGeometry(0.043, 0.003, 8, 36), brass, 0, 0, 0.037)
      for (let j = 0; j < 6; j++) {
        const a = (j * Math.PI) / 3
        add(
          this.steering,
          new T.CircleGeometry(0.0036, 8),
          alloy,
          0.033 * Math.cos(a),
          0.033 * Math.sin(a),
          0.038,
        )
      }
      for (const k of [-1, 1]) {
        box(this.steering, leather, [0.052, 0.09, 0.051], [k * 0.173, 0.006, 0.009], 0.023)
        box(this.steering, paint, [0.049, 0.008, 0.047], [k * 0.176, 0.032, 0.01], 0.004)
      }
      box(this.steering, brass, [0.018, 0.043, 0.045], [0, 0.182, 0], 0.006)
      batch(this.steering)
      batch(cockpit)
    }
    batch(car)
    batch(wing)
    // Small fixtures are already occluded by the body in the shadow map.
    if (!local)
      for (const o of [...car.children, ...this.wheels.flatMap((w) => w.children)]) {
        if (o instanceof T.Mesh) o.castShadow = o.material === rubber || o.material === this.glass
      }
    car.add(this.body)
    this.deformation.prepare(this.root)
    if (local)
      skins.forEach((skin, i) => {
        const k = i ? 1 : -1
        this.deformation.mark((u, v) => skin(mix(-0.79, 0.78, u), v, 0.006), 4 + i)
        for (const end of [-1, 1]) {
          this.deformation.mark(
            (u, v) => endPoint(end, k * (0.36 + 0.629 * u), 2 + v * 10.4, v > 0.55 ? 0.027 : 0.016),
            i + (end > 0 ? 2 : 0),
          )
        }
      })
    const shadow = paintTexture(128, 128, (g) => {
      const r = g.createRadialGradient(64, 64, 34, 64, 64, 64)
      r.addColorStop(0, '#000e')
      r.addColorStop(0.28, '#000a')
      r.addColorStop(1, '#0000')
      g.fillStyle = r
      g.fillRect(0, 0, 128, 128)
      // Fold the four tyre footprints into the single projected shadow
      // for opponents, keeping per-wheel suspension shadows for the driver.
      if (!local)
        for (const wheel of this.wheels) {
          const x = 64 + (wheel.position.x * 128) / 3.42
          const y = 64 + (wheel.position.z * 128) / 6.58
          const foot = g.createRadialGradient(x, y, 3, x, y, 10)
          foot.addColorStop(0, '#000d')
          foot.addColorStop(1, '#0000')
          g.fillStyle = foot
          g.fillRect(x - 10, y - 10, 20, 20)
        }
    })
    const shade = add(
      this.root,
      new T.PlaneGeometry(3.42, 6.58, local ? 6 : 4, local ? 10 : 4),
      new T.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false }),
      0,
      0.038,
      0,
    )
    shade.rotation.x = -Math.PI / 2
    shade.castShadow = false
    this.shade = shade
    if (local)
      for (const w of this.wheels) {
        const contact = add(
          this.root,
          new T.PlaneGeometry(0.525, 0.793),
          shade.material,
          w.position.x,
          0.017,
          w.position.z,
        )
        contact.rotation.x = -Math.PI / 2
        contact.castShadow = false
        this.shadows.push(contact)
      }
  }
  update(v: State, dt: number, first = false, lights = true) {
    this.root.position.set(v.x, v.y + 0.004, v.z)
    this.root.rotation.set(v.pitch, -v.a, 0, 'YXZ')
    this.shell.rotation.z = v.roll
    // Project the soft contact shadow onto the same bank and ruts as the tyres.
    // A flat decal at chassis height would disappear halfway over a crest.
    const grid = this.shade.geometry.attributes.position
    const center = this.course.project(v.x, v.z, v.s)
    const theta = v.a - center.a,
      cs = Math.cos(theta),
      sn = Math.sin(theta)
    const slope = Math.sin(v.pitch),
      up = Math.cos(v.pitch)
    for (let i = 0; i < grid.count; i++) {
      const x = grid.getX(i),
        forward = grid.getY(i)
      const y = this.course.height(center.s + forward * cs - x * sn, center.side + forward * sn + x * cs)
      grid.setZ(i, (y - v.y - forward * slope) / up)
    }
    grid.needsUpdate = true
    this.shade.visible = v.y - center.y < 0.6
    this.steering.rotation.z = -v.steer * 6.1
    this.body.visible = !first
    this.glass.visible = !first
    this.cabin.visible = first
    this.led.color.set(lights && v.lamps < 1 ? '#fff7d6' : '#82929b')
    this.tail.color.set(v.ax < -2 ? '#ff4628' : '#ba101b')
    const corners = [v.dentFL, v.dentFR, v.dentRL, v.dentRR]
    this.wheels.forEach((o, i) => {
      o.rotation.set(0, i < 2 ? -v.steer : 0, 0, 'YXZ')
      const bent = i === v.bentWheel
      if (bent) {
        const side = i % 2 ? 1 : -1
        o.rotateZ(side * clamp(v.axle - 0.16, 0, 1) * 0.36)
        o.rotation.y += side * v.axle * 0.097
      }
      const setback = clamp((corners[i] - 0.27) * 0.17 + (bent ? v.axle * 0.059 : 0), 0, 0.24)
      o.position.z = (i < 2 ? -1 : 1) * (1.275 - setback)
      const flat = v.tyre > 1 && bent
      this.spin[i] = (this.spin[i] - dt * v.omega[i]) % (Math.PI * 2)
      o.rotateX(this.spin[i])
      o.scale.set(1, flat ? 0.82 : 1, flat ? 0.82 : 1)
      o.position.y = 0.346 + v.wheels[i] - (flat ? 0.062 : 0)
      const shadow = this.shadows[i]
      if (shadow) {
        shadow.position.z = o.position.z
        shadow.position.y = v.wheels[i] + 0.031
        shadow.visible = v.load[i] > 0.02
      }
    })
    const rear = Math.max(v.dentRL, v.dentRR)
    this.wing.visible = rear < 0.94
    this.wing.rotation.z = 0.125 * (v.dentRL - v.dentRR)
    this.wing.rotation.x = 0.043 * rear
    this.wing.position.z = -0.081 * rear
    this.deformation.update(v)
    if (first) {
      this.windshield?.update(dt, !tunnel(this.course.id, v.s))
      this.pendant.rotation.z += (-v.ay * 0.034 - this.pendant.rotation.z) * (1 - Math.exp(-dt * 5))
      this.pendant.rotation.x += (v.ax * 0.04 - this.pendant.rotation.x) * (1 - Math.exp(-dt * 6))
      if (this.route && (this.noteTime -= dt) <= 0) {
        this.noteTime = 0.1
        paceNotes(this.route.image.getContext('2d')!, v, this.course)
        this.route.needsUpdate = true
      }
      if ((this.dashTime -= dt) <= 0) {
        this.dashTime = 0.041
        cluster(this.dash.image.getContext('2d')!, v)
        trip(this.trip.image.getContext('2d')!, v, this.course)
        this.dash.needsUpdate = this.trip.needsUpdate = true
      }
    }
  }
}
