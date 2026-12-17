import * as T from 'three'
import { bridge, clamp, Course, mix, groundAnchor, random, type P } from './course'
const ease = (a: number, b: number, x: number) => {
  const u = clamp((x - a) / (b - a), 0, 1)
  return u * u * (3 - 2 * u)
}
const { sin, cos } = Math
// Follow the road normal up to the verge. From there each row runs due east/west.
// The stages progress south to north, so the far hills never fold across a hairpin.
export function ground(course: Course, p: P, side: number, d: number) {
  const near = Math.min(d, 8)
  const q = groundAnchor(p, side * d)
  const u = near - p.w,
    s = p.s,
    x = q.x,
    z = q.z
  const out = Math.max(0, d - 8),
    w = u + out * Math.max(0.42, cos(p.a))
  const lip = course.relief(s, side * near)
  const edge = lip * (1 - ease(0, 3, out))
  const ravine = ease(0, 9, Math.min(s - 903, 1049 - s)) + ease(0, 9, Math.min(s - 2735, 2857 - s))
  if (course.id === 0) q.y += edge - 0.009
  else if (course.id === 2 && side === 1) {
    const beach = mix(
      p.y + edge - 0.009,
      -9.7,
      ease(3, 24 + 4.1 * sin(0.034 * z) + 1.13 * cos(0.111 * z), w),
    )
    q.y = beach + 0.14 * ease(1, 6, w) * sin(z * 0.28 + x * 0.09) * sin(x * 0.56 + z * 0.17)
  } else {
    const pine = course.id === 1
    const meadows =
      sin(0.032 * z + 0.016 * x) + 0.53 * cos(0.063 * x - 0.028 * z) + 0.19 * sin(0.19 * x + 0.13 * z)
    const hills =
      sin(x * 0.029 + z * 0.016) + 0.66 * cos(z * 0.036 - x * 0.011) + 0.28 * sin(0.098 * x + 0.057 * z)
    const lift = pine ? (side === 1 ? 0.3 : 0.065) : 0.48
    const shoulder = (pine ? 0.23 : 0.12) * meadows * ease(0.65, 4, w)
    // Grade a shallow shelf under the stilt village before the inland hill rises.
    const village = pine ? 0 : ease(-0.34, 0.04, cos(s / 95))
    const rise = ease(pine ? 1.2 : 9 + village * 9, pine ? 10 : 22 + village * 11, w)
    const contour =
      rise * (lift + 0.16 * meadows) * (20 * Math.tanh(w / 20)) +
      ease(13 + 8 * village, 80, w) * (11 + 6.6 * hills)
    q.y += edge - 0.009 + shoulder + contour + ease(51, 145, w) * (22 + 14 * sin(z * 0.022 + x * 0.012))
    if (pine) q.y -= ravine * ease(0.1, 4, w) * 10 * (1 - ease(9, 60, w))
  }
  const margin = d - p.w
  if (margin < 7) q.y = mix(course.height(s, d * side), q.y, ease(3.6, 7, margin))
  return q
}
export function landscape(
  g: T.Group,
  c: Course,
  start: number,
  end: number,
  earth: T.Material,
  grass: T.Material,
  wash?: T.Material,
) {
  const rnd = random(22731 + start),
    pine = c.id === 1,
    city = c.id === 0
  const pos: number[] = [],
    rgb: number[] = [],
    uv: number[] = [],
    idx: number[] = []
  const swell: number[] = [],
    oceanUV: number[] = [],
    quads: number[] = []
  const blades: number[] = [],
    tint: number[] = [],
    norm: number[] = []
  for (const k of [-1, 1]) {
    const span = city
      ? [8, 14, 32, 80]
      : [
          8, 9.5, 11, 13, 15, 17, 19, 21, 24, 27, 30, 33, 36, 39, 43, 47, 51, 55, 59, 63, 68, 73, 78, 84,
          91, 98, 106, 115, 126, 138, 153, 173, 210, 274,
        ]
    for (let s = start; s <= end; s++) {
      const p = c.at(s),
        ds = [
          p.w,
          p.w + 0.23,
          p.w + 0.49,
          p.w + 0.77,
          p.w + 1.01,
          p.w + 1.28,
          p.w + 1.63,
          p.w + 2.16,
          p.w + 2.85,
          p.w + 3.52,
          ...span,
        ]
      const n = ds.length
      for (let j = 0; j < n; j++) {
        const d = ds[j],
          q = ground(c, p, k, d),
          i = pos.length / 3
        pos.push(q.x, q.y, q.z)
        if (city) uv.push((d - p.w) / 8, s / 8)
        else uv.push(q.x * 0.136, -q.z * 0.136)
        // Intersect the rendered beach with sea level. This keeps the foam tight
        // to the actual beach even where the ground or road turns sharply.
        if (wash && k > 0 && j > 0 && q.y <= -8.85 && pos[3 * i - 2] > -8.85) {
          const f = (-8.85 - pos[3 * i - 2]) / (q.y - pos[3 * i - 2])
          const x = mix(pos[3 * i - 3], q.x, f),
            z = mix(pos[3 * i - 1], q.z, f)
          const m = swell.length / 3
          swell.push(
            x - 0.45,
            -8.816,
            z,
            x + 3.64 + 1.26 * sin(z * 0.61) + 0.79 * cos(z * 1.33),
            -8.816,
            z,
          )
          oceanUV.push(z * 0.09, 0, z * 0.09, 1)
          if (m > 0) quads.push(m - 2, m - 1, m, m, m - 1, m + 1)
        }
        const moss = ease(0.1, 1.55, d - p.w + 0.26 * sin(s * 1.1))
        const v =
          0.5 +
          0.25 * sin(q.x * 0.44 + q.z * 0.19) +
          0.18 * cos(q.x * 0.64 - q.z * 0.35) +
          0.07 * sin(q.z * 1.17)
        if (pine)
          rgb.push(
            mix(1, 0.465 + 0.24 * v, moss),
            mix(0.86, 0.5 + 0.28 * v, moss),
            mix(0.73, 0.355 + 0.18 * v, moss),
          )
        else if (!city && k < 0) {
          const scrub = ease(6, 20, d + v * 4)
          rgb.push(1 - 0.68 * scrub, 1 - (0.61 - 0.18 * v) * scrub, 1 - 0.81 * scrub)
        } else if (city)
          rgb.push(...(j < 3 ? [0.72, 0.71, 0.68] : j === 3 ? [1.47, 1.52, 1.62] : [1.12, 1.16, 1.26]))
        else {
          const wet = 1 - 0.42 * (1 - ease(-8.9, -8.05, q.y))
          rgb.push(wet, wet, wet)
        }
        if (j && s > start) {
          if (k > 0) idx.push(i - n - 1, i - n, i - 1, i - 1, i - n, i)
          else idx.push(i - n, i - n - 1, i - 1, i - n, i - 1, i)
        }
        // Sample the actual verge triangles. The roots stay in soil even on a cambered crest.
        if (pine && s > start && !bridge(1, s) && !bridge(1, s - 1) && j >= 4 && j <= 7) {
          const density = 0.57 + 0.24 * cos(s * 0.21 + k) + 0.16 * sin(s * 0.57)
          const bladesPerRow = Math.floor((j === 5 ? 25 : 14) * density)
          for (let b = 0; b < bladesPerRow; b++) {
            let u = rnd(),
              v = rnd()
            const upper = u + v > 1
            if (upper) {
              u = 1 - u
              v = 1 - v
            }
            const interp = (axis: number) =>
              pos[(upper ? i : i - n - 1) * 3 + axis] * (1 - u - v) +
              pos[(i - 1) * 3 + axis] * u +
              pos[(i - n) * 3 + axis] * v
            const x = interp(0),
              y = interp(1) - 0.018,
              z = interp(2)
            const h = 0.045 + (0.066 + 0.15 * rnd()) * density,
              angle = rnd() * 6.283
            const dx = 0.019 * sin(angle),
              dz = 0.019 * cos(angle)
            blades.push(
              x - dx,
              y,
              z - dz,
              x + dx,
              y,
              z + dz,
              x + h * (rnd() - 0.38),
              y + h,
              z + h * (rnd() - 0.5),
            )
            const l = 0.48 + rnd() * 0.37
            tint.push(0.061, 0.071, 0.031, 0.061, 0.071, 0.031, 0.24 * l, 0.24 * l, 0.084 * l)
            norm.push(0, 1, 0, 0, 1, 0, 0, 1, 0)
          }
        }
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  const mesh = new T.Mesh(geo, earth)
  mesh.receiveShadow = true
  g.add(mesh)
  if (wash && swell.length) {
    const edge = new T.BufferGeometry()
    edge.setAttribute('position', new T.Float32BufferAttribute(swell, 3))
    edge.setAttribute('uv', new T.Float32BufferAttribute(oceanUV, 2))
    edge.setIndex(quads)
    g.add(new T.Mesh(edge, wash))
  }
  if (blades.length) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(blades, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(tint, 3))
    geo.setAttribute('normal', new T.Float32BufferAttribute(norm, 3))
    const verge = new T.Mesh(geo, grass)
    verge.layers.set(1) // Too small to resolve in a door mirror.
    verge.receiveShadow = true
    g.add(verge)
  }
}
