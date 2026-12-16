import * as T from 'three'
import { paintTexture } from './car'
import { random } from './course'
// A pine bough with needle clusters, drawn once and used on overlapping curved branches.
export function needles() {
  const rnd = random(299)
  return paintTexture(256, 256, (g) => {
    function stroke(x: number, y: number, a: number, b: number, w: number) {
      g.lineWidth = w
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(a, b)
      g.stroke()
    }
    g.lineCap = 'round'
    g.strokeStyle = '#bac59f'
    stroke(128, 10, 128, 255, 8)
    for (let i = 0; i < 34; i++) {
      const y = 14 + i * 6.4
      for (const k of [-1, 1]) {
        const width =
          (0.34 + 0.7 * Math.sin(Math.PI * (0.21 + (0.79 * i) / 34))) * (0.45 + 0.54 * rnd()) * 119 * k
        const h = 23 + 41 * rnd()
        const l = 128 + width
        g.strokeStyle = i % 3 ? '#b2c39e' : '#dfdfb6'
        stroke(128, y, l, y + h, 9)
        for (let j = 0; j < 20; j++) {
          const t = rnd(),
            u = 128 + t * width,
            v = y + t * h
          stroke(u, v, u + k * (rnd() * 22 - 8), v + 6 + rnd() * 23, 2 + 5 * rnd())
        }
      }
    }
  })
}
export function spruce() {
  const verts: number[] = [],
    colors: number[] = [],
    normals: number[] = [],
    uv: number[] = [],
    idx: number[] = [],
    rnd = random(107)
  for (let i = 0; i < 15; i++) {
    const y = 0.22 + i * 0.052,
      r = (0.193 - 0.0112 * i) * (0.86 + 0.31 * rnd()),
      count = 9
    for (let j = 0; j < count; j++) {
      const a = (6.283 * j) / count + i * 2.4 + 0.37 * rnd(),
        c = Math.cos(a),
        s = Math.sin(a)
      const size = r * (0.7 + 0.56 * rnd()),
        tone = 0.49 + i * 0.026 + rnd() * 0.23
      const drop = (0.7 + 0.58 * rnd()) * (0.119 - 0.004 * i)
      const lean = 0.31 * rnd() - 0.155
      for (let v = 0; v <= 3; v++)
        for (let u = 0; u < 3; u++) {
          const t = v / 3,
            w = (u - 1) * (0.18 + 0.39 * Math.sin(0.67 + t * 2))
          const rad = (t - 0.08) * size
          const h =
            y +
            (0.105 - 0.003 * i) -
            drop * Math.sin(1.89 * t) -
            Math.abs(w) * size * 0.39 +
            w * lean * size
          verts.push(c * rad + s * size * w, h, s * rad - c * size * w)
          const color = tone * (0.6 + 0.54 * t - 0.24 * Math.abs(w))
          colors.push(0.81 * color, color, 0.79 * color)
          normals.push(c * 0.6, 0.8, s * 0.6)
          uv.push(u * 0.5, 1 - t)
          const k = verts.length / 3 - 1
          if (v && u) idx.push(k - 4, k - 1, k - 3, k - 3, k - 1, k)
        }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geo.setIndex(idx)
  return geo
}
export function skyTexture(night: boolean, sea: boolean, rain = 0) {
  const rnd = random(49)
  return paintTexture(3072, 1024, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 650)
    const stops = night
      ? ['#030619', '#10162f', '#243b57', '#514953']
      : sea
        ? ['#347899', '#7cced0', '#fff3cd', '#b9b897']
        : ['#516f8f', '#9ca8ac', '#f4ddba', '#baa98b']
    ;[0, 0.49, 0.8, 1].forEach((n, i) => grad.addColorStop(n, stops[i]))
    g.fillStyle = grad
    g.fillRect(0, 0, 3072, 1024)
    if (night)
      for (let i = 0; i < 1300; i++) {
        g.fillStyle = 'rgba(245,251,255,' + rnd() + ')'
        g.fillRect(rnd() * 3072, 180 + rnd() * 320, 1.5, 1.5)
      }
    // Soft sunlit banks with a periodic mountain silhouette across the panorama seam.
    g.save()
    g.filter = 'blur(6px)'
    for (let j = 0; j < 30; j++) {
      const x = rnd() * 3072,
        y = 274 + rnd() * 167
      const cloud = g.createLinearGradient(0, y - 54, 0, y + 32)
      cloud.addColorStop(0, night ? '#141c3233' : '#fff6e15e')
      cloud.addColorStop(1, night ? '#41455a0a' : '#e9d5bb14')
      g.fillStyle = cloud
      for (const wrap of [-3072, 0, 3072]) {
        if (x + wrap < -420 || x + wrap > 3440) continue
        g.beginPath()
        for (let i = -5; i <= 5; i++) {
          const w = 45 + 24 * Math.sin(j * 4 + i * 19)
          const cy = y + 7 * Math.sin(i * 2 + j * 9)
          g.moveTo(x + wrap + 34 * i + w, cy)
          g.ellipse(
            x + wrap + 34 * i,
            cy,
            w,
            8 + (6 - Math.abs(i)) * (3 + 1.6 * Math.sin(i * 9 + j)),
            0,
            0,
            Math.PI * 2,
          )
        }
        g.fill()
      }
    }
    g.restore()
    g.save()
    if (sea) g.filter = 'blur(3px)'
    for (let i = 0; i < 3; i++) {
      const ridge = g.createLinearGradient(0, 416, 0, 529)
      ridge.addColorStop(
        0,
        night ? ['#273250', '#222942', '#1b293a'][i] : ['#9697a0', '#828990', '#60777b'][i],
      )
      ridge.addColorStop(1, night ? '#182638' : sea ? '#dedac1' : '#d4caba')
      g.fillStyle = ridge
      g.beginPath()
      g.moveTo(0, 700)
      for (let x = 0; x <= 3072; x++) {
        const a = (x * 2 * Math.PI) / 3072
        const h =
          21 * Math.sin(5 * a + i * 1.7) +
          15 * Math.sin(9 * a - i) +
          7 * Math.sin(16 * a + 4 * i) +
          3.6 * Math.sin(33 * a + i * 3) +
          1.44 * Math.sin(77 * a) +
          0.73 * Math.cos(145 * a + i)
        g.lineTo(x, (sea ? 474 : 461) + i * 16 + h * (sea ? 0.47 : 0.88))
      }
      g.lineTo(3072, 700)
      g.fill()
    }
    g.restore()
    // Blend the distant ridges into the fog colour before they reach the waterline.
    const horizon = g.createLinearGradient(0, sea ? 377 : 396, 0, sea ? 505 : 526)
    const tint = night ? '#0c1827' : sea ? '#e5debf' : '#ddd2be'
    horizon.addColorStop(0, tint + '00')
    horizon.addColorStop(0.42, tint + (sea ? '5c' : '17'))
    horizon.addColorStop(0.77, tint + (sea ? 'd8' : '78'))
    horizon.addColorStop(1, tint)
    g.fillStyle = horizon
    g.fillRect(0, 0, 3072, 1024)
    if (rain) {
      const overcast = g.createLinearGradient(0, 240, 0, 510)
      overcast.addColorStop(0, night ? '#0d111d' : '#596577')
      overcast.addColorStop(1, night ? '#1c2732' : '#95a5af')
      g.globalAlpha = rain * 0.96
      g.fillStyle = overcast
      g.fillRect(0, 0, 3072, 1024)
      g.globalAlpha = rain * 0.15
      g.filter = 'blur(18px)'
      for (let i = 0; i < 53; i++) {
        g.beginPath()
        g.fillStyle = night ? '#30313c' : i % 2 ? '#f5f6f5' : '#404853'
        g.ellipse(rnd() * 3072, 229 + rnd() * 193, 60 + rnd() * 225, 11 + rnd() * 39, 0, 0, Math.PI * 2)
        g.fill()
      }
    }
  })
}
export function wornTrack() {
  return paintTexture(1024, 1024, (g) => {
    const r = random(732)
    for (let j = 0; j < 400; j++) {
      const x = [88, 310, 405, 620, 710, 912][j % 6] + r() * 86 - 43
      const y = r() * 1024
      g.strokeStyle = j % 5 ? 'rgba(45,31,16,.06)' : 'rgba(250,215,141,.1)'
      g.lineWidth = 0.8 + r() * 8
      g.beginPath()
      g.moveTo(x, y - 600)
      g.bezierCurveTo(x - 12, y - 130, x + 11, y + 130, x, y + 630)
      g.stroke()
    }
    for (let j = 0; j < 2900; j++) {
      g.fillStyle = j % 2 ? '#f8e2b137' : '#3e281f47'
      g.fillRect(1024 * r(), 1024 * r(), r() * 5, 2 + r() * 8)
    }
  })
}
// Curved, split palm fronds. Each leaflet tilts down independently from its rib.
export function palmCrown() {
  const v: number[] = [],
    c: number[] = [],
    rnd = random(298)
  const face = (p: number[], q: number[], r: number[], l: number) => {
    v.push(...p, ...q, ...r)
    for (let i = 0; i < 3; i++) c.push(l * 0.88, l, l * 0.61)
  }
  for (let j = 0; j < 15; j++) {
    const a = j * 2.4,
      dx = Math.sin(a),
      dz = Math.cos(a),
      extent = 0.33 + rnd() * 0.21
    const droop = j < 7 ? 0.16 + rnd() * 0.19 : 0.38 + rnd() * 0.14
    const pt = (t: number, w: number, f = 0) => {
      const length = extent * t
      return [dx * length + dz * w, 0.495 * t - droop * t * t * 1.67 - f, dz * length - dx * w]
    }
    for (let i = 0; i < 10; i++) {
      const t = i * 0.1,
        u = t + 0.104,
        width = 0.081 * Math.sin((i + 0.5) * 0.314)
      for (const k of [-1, 1]) {
        const w = width * k,
          l = 0.45 + rnd() * 0.52
        const p = pt(t, 0),
          q = pt(u, 0),
          r = pt(u + 0.03, w, 0.052),
          s = pt(t + 0.047, w, 0.041)
        face(p, q, r, l)
        face(p, r, s, l * 0.83)
      }
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(v, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(c, 3))
  geo.computeVertexNormals()
  return geo
}

// Eight-metre run of paving with individual slab joints, a granite kerb and a grated drain.
export function paving() {
  const rnd = random(681)
  const t = paintTexture(1024, 1024, (g) => {
    g.fillStyle = '#4d5051'
    g.fillRect(0, 0, 1024, 1024)
    const slab = (x: number, y: number, w: number, h: number, v: number) => {
      v += Math.floor(rnd() * 12)
      g.fillStyle = 'rgb(' + v + ',' + (v + 2) + ',' + (v + 2) + ')'
      g.fillRect(x + 1, y + 1, w - 2, h - 2)
      g.fillStyle = '#fff3'
      g.fillRect(x + 1, y + 1, 1, h - 2)
      g.fillRect(x + 1, y + 1, w - 2, 1)
      g.fillStyle = '#2223'
      g.fillRect(x + w - 2, y + 1, 1, h - 2)
    }
    for (let i = 0; i < 8; i++) {
      slab(63, i * 128, 36, 128, 170)
      slab(99, i * 128, 27, 128, 144)
    }
    for (let j = 0; j < 10; j++) {
      for (let i = -1; i < 16; i++) slab(126 + 92 * j, i * 64 + (j % 2) * 32, 92, 64, 131)
    }
    g.fillStyle = '#565458'
    g.fillRect(0, 0, 63, 1024)
    g.fillStyle = '#24272a'
    g.fillRect(11, 328, 46, 80)
    g.fillStyle = '#535456'
    for (let i = 0; i < 9; i++) g.fillRect(12, 329 + i * 9, 44, 4)
    for (let j = 0; j < 42000; j++) {
      g.fillStyle = j % 2 ? '#2222221f' : '#ffffff1f'
      g.fillRect(rnd() * 1024, rnd() * 1024, rnd() * 3, rnd() * 3)
    }
  })
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.anisotropy = 8
  return t
}
export function bark(palm: boolean) {
  const rnd = random(928)
  return paintTexture(256, 1024, (g) => {
    const base = g.createLinearGradient(0, 1024, 0, 0)
    base.addColorStop(0, palm ? '#775947' : '#382921')
    base.addColorStop(0.45, palm ? '#b3916c' : '#77523e')
    base.addColorStop(1, palm ? '#916c50' : '#604333')
    g.fillStyle = base
    g.fillRect(0, 0, 256, 1024)
    for (let i = 0; i < 1800; i++) {
      g.fillStyle = i % 2 ? '#3e231f30' : '#ffe4c525'
      g.fillRect(rnd() * 256, rnd() * 1024, 1 + 9 * rnd(), palm ? rnd() * 12 : 4 + rnd() * 74)
    }
    if (palm)
      for (let i = 0; i < 37; i++) {
        const h = i * 28 + rnd() * 4
        g.strokeStyle = '#4e352c88'
        g.lineWidth = 2 + rnd() * 6
        g.beginPath()
        g.moveTo(0, h)
        g.quadraticCurveTo(130, h + rnd() * 14, 256, h)
        g.stroke()
        g.fillStyle = '#edcfac66'
        g.fillRect(0, h - 2, 256, 1.5)
      }
  })
}
export function breakers() {
  const t = paintTexture(512, 256, (g) => {
    const rnd = random(84)
    const wash = g.createLinearGradient(0, 0, 0, 256)
    wash.addColorStop(0, '#45bcb500')
    wash.addColorStop(0.42, '#79dbc356')
    wash.addColorStop(0.88, '#dcfbfbbb')
    wash.addColorStop(1, '#f8fffd')
    g.fillStyle = wash
    g.fillRect(0, 0, 512, 256)
    for (let i = 0; i < 4700; i++) {
      const x = rnd() * 512,
        y = 256 * (1 - rnd() ** 2)
      g.fillStyle = i % 2 ? '#ffffffe0' : '#80dbd873'
      g.globalAlpha = y / 310
      g.fillRect(x, y, 2 + rnd() * 12, 1 + rnd() * 3)
    }
  })
  t.wrapS = T.RepeatWrapping
  return t
}
