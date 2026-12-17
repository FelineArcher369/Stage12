export const stages = [
  {
    name: 'Midnight District',
    region: 'City',
    surface: 'Tarmac',
    targets: [119, 146, 192],
    length: 3552,
  },
  {
    name: 'Blackwood Pass',
    region: 'Forest',
    surface: 'Gravel',
    targets: [146, 183, 225],
    length: 3744,
  },
  { name: 'Pacific Run', region: 'Beach', surface: 'Mixed', targets: [132, 164, 205], length: 3872 },
]
export const clamp = (x: number, l: number, h: number) => Math.max(l, Math.min(h, x))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return (seed >>> 0) / 4294967296
  }
}
export type P = { x: number; y: number; z: number; a: number; w: number; s: number }
export type Turn = { start: number; end: number; angle: number; grade: number; extra: string }
export type Wall = P & { len: number; side: number }
export const surface = (id: number, s: number) =>
  id === 1
    ? 'gravel'
    : id === 2 && ((s > 810 && s < 1450) || (s > 2750 && s < 3270))
      ? 'sand'
      : 'asphalt'
export const tunnel = (id: number, s: number) => id === 0 && s >= 1088 && s <= 1440
export const bridge = (id: number, s: number) =>
  id === 1 && ((s >= 912 && s <= 1040) || (s >= 2744 && s <= 2848))
export const offset = (p: P, d: number) => ({
  ...p,
  x: p.x + Math.cos(p.a) * d,
  z: p.z + Math.sin(p.a) * d,
})
// Beyond 8 m the terrain rows run east/west. Use this transform for
// both rendered rocks and their colliders on the outside of a hairpin.
export function groundAnchor(p: P, d: number) {
  const near = clamp(d, -8, 8)
  const q = offset(p, near)
  q.x += d - near
  return q
}
export type Structure = {
  kind: 'shop' | 'deck' | 'outcrop' | 'fir'
  s: number
  x: number
  z: number
  a: number
  d: number
  width: number
  depth: number
  height: number
  variant: number
}

