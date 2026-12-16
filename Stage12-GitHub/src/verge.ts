import * as T from 'three'
import baked from './stone.json'
import { random } from './course'
// Blender vertices are stored as millimetres to keep the Vercel bundle compact.
// Project texture coordinates along the dominant normal of each triangle.
export function rocks() {
  return baked.map(({ p, n, c, i }) => {
    const pos: number[] = [],
      normal: number[] = [],
      color: number[] = [],
      uv: number[] = []
    for (let k = 0; k < i.length; k += 3) {
      const face = i.slice(k, k + 3)
      const avg = [0, 1, 2].map((axis) => Math.abs(face.reduce((s, v) => s + n[v * 3 + axis], 0)))
      const drop = avg.indexOf(Math.max(...avg))
      for (const v of face) {
        const l = c[v] / 255
        color.push(l, l * 0.977, l * 0.91)
        for (let j = 0; j < 3; j++) {
          pos.push(p[v * 3 + j] / 1000)
          normal.push(n[v * 3 + j] / 1000)
          if (j !== drop) uv.push(p[v * 3 + j] / 1450)
        }
      }
    }
    const geo = new T.BufferGeometry()
    for (const [key, a] of Object.entries({ position: pos, normal, color, uv }))
      geo.setAttribute(key, new T.Float32BufferAttribute(a, key === 'uv' ? 2 : 3))
    return geo
  })
}
// Bracken with a curved midrib and pairs of pointed leaflets.
export function fern() {
  const pos: number[] = [],
    col: number[] = [],
    rnd = random(827)
  for (let j = 0; j < 13; j++) {
    const angle = j * 2.4,
      cs = Math.cos(angle),
      sn = Math.sin(angle)
    const h = 0.54 + rnd() * 0.6,
      w = 0.48 + rnd() * 0.63
    const point = (t: number, d: number) => {
      const r = w * t ** 1.32
      pos.push(cs * r - sn * d, h * (1.73 * t - 1.23 * t * t) - Math.abs(d) * 0.54, sn * r + cs * d)
      const f = (0.44 + 0.63 * t) * (0.83 + 0.27 * rnd())
      col.push(0.226 * f, 0.286 * f, 0.068 * f)
    }
    for (let m = 0; m < 9; m++) {
      const t = m * 0.101
      for (const k of [-1, 1]) {
        point(t, 0)
        point(t + 0.17, k * 0.161 * Math.sin((t + 0.08) * 3.19))
        point(t + 0.116, 0)
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(col, 3))
  geo.computeVertexNormals()
  return geo
}
