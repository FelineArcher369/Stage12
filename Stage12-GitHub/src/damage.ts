import * as T from 'three'
import { clamp, mix, random } from './course'
import type { State } from './sim'

const fall = (v: number) => Math.exp(-v * v)
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
// Corner and door damage vary per impact. Each vertex's response to one
// unit of either is fixed by its position on the original body. Precompute
// those displacements so a pileup only needs two weighted sums per vertex.
function dentWeights(base: Float32Array) {
  const weights = new Float32Array(base.length * 3)
  for (let i = 0, j = 0; i < base.length; i += 3, j += 9) {
    const x = base[i],
      y = base[i + 1],
      z = base[i + 2],
      end = Math.abs(z)
    // Hood and hatch hinge at the cabin. Leave the frame rails mostly rigid
    // and buckle the sheet metal between them along two narrow ridges.
    const door = fall((z + 0.08) / 0.72) * smooth(0.49, 0.89, Math.abs(x))
    const line = end - 1.46 - 0.12 * Math.abs(x - 0.24) - 0.052 * x
    const rib = Math.max(0, 1 - Math.abs(line) / 0.233)
    const pleat = Math.max(0, 1 - Math.abs(line - 0.17 + x * 0.085) / 0.105)
    const lid =
      smooth(0.65, 0.858, y) * (1 - smooth(1.04, 1.22, y)) * (1 - smooth(0.74, 1.04, Math.abs(x)))
    const compress = smooth(1.01, 2.12, end) * (1 - smooth(1.07, 1.36, y))
    const corner = smooth(0.5, 0.9, Math.abs(x))
    const beam = fall((y - 0.43) / 0.16)
    const seam = Math.abs(y - 0.56 - 0.055 * z)
    const pinch = fall((y - 0.57 - 0.065 * z) / 0.257) + 0.34 * Math.max(0, 1 - seam / 0.075)
    const crush = compress * ((z > 0 ? 0.296 : 0.334) + 0.035 * beam + 0.026 * corner)
    const lip = smooth(0.48, 0.22, y) * compress
    const scuff = 0.52 + 0.28 * Math.sin(y * 78 + x * 2 + z * 5)
    weights[j] = smooth(-0.74, 0.74, x)
    weights[j + 1] = x * compress * (0.047 * beam - 0.068 * lid) + x * 0.042 * lip
    weights[j + 2] =
      lid * ((z > 0 ? 0.107 : 0.185) * rib - 0.045 * pleat + 0.057 * compress) -
      lip * (0.062 + 0.043 * corner) -
      0.035 * corner * compress
    weights[j + 3] = -Math.sign(z) * crush
    weights[j + 4] = -Math.sign(x) * door * (0.163 * pinch + 0.024)
    weights[j + 5] = -door * (0.026 + 0.036 * pinch)
    weights[j + 6] = -door * 0.061 * pinch
    weights[j + 7] = (compress * (0.52 + 0.46 * beam) + 0.31 * lid * rib) * scuff
    weights[j + 8] = door * scuff * pinch
  }
  return weights
}

function deform(
  out: Float32Array,
  base: Float32Array,
  w: Float32Array,
  v: State,
  count: number,
  color?: Float32Array,
  lens = false,
) {
  for (let i = 0, j = 0; i < count * 3; i += 3, j += 9) {
    const zone = base[i + 2] > 0 ? mix(v.dentRL, v.dentRR, w[j]) : mix(v.dentFL, v.dentFR, w[j])
    const door = mix(v.doorL, v.doorR, w[j])
    out[i] = base[i] + zone * w[j + 1] + door * w[j + 4]
    out[i + 1] = base[i + 1] + zone * w[j + 2] + door * w[j + 5]
    out[i + 2] = base[i + 2] + zone * w[j + 3] + door * w[j + 6]
    if (color) {
      const scraped = zone * w[j + 7] + door * w[j + 8]
      const shade = lens && zone > 0.28 ? 0.045 : 1 - 0.57 * smooth(0.06, 0.58, scraped)
      color[i] = color[i + 1] = color[i + 2] = shade
    }
  }
}
type Surface = (u: number, v: number) => [number, number, number]