// Each instruction gives a straight, the next absolute heading and the bend length.
const routes = [
  [
    [176, 40, 88],
    [92, -65, 52],
    [99, 48, 53],
    [120, 0, 46],
    [68, -62, 82],
    [95, 61, 53],
    [80, 6, 66],
    [68, -26, 110],
    [44, 14, 90],
    [180, 66, 60],
    [58, -74, 56],
    [130, -6, 75],
    [110, 40, 82],
    [118, -26, 105],
    [60, -64, 48],
    [53, 68, 60],
    [75, 0, 58],
    [90, -42, 84],
    [92, 36, 78],
    [110, -15, 88],
    [100, 0, 60],
  ],
  [
    [156, -38, 102],
    [46, 35, 114],
    [58, 62, 68],
    [54, -72, 62],
    [120, 18, 114],
    [70, -20, 108],
    [94, 45, 98],
    [64, -36, 120],
    [88, -70, 82],
    [66, 77, 56],
    [80, 0, 124],
    [70, -52, 102],
    [101, 70, 64],
    [45, 30, 70],
    [66, -55, 106],
    [138, 10, 116],
    [32, 65, 100],
    [77, -74, 56],
    [50, -18, 92],
    [30, 48, 110],
    [60, -14, 122],
    [38, 0, 60],
  ],
  [
    [210, 51, 142],
    [42, -29, 116],
    [40, 18, 104],
    [60, -45, 104],
    [58, -65, 76],
    [95, 54, 57],
    [66, -20, 82],
    [88, 60, 122],
    [72, -72, 56],
    [82, 0, 144],
    [84, 45, 95],
    [80, 15, 92],
    [52, -56, 96],
    [109, 70, 68],
    [78, -9, 125],
    [86, -64, 104],
    [101, 70, 59],
    [68, 23, 85],
    [56, -48, 108],
    [86, 10, 145],
    [38, 0, 76],
  ],
]
// [entry, exit, full road width, roughness]. The approaches taper over 28 metres.
const sectors = [
  [
    [254, 392, 3.86, 0.25],
    [804, 924, 4.28, 0.55],
    [1590, 1758, 3.72, 0.32],
    [2450, 2660, 4.18, 0.74],
    [3040, 3150, 3.91, 0.44],
  ],
  [
    [528, 619, 3.62, 1],
    [895, 1050, 3.5, 0.27],
    [1440, 1632, 3.57, 0.82],
    [1985, 2170, 3.75, 0.92],
    [2720, 2850, 3.44, 0.32],
    [3170, 3320, 3.66, 1],
  ],
  [
    [646, 746, 3.84, 0.45],
    [949, 1170, 3.52, 0.96],
    [1565, 1695, 3.74, 0.44],
    [2130, 2290, 3.92, 0.58],
    [2760, 2970, 3.68, 1],
    [3340, 3460, 3.8, 0.3],
  ],
]
function ramp(t: number) {
  t = clamp(t, 0, 1)
  return t * t * (3 - 2 * t)
}
export function section(id: number, s: number) {
  for (const [start, end, width, rough] of sectors[id]) {
    if (s < start - 28) break
    if (s > end + 28) continue
    const strength = ramp(Math.min(s - start + 28, end + 28 - s) / 28)
    return { strength, width, rough: strength * rough }
  }
  return { strength: 0, width: 0, rough: 0 }
}
export type Conditions = { rain?: number; grip?: number; damage?: number }
export function conditions(value?: Conditions) {
  const option = (v: number | undefined, low: number, high: number, fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.round(clamp(v, low, high)) : fallback
  return {
    rain: option(value?.rain, 0, 100, 0),
    grip: option(value?.grip, 70, 120, 100),
    damage: option(value?.damage, 50, 150, 100),
  }
}
type Feature = 'rock' | 'pine' | 'palm' | 'post' | 'lamp' | 'oak'
export type Roadside = { s: number; d: number; radius: number; kind: Feature; x: number; z: number }
export class Course {
  obstacles: Roadside[] = []
  rain: number
  grip: number
  damage: number
  path: P[] = []
  turns: Turn[] = []
  walls: Wall[] = []
  structures: Structure[] = []
  gates: number[] = []
  length: number
  constructor(
    public id: number,
    config?: Conditions,
  ) {
    const weather = conditions(config)
    this.rain = weather.rain / 100
    this.grip = weather.grip / 100
    this.damage = weather.damage / 100
    this.length = stages[id].length
    let s = 0,
      last = 0
    for (const [gap, target, len] of routes[id]) {
      s += gap
      if (s + len > this.length - 65) break
      const angle = target - last,
        r = len / Math.abs((angle * Math.PI) / 180)
      const extra =
        Math.abs(angle) >= 123
          ? 'Hairpin'
          : section(id, s + len * 0.5).strength > 0.66
            ? 'Narrows'
            : tunnel(id, s)
              ? 'Tunnel'
              : bridge(id, s)
                ? 'Bridge'
                : id === 1 && Math.abs(s - 1700) < 90
                  ? 'Crest'
                  : ''
      this.turns.push({
        start: s,
        end: s + len,
        angle,
        grade: r < 40 ? 1 : r < 52 ? 2 : r < 72 ? 3 : r < 94 ? 4 : r < 135 ? 5 : 6,
        extra,
      })
      s += len
      last = target
    }
    let x = 0,
      z = 64
    for (let s = -64; s <= this.length + 160; s += 4) {
      let a = 0
      for (const t of this.turns) {
        const u = clamp((s + 2 - t.start) / (t.end - t.start), 0, 1)
        a += (t.angle * (u - 0.07 * Math.sin(2 * Math.PI * u)) * Math.PI) / 180
      }
      const h = Math.max(0, s)
      const y =
        id === 0
          ? 1.5 * Math.sin(h / 114)
          : id === 1
            ? 14 * Math.sin(h / 195) +
              5 * Math.sin(h / 67) +
              1.4 * Math.sin(h / 29) +
              [732, 1730, 2632, 3400].reduce((v, k) => v + 2.15 * Math.exp(-(((h - k) / 11) ** 2)), 0)
            : 5 * Math.sin(h / 165) + 2 * Math.sin(h / 56)
      // Two-car start, tight apexes and short natural passing opportunities.
      const corner = this.turns.find((t) => s >= t.start && s <= t.end)
      const apex = corner ? Math.sin((Math.PI * (s - corner.start)) / (corner.end - corner.start)) : 0
      const nominal = id === 0 ? 3.36 : id === 1 ? 2.95 : 3.12
      const normal = mix(
        3.95,
        nominal +
          0.22 * Math.cos(s / 79) -
          apex * 0.23 +
          0.075 * Math.sin(s * 0.43) +
          0.062 * Math.sin(s * 0.157),
        clamp((s - 6) / 80, 0, 1),
      )
      const sector = section(id, s)
      // Ease the inside of tight bends and leave occasional usable passing pockets.
      const width = Math.max(sector.width + 0.14, 3.95 + 0.16 * Math.sin(s / 57))
      const w =
        mix(normal, width / 2 + 0.063 * Math.sin(s * 0.38) + 0.15 * apex, sector.strength) +
        0.18 * ramp((s - 30) / 60) * Math.max(0, Math.sin(s / 58)) ** 5
      this.path.push({ x, y, z, a, w, s })
      x += 4 * Math.sin(a)
      z -= 4 * Math.cos(a)
    }
    for (let s = -64; s < this.length + 144; s += 4) {
      if (!tunnel(id, s + 2) && !bridge(id, s + 2)) continue
      for (const side of [-1, 1]) {
        const p0 = this.edge(s, side),
          p1 = this.edge(s + 4, side),
          dx = p1.x - p0.x,
          dz = p1.z - p0.z
        this.walls.push({
          ...this.at(s + 2),
          x: (p0.x + p1.x) / 2,
          z: (p0.z + p1.z) / 2,
          a: Math.atan2(dx, -dz),
          side,
          len: Math.hypot(dx, dz) + 0.045,
        })
      }
    }
    for (let i = 1; i <= 8; i++) this.gates.push(Math.round((this.length * i) / 8))
    const rng = random(221 + id)
    const place = (s: number, k: number, margin: number, kind: Feature, radius: number) => {
      const p = this.at(s),
        d = k * (p.w + margin),
        q = offset(p, d)
      this.obstacles.push({ s, d, kind, radius, x: q.x, z: q.z })
    }
    for (const s of [0, ...this.gates]) for (const k of [-1, 1]) place(s, k, 1.12, 'post', 0.21)
    for (let s = -48; s < this.length + 130; s += 4) {
      if (tunnel(id, s) || bridge(id, s) || this.gates.some((t) => Math.abs(t - s) < 5)) continue
      for (const k of [-1, 1]) {
        if (id === 0) {
          if (s % 32 === 0) place(s, k, 2.24, 'lamp', 0.109)
          else if (s % 16 === 0) place(s, k, 2.86, 'oak', 0.23)
        } else if (id === 1) {
          const open = Math.sin(s * 0.034 + k) > 0.72
          if (rng() < (open ? 0.08 : 0.34)) place(s + rng() * 1.7, k, 1.85 + rng() * 1.75, 'pine', 0.18)
          else if (!open && rng() < 0.19) {
            const r = 0.54 + 0.65 * rng()
            place(s, k, 1.28 + r + rng() * 1.25, 'rock', r)
          }
        } else {
          if (k < 0 && s % 56 === 0) place(s, k, 2.73, 'lamp', 0.123)
          else if (rng() < (k > 0 ? 0.126 : 0.2)) place(s, k, 2.18 + rng() * 1.36, 'palm', 0.19)
          else if (k < 0 && Math.cos(s / 95) < 0.1 && rng() < 0.13) place(s, k, 2.8, 'rock', 0.92)
        }
      }
    }
    this.placeStructures()
  }

  // Gameplay geometry has its own seed. Changing grass, quality or lighting
  // cannot move a facade or rock relative to the room's copy of the stage.
  private placeStructures() {
    const rnd = random(6813 + this.id)
    for (let s = -64; s < this.length + 144; s += 4) {
      if (tunnel(this.id, s) || bridge(this.id, s)) continue
      const p = this.at(s)
      const add = (
        kind: Structure['kind'],
        d: number,
        width: number,
        height: number,
        depth: number,
        variant = 0,
        a = p.a,
      ) => {
        const q = kind === 'shop' || kind === 'deck' ? offset(p, d) : groundAnchor(p, d)
        this.structures.push({ kind, s, x: q.x, z: q.z, a, d, width, depth, height, variant })
      }
      for (const k of [-1, 1]) {
        if (this.id === 0) {
          if (
            s % 20 === 0 &&
            !this.turns.some(
              (t) => t.grade === 1 && Math.sign(t.angle) === k && s > t.start - 13 && s < t.end + 13,
            )
          )
            add(
              'shop',
              k * (p.w + 14 + 4 * rnd()),
              17.9,
              11 + rnd() ** 2 * 78,
              17.94,
              Math.floor(4 * rnd()),
            )
          continue
        }
        const forest = this.id === 1
        const cut = forest
          ? k === 1 && Math.sin(s / 83 + 0.26) > 0.32
          : k === -1 && Math.cos(s / 95) < 0.04
        if (cut) {
          const r = 1.67 + 1.75 * rnd()
          add(
            'outcrop',
            k * (p.w + r + 4.7 + rnd() * 1.85),
            2 * r,
            1.7 + 2.1 * Math.sin(s * 0.067) ** 2 + 1.4 * rnd(),
            6 + 4.2 * rnd(),
            s % 8 === 0 ? 3 : 4,
            p.a - 0.18 * rnd(),
          )
          const w = 0.68 + 1.44 * rnd()
          add('outcrop', k * (p.w + 5 + w), 2 * w, w * 0.78, w * 2.46, 1, p.a - rnd() * 6.28)
        }
        if (forest && rnd() > (k < 0 ? 0.75 : 0.53))
          add('fir', k * (p.w + 4 + rnd() * 8), 0.31, 9 + rnd() * 10, 0.31)
        if (
          !forest &&
          k === -1 &&
          s % 36 === 0 &&
          Math.cos(s / 95) > 0.1 &&
          !this.turns.some((t) => t.grade === 1 && s > t.start - 13 && s < t.end + 13)
        ) {
          const index = Math.abs(s / 36)
          add('deck', -(p.w + 11.65 + (index % 3) * 0.56) + 0.88, 8.44, 3.66, 8.42, index)
        }
      }
    }
  }
  // Shared collision and rendering anchors for bridge parapets and tunnel walls.
  edge(s: number, side: number) {
    const p = this.at(s)
    const d =
      side *
      (p.w +
        mix(
          bridge(this.id, s) ? 0.36 : this.id === 0 ? 0.38 : 0.56,
          0.245,
          section(this.id, s).strength,
        ))
    const q = offset(p, d)
    q.y += this.relief(s, d)
    return q
  }
  at(s: number) {
    const v = clamp((s + 64) / 4, 0, this.path.length - 1.001),
      i = Math.floor(v),
      p = this.path[i],
      q = this.path[i + 1],
      t = v - i
    return {
      x: mix(p.x, q.x, t),
      y: mix(p.y, q.y, t),
      z: mix(p.z, q.z, t),
      w: mix(p.w, q.w, t),
      a: mix(p.a, q.a, t),
      s,
    }
  }
  // Shared height field for the visible road and individual tire contacts.
  relief(s: number, d: number) {
    if (s < 4) return 0
    const dirt = surface(this.id, s) !== 'asphalt'
    const rough = section(this.id, s).rough
    const blend = ramp((s - 4) / 38)
    // Smooth stretches alternate with broken tarmac, washed-out gravel and deeper twin ruts.
    const broken = Math.min(1, rough + Math.max(0, Math.sin(s * 0.015 - 0.65)) ** 2 * 0.31)
    const intensity = (bridge(this.id, s) ? 0.09 : dirt ? 0.13 : 0.02) + broken * (dirt ? 1.27 : 0.78)
    const wear = Math.max(0, Math.sin(s * 0.031 + 1) + 0.24 * Math.sin(s * 0.089))
    const curve = this.turns.find((t) => s >= t.start && s <= t.end)
    const camber = curve
      ? Math.sin((Math.PI * (s - curve.start)) / (curve.end - curve.start)) *
        Math.sign(curve.angle) *
        0.047
      : 0
    const bank = (0.022 * Math.sin(s / 43) + 0.016 * Math.sin(s / 20) - camber) * d
    const ruts = Math.abs(d - 0.19 * Math.sin(s * 0.121)) - 0.88
    const rutDepth = (0.016 + 0.044 * wear) * Math.exp((-ruts * ruts) / 0.13)
    const wash = wear * (0.026 * Math.sin(s * 0.89 + d * 1.82) + 0.012 * Math.sin(s * 1.73 - d * 1.4))
    const undulation = 0.17 * Math.sin(s * 0.153) + 0.068 * Math.cos(s * 0.307 + d * 0.84)
    const dip = Math.exp(-((((s % 263) - 88) / 4.7) ** 2)) * 0.21 * (1 + 0.45 * Math.sin(d * 1.75))
    const loose = dirt
      ? rough * (0.018 * Math.sin(s * 1.54) * Math.sin(2.8 * d) + 0.028 * Math.sin(3.7 * d + s * 0.43))
      : 0
    return (
      blend *
      (bank + intensity * (wash - rutDepth + undulation - dip) + loose - 0.004 * d * d) *
      clamp((9 - Math.abs(d)) / 4, 0, 1)
    )
  }
  height(s: number, d: number) {
    const p = this.at(s)
    if (Math.abs(d) <= p.w || bridge(this.id, s) || tunnel(this.id, s)) return p.y + this.relief(s, d)
    // The drained edge, gutter and bank are driven by the same cross section as the mesh.
    const q = Math.abs(d) - p.w
    const h = p.y + this.relief(s, Math.sign(d) * p.w)
    if (this.id === 0) return h + 0.105 * ramp((q - 0.49) / 0.26) + 0.009 * Math.sin(s * 2.11)
    const forest = this.id === 1
    const shoulder = 0.043 * Math.sin(s * 0.574 + d * 2.9) + 0.029 * Math.cos(s * 1.37 - d * 3.74)
    const trough = -(forest ? 0.246 : 0.1) * Math.exp(-(((q - 1.29) / 0.61) ** 2))
    const rise = forest
      ? 0.27 + 0.154 * Math.sin(s * 0.032 + Math.sign(d) * 2.42)
      : d > 0
        ? -0.14
        : 0.126
    return h + ramp(q / 0.56) * (trough + shoulder + Math.max(0, q - 1.45) * rise)
  }
  project(x: number, z: number, s: number) {
    const k = Math.round((s + 64) / 4)
    let min = Infinity,
      along = s
    for (let i = Math.max(0, k - 8); i <= Math.min(this.path.length - 2, k + 8); i++) {
      const p = this.path[i],
        q = this.path[i + 1],
        dx = q.x - p.x,
        dz = q.z - p.z
      const t = clamp(((x - p.x) * dx + (z - p.z) * dz) / 16, 0, 1)
      const d = (x - p.x - dx * t) ** 2 + (z - p.z - dz * t) ** 2
      if (d < min) {
        along = p.s + t * 4
        min = d
      }
    }
    const p = this.at(along)
    return { ...p, side: (x - p.x) * Math.cos(p.a) + (z - p.z) * Math.sin(p.a) }
  }
}
export const cameras = ['free', 'cockpit', 'chase'] as const
export type Setup = Conditions & {
  stage: number
  night: boolean
  mode: 'race' | 'time'
  collisions?: boolean
  camera?: (typeof cameras)[number]
}
export type Profile = { name: string; no: number; paint: number }
export type Input = {
  throttle: number
  brake: number
  steer: number
  hand: boolean
  shift: number
  auto: boolean
}
export const idle = (): Input => ({
  throttle: 0,
  brake: 0,
  steer: 0,
  hand: false,
  shift: 0,
  auto: false,
})
export function clock(seconds: number, ms = true) {
  if (!Number.isFinite(seconds)) return '––:––.–––'
  const units = ms ? 1000 : 1
  const total = Math.round(seconds * units)
  const m = Math.floor(total / (units * 60)),
    s = (total % (units * 60)) / units
  return String(m).padStart(2, '0') + ':' + s.toFixed(ms ? 3 : 0).padStart(ms ? 6 : 2, '0')
}
