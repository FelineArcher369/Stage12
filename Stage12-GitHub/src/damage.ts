import * as T from 'three'
import { clamp, mix, random } from './course'
import type { State } from './sim'

const fall = (v: number) => Math.exp(-v * v)
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
// Deform the whole assembled exterior in car space. The undeformed buffers are
// retained on first contact, so a network correction can undo a predicted dent.
export class Crumple {
  private panels: {
    geometry: T.BufferGeometry
    positions: Float32Array
    normals: Float32Array
    material: T.Material
  }[] = []
  private last = ''
  constructor(
    private shell: T.Group,
    private tail: T.Material,
    private lamps: T.Material,
    private glass: T.Material,
  ) {}
  update(v: State) {
    if (!v.body && !this.last) return
    const signature = [v.dentFL, v.dentFR, v.dentRL, v.dentRR, v.doorL, v.doorR].join(',')
    if (this.last === signature) return
    this.last = v.body ? signature : ''
    if (!this.panels.length) {
      for (const o of this.shell.children) {
        if (!(o instanceof T.Mesh)) continue
        const geo = o.geometry as T.BufferGeometry
        const { position, normal } = geo.attributes
        const color = new Float32Array(position.count * 3).fill(1)
        geo.setAttribute('color', new T.BufferAttribute(color, 3))
        o.material.vertexColors = true
        o.material.needsUpdate = true
        this.panels.push({
          geometry: geo,
          positions: new Float32Array(position.array),
          normals: new Float32Array(normal.array),
          material: o.material,
        })
      }
    }
    for (const { geometry: g, positions: base, normals, material } of this.panels) {
      const { position: p, color, normal } = g.attributes
      const lens = material === this.lamps || material === this.tail
      for (let i = 0; i < p.count; i++) {
        const x = base[3 * i],
          y = base[3 * i + 1],
          z = base[3 * i + 2],
          end = Math.abs(z)
        const side = smooth(-0.79, 0.79, x),
          rear = z > 0
        const zone = rear ? mix(v.dentRL, v.dentRR, side) : mix(v.dentFL, v.dentFR, side)
        const door =
          mix(v.doorL, v.doorR, side) * fall((z + 0.08) / 0.79) * smooth(0.43, 0.93, Math.abs(x))
        // Fold along a few oblique creases. The sheet metal over the engine lifts
        // while the low bumper and lamp surrounds mostly move towards the axle.
        const crease = fall((end - 1.47 + 0.24 * x + 0.12 * x * x) / 0.16)
        const shoulder = fall((end - 1.73 - 0.2 * x) / 0.135)
        const wave =
          0.58 * Math.sin(7.2 * x + 3.8 * z) +
          0.24 * Math.sin(15 * y - 4.2 * x) +
          0.18 * Math.sin(17 * x - 5 * z)
        const upper = smooth(0.65, 0.946, y) * (1 - smooth(1.04, 1.26, y))
        const compress = zone * smooth(0.98, 2.11, end) * (1 - smooth(1.04, 1.33, y))
        const ripple = zone * upper * (crease + 0.57 * shoulder + 0.32 * fall((end - 1.57) / 0.4))
        const fold = compress * (0.024 + 0.071 * wave + 0.034 * Math.abs(x))
        const crush = compress * (rear ? 0.346 : 0.392)
        const buckle = door * (0.211 - 0.064 * wave) * fall((y - 0.68) / 0.365)
        p.setXYZ(
          i,
          x * (1 - 0.054 * compress) - Math.sign(x) * buckle + 0.37 * fold,
          y +
            ripple * (0.168 + 0.051 * wave) +
            fold * 0.63 -
            door * 0.034 -
            0.086 * compress * smooth(0.5, 0.22, y),
          z - Math.sign(z) * (crush + fold) + 0.026 * door * wave,
        )
        const scraped = (compress + door + ripple) * (0.62 + 0.31 * Math.sin(x * 52 + z * 14 + y * 78))
        const shade = lens && zone > 0.28 ? 0.045 : 1 - 0.72 * smooth(0.074, 0.56, scraped)
        color.setXYZ(i, shade, shade, shade)
      }
      if (v.body && material !== this.glass) g.computeVertexNormals()
      else {
        normal.array.set(normals)
        normal.needsUpdate = true
      }
      p.needsUpdate = true
      color.needsUpdate = true
    }
  }
}

// Glazing gets a separate brittle fracture pattern following the windshield.
export function fracture(
  surface: (u: number, t: number, h: number) => [number, number, number],
  rear: boolean,
  k: number,
) {
  const rng = random(rear ? 126 : 341 + k)
  const points: number[] = []
  const at = (x: number, y: number) =>
    surface(
      mix(rear ? 0.75 : 0.078, rear ? 0.933 : 0.268, clamp(y, 0, 1)),
      clamp(x, -0.824, 0.824),
      0.009,
    )
  const center = 0.388 * k,
    level = rear ? 0.62 : 0.34
  for (let i = 0; i < 18; i++) {
    let x = center,
      y = level,
      angle = (i * Math.PI) / 9 + rng() * 0.19
    const len = 0.064 + rng() * 0.44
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
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  const material = new T.LineBasicMaterial({
    color: 0xddf6fc,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  })
  const cracks = new T.LineSegments(geo, material)
  cracks.visible = false
  return cracks
}