// Tapered strips of exposed primer and bare metal. Sample the actual stamped
// panels, then pass the marks through the same deformation as the paint.
function abrasion(surface: Surface, zone: number) {
  const rng = random(781 + zone * 131)
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  const door = zone >= 4
  const strokes = 32
  for (let i = 0; i < strokes; i++) {
    const start = door ? 0.04 + rng() * 0.35 : 0.06 + rng() * 0.59
    const length = (1 - start) * (0.29 + rng() * 0.7)
    const level = i < 4 ? 0.39 + rng() * 0.08 : 0.1 + rng() * 0.78
    const tilt = (rng() - 0.45) * 0.12
    const w = 0.0025 + 0.019 * rng() ** 3
    const c = new T.Color(i % 5 === 1 ? 0xced1c9 : i % 3 === 1 ? 0x797a78 : 0x29292a)
    for (let j = 0; j <= 8; j++) {
      const t = j / 8,
        u = start + length * t,
        v = level + tilt * t + (rng() - 0.5) * 0.012
      const h = w * Math.sin(t * Math.PI) * (0.36 + rng())
      const n = positions.length / 3
      positions.push(...surface(u, v - h), ...surface(u, v + h))
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b)
      if (j) indices.push(n - 2, n - 1, n, n, n - 1, n + 1)
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setIndex(indices)
  const mesh = new T.Mesh(
    g,
    new T.MeshBasicMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  )
  mesh.visible = false
  return {
    mesh,
    zone,
    strokes,
    base: new Float32Array(positions),
    weights: dentWeights(new Float32Array(positions)),
  }
}
export class Crumple {
  private marks: ReturnType<typeof abrasion>[] = []
  mark(surface: Surface, zone: number) {
    const mark = abrasion(surface, zone)
    this.marks.push(mark)
    this.shell.add(mark.mesh)
  }
  private cracks: { mesh: T.LineSegments; zone: number; base: Float32Array; weights: Float32Array }[] =
    []
  crack(surface: Surface, zone: number) {
    const mesh = fracture(surface, zone)
    const base = new Float32Array(mesh.geometry.attributes.position.array)
    this.cracks.push({ mesh, zone, base, weights: dentWeights(base) })
    this.shell.add(mesh)
  }
  private panels: {
    geometry: T.BufferGeometry
    positions: Float32Array
    normals: Float32Array
    weights: Float32Array
    material: T.Material
  }[] = []
  private last = ''
  constructor(
    private shell: T.Group,
    private tail: T.Material,
    private lamps: T.Material,
    private glass: T.Material,
  ) {}

  prepare(root: T.Group) {
    // Compile the painted version on the grid so the first crash does not
    // rebuild shaders. Keep shared cockpit and wheel materials independent.
    const shared = new Set<T.Material>()
    root.traverse((o) => {
      if (o instanceof T.Mesh && o.parent !== this.shell) shared.add(o.material)
    })
    for (const o of this.shell.children) {
      if (!(o instanceof T.Mesh)) continue
      const geometry = o.geometry as T.BufferGeometry
      const { position, normal } = geometry.attributes
      const positions = new Float32Array(position.array)
      const color = new Float32Array(positions.length).fill(1)
      geometry.setAttribute('color', new T.BufferAttribute(color, 3))
      if (shared.has(o.material)) o.material = o.material.clone()
      o.material.vertexColors = true
      this.panels.push({
        geometry,
        positions,
        normals: new Float32Array(normal.array),
        weights: dentWeights(positions),
        material: o.material,
      })
    }
  }

  update(v: State) {
    if (!v.body && !this.last) return
    const zones = [v.dentFL, v.dentFR, v.dentRL, v.dentRR, v.doorL, v.doorR]
    const signature = zones.map((n) => Math.round(n * 64)).join(',')
    if (v.body && this.last === signature) return
    this.last = v.body ? signature : ''
    for (const { mesh, zone, base, weights } of this.cracks) {
      mesh.visible = zones[zone] > (zone < 4 ? 0.38 : 0.46)
      if (!mesh.visible) continue
      const attr = mesh.geometry.attributes.position
      deform(attr.array as Float32Array, base, weights, v, attr.count)
      attr.needsUpdate = true
    }
    for (const { mesh, zone, base, weights, strokes } of this.marks) {
      const wear = zones[zone]
      mesh.visible = wear > 0.012
      if (!mesh.visible) continue
      const g = mesh.geometry
      const count = Math.min(strokes, 3 + Math.ceil(strokes * Math.sqrt(wear)))
      g.setDrawRange(0, count * 48)
      const attr = g.attributes.position
      deform(attr.array as Float32Array, base, weights, v, count * 18)
      attr.needsUpdate = true
    }
    for (const { geometry: g, positions: base, weights: w, normals, material } of this.panels) {
      const { position: p, color, normal } = g.attributes
      const lens = material === this.lamps || material === this.tail
      if (!v.body) {
        p.array.set(base)
        normal.array.set(normals)
        color.array.fill(1)
        normal.needsUpdate = true
      } else {
        deform(p.array as Float32Array, base, w, v, p.count, color.array as Float32Array, lens)
        if (material !== this.glass) g.computeVertexNormals()
      }
      p.needsUpdate = true
      color.needsUpdate = true
    }
  }
}

// The windscreen, rear glass and door panes fracture independently.
function fracture(surface: Surface, zone: number) {
  const rng = random(341 + 17 * zone)
  const points: number[] = []
  const at = (x: number, y: number) => surface(clamp(x, -0.824, 0.824), clamp(y, 0, 1))
  const center = zone >= 4 ? 0 : 0.388 * (zone % 2 ? 1 : -1)
  const level = zone >= 4 ? 0.39 : zone >= 2 ? 0.62 : 0.34
  const ring: [number, number][] = []
  for (let i = 0; i < 13; i++) {
    let x = center,
      y = level,
      angle = (i * Math.PI * 2) / 13 + rng() * 0.22
    const len = 0.09 + rng() ** 2 * 0.39
    ring.push([Math.cos(angle) * (0.85 + rng() * 0.31), Math.sin(angle) * (0.78 + rng() * 0.45)])
    for (let j = 0; j < 7; j++) {
      const a = at(x, y)
      x += (len * Math.cos(angle)) / 7
      y += (len * Math.sin(angle) * 1.71) / 7
      angle += rng() * 0.72 - 0.36
      points.push(...a, ...at(x, y))
      if (rng() > 0.63)
        points.push(...at(x, y), ...at(x + 0.043 * Math.cos(angle + 1), y + 0.065 * Math.sin(angle + 1)))
    }
  }
  for (const radius of [0.022, 0.044, 0.071, 0.114]) {
    for (let i = 0; i < ring.length; i++) {
      if (rng() < radius * 6) continue
      const pt = ([dx, dy]: [number, number]) => at(center + radius * dx, level + radius * 1.7 * dy)
      points.push(...pt(ring[i]), ...pt(ring[(i + 1) % ring.length]))
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  const material = new T.LineBasicMaterial({
    color: 0xddf6fc,
    transparent: true,
    opacity: 0.43,
    depthWrite: false,
  })
  const cracks = new T.LineSegments(geo, material)
  cracks.visible = false
  return cracks
}
