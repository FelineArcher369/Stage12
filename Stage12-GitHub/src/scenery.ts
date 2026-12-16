import { Shower } from './rain'
import type { Facade } from './audio/space'
import { rocks, fern } from './verge'
import { coastalVillage } from './coastal'
import { landscape, ground } from './land'
import { paving, bark, breakers, palmCrown, needles, spruce, skyTexture, wornTrack } from './art'
import * as T from 'three'
import { Course, bridge, section, mix, offset, random, surface, tunnel, type P } from './course'
import { paintTexture } from './car'
const loader = new T.TextureLoader(),
  textures = new Map<string, T.Texture>()
export function texture(id: string) {
  if (!textures.has(id)) {
    const t = loader.load('/assets/' + id + '.webp')
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.anisotropy = 8
    if (!id.endsWith('-n') && !id.startsWith('ambient')) t.colorSpace = T.SRGBColorSpace
    textures.set(id, t)
  }
  return textures.get(id)!
}
// Resolve maps before compiling WebGPU pipelines on a cold load.
export async function loadSurfaces() {
  const pairs = [
    'worn_asphalt',
    'gravelly_sand',
    'coast_sand_03',
    'forrest_ground_01',
    'rocky_terrain_02',
  ]
  const names = [
    ...pairs,
    ...pairs.map((n) => n + '-n'),
    'pine',
    'oak',
    'sky',
    'ambient0',
    'ambient1',
    'ambient2',
    ...[0, 1, 2].flatMap((i) => ['reflection' + i + '0', 'reflection' + i + '1']),
  ]
  await Promise.all(
    names.map(async (id) => {
      if (textures.has(id)) return
      const t = await loader.loadAsync('/assets/' + id + '.webp')
      t.wrapS = t.wrapT = T.RepeatWrapping
      t.anisotropy = 8
      if (!id.endsWith('-n') && !id.startsWith('ambient')) t.colorSpace = T.SRGBColorSpace
      textures.set(id, t)
    }),
  )
}
type Mat = T.Material
type Point = [number, number, number]
function solid(color: string, roughness = 0.73) {
  return new T.MeshStandardMaterial({ color, roughness, side: T.DoubleSide })
}
function basic(color: string) {
  return new T.MeshBasicMaterial({ color, side: T.DoubleSide })
}
function sign(text: string, color: string, bg: string) {
  const map = paintTexture(1024, 128, (g) => {
    g.fillStyle = bg
    g.fillRect(0, 0, 1024, 128)
    g.fillStyle = color
    g.font = 'italic 900 85px Arial'
    g.textAlign = 'center'
    g.fillText(text, 512, 94)
    for (const x of [14, 54, 94, 888, 928, 968]) {
      g.fillStyle = '#ff5420'
      g.beginPath()
      g.moveTo(x, 113)
      g.lineTo(x + 34, 15)
      g.lineTo(x + 62, 15)
      g.lineTo(x + 28, 113)
      g.fill()
    }
  })
  return new T.MeshBasicMaterial({ map, side: T.DoubleSide })
}
function tower(night: boolean, seed: number) {
  const rnd = random(seed)
  const map = paintTexture(512, 1024, (g) => {
    g.fillStyle = ['#4e545c', '#856a5e', '#beb5a2', '#394351'][seed]
    g.fillRect(0, 0, 512, 1024)
    for (let y = 0; y < 1024; y += 48)
      for (let x = 0; x < 512; x += 36) {
        g.fillStyle =
          night && rnd() > 0.64
            ? rnd() > 0.5
              ? '#f3c183'
              : '#e3edf1'
            : rnd() > 0.5
              ? '#233542'
              : '#304354'
        g.fillRect(x + 3, y + 4, seed === 1 ? 22 : 31, 34)
        g.fillStyle = '#ffffff35'
        g.fillRect(x + 3, y + 4, 30, 3)
        g.fillStyle = '#0003'
        g.fillRect(x + 1, y + 39, 34, 4)
      }
  })
  return new T.MeshStandardMaterial({
    map,
    emissiveMap: map,
    emissive: night ? 0x988469 : 0,
    roughness: 0.39,
    metalness: 0.26,
  })
}
function storefront(night: boolean) {
  const map = paintTexture(1024, 256, (g) => {
    const glass = g.createLinearGradient(0, 0, 0, 256)
    glass.addColorStop(0, night ? '#181727' : '#a7b7c1')
    glass.addColorStop(0.69, night ? '#dfaa74' : '#435665')
    glass.addColorStop(1, night ? '#976547' : '#192b34')
    g.fillStyle = glass
    g.fillRect(0, 0, 1024, 256)
    for (let i = 0; i < 12; i++) {
      g.fillStyle = '#06121e59'
      g.fillRect(i * 85 + 11, 96, 38, 137)
      g.fillStyle = '#fbf4dc85'
      g.fillRect(i * 85 + 11, 66, 56, 4)
      g.fillStyle = '#142029'
      g.fillRect(i * 85, 0, 7, 256)
      g.fillStyle = '#a1a9aa'
      g.fillRect(i * 85 + 7, 0, 2, 256)
    }
    g.fillStyle = '#1f2b36'
    for (const y of [0, 52, 193, 236]) g.fillRect(0, y, 1024, y === 0 ? 40 : 9)
    g.fillStyle = '#ffcf8c'
    g.fillRect(0, 39, 1024, 4)
  })
  return new T.MeshStandardMaterial({
    map,
    roughness: 0.34,
    metalness: 0.28,
    emissiveMap: map,
    emissive: night ? 0xa28e71 : 0,
  })
}
function ribbon(
  root: T.Group,
  course: Course,
  start: number,
  end: number,
  mat: Mat,
  sample: (p: P) => [number, number, number, number],
  scale = 6,
  repeat = 1,
) {
  const pos: number[] = [],
    uv: number[] = [],
    ao: number[] = [],
    colors: number[] = [],
    idx: number[] = []
  const near = Math.abs(sample(course.at(start))[0]) < 6
  const across =
    near &&
    sample(course.at(start))[0] * sample(course.at(start))[1] < 0 &&
    repeat === 1 &&
    scale >= 6 &&
    Math.abs(sample(course.at(start))[0]) > 1
      ? 16
      : 1
  const step = near ? 1 : 4
  for (let s = start; s <= end; s += step) {
    const p = course.at(s),
      [l, r, y0, y1] = sample(p)
    const rough = section(course.id, s).rough
    for (let j = 0; j <= across; j++) {
      const u = j / across,
        d = mix(l, r, u),
        pt = offset(p, d)
      const h = near ? course.relief(s, d) : 0
      pos.push(pt.x, p.y + mix(y0, y1, u) + h, pt.z)
      uv.push(u * repeat, s / scale)
      ao.push(u, s / 32)
      const t = rough * (0.17 + 0.085 * Math.sin(s * 0.77 + 2 * d) + 0.12 * Math.cos(3 * d - 0.4 * s))
      colors.push(1 - t * 0.64, 1 - t * 0.86, 1 - t)
      const i = ((s - start) / step) * (across + 1) + j,
        n = across + 1
      if (j && s > start) idx.push(i - n - 1, i - n, i - 1, i - 1, i - n, i)
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setAttribute('uv1', new T.Float32BufferAttribute(ao, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  const o = new T.Mesh(geo, mat)
  o.receiveShadow = true
  root.add(o)
}
export class Scenery {
  facades: Facade[] = []
  root = new T.Group()
  chunks: { s: number; g: T.Group }[] = []
  foam?: T.Texture
  water: T.Texture
  sun = new T.DirectionalLight()
  shower?: Shower
  spots: T.SpotLight[] = []
  sky: T.Mesh
  skymap = texture('sky')
  probe: T.Texture
  constructor(
    public course: Course,
    public night: boolean,
    scene: T.Scene,
  ) {
    const id = course.id,
      rnd = random(918 + id),
      city = id === 0,
      woods = id === 1,
      sea = id === 2
    const haze = night ? (city ? 0x18243e : 0x0c1827) : woods ? 0xddd2be : sea ? 0xe5debf : 0xdacfc5
    const rain = course.rain
    const fogColor = new T.Color(haze).lerp(new T.Color(night ? 0x1c2732 : 0x95a5af), rain)
    scene.fog = new T.FogExp2(
      fogColor,
      (night ? 0.008 : woods ? 0.0102 : sea ? 0.0082 : 0.0066) + rain * 0.0074,
    )
    scene.background = fogColor
    if (rain) {
      this.shower = new Shower(rain, night)
      this.root.add(this.shower.line)
    }
    this.skymap.mapping = T.EquirectangularReflectionMapping
    this.probe = texture('reflection' + id + Number(night))
    this.probe.mapping = T.EquirectangularReflectionMapping
    scene.environment = this.skymap
    scene.environmentIntensity = night ? 0.44 : 0.48
    this.sky = new T.Mesh(
      new T.SphereGeometry(690, 60, 32),
      new T.MeshBasicMaterial({
        map: skyTexture(night, sea, rain),
        side: T.BackSide,
        fog: false,
        toneMapped: false,
        depthWrite: false,
      }),
    )
    this.sky.rotation.y = -0.9
    this.sky.renderOrder = -10
    this.root.add(this.sky)
    this.root.add(
      new T.HemisphereLight(
        night ? 0x99c8ff : 0xe4f4ff,
        night ? 0x293253 : 0x726156,
        night ? 0.83 : 1.35,
      ),
    )
    this.sun.color.set(night ? 0x82a3ff : 0xffdb9c)
    this.sun.intensity = (night ? 0.38 : 3.34) * (1 - 0.85 * rain)
    this.sun.color.lerp(new T.Color(0xb2d4fe), rain)
    this.sun.castShadow = true
    Object.assign(this.sun.shadow.camera, {
      near: 1,
      far: 190,
      left: -42,
      right: 42,
      top: 42,
      bottom: -42,
    })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.sun.shadow.normalBias = 0.028
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.mapSize.set(2048, 2048)
    this.root.add(this.sun, this.sun.target)
    for (let i = 0; i < 2; i++) {
      const light = new T.SpotLight(0xfff0d9, 0, 112, 0.405, 0.54, 1.38)
      this.spots.push(light)
      this.root.add(light, light.target)
    }
    this.water = texture('coast_sand_03-n').clone()
    this.water.needsUpdate = true
    const ocean = new T.MeshStandardMaterial({
      color: '#1889a0',
      normalMap: this.water,
      normalScale: new T.Vector2(0.32, 0.65),
      roughness: 0.22,
      metalness: 0.32,
      side: T.DoubleSide,
    })
    const road = (name: string, ground = false) => {
      const ao = texture('ambient' + id)
      ao.channel = 1
      return new T.MeshStandardMaterial({
        vertexColors: true,
        map: texture(name),
        normalMap: texture(name + '-n'),
        normalScale: new T.Vector2(0.38 - 0.19 * rain, 0.38 - 0.18 * rain),
        aoMap: ao,
        aoMapIntensity: 0.72,
        side: T.DoubleSide,
        roughness: mix(
          ground ? 0.95 : city ? 0.53 : 0.84,
          ground ? 0.58 : name === 'worn_asphalt' ? 0.21 : 0.394,
          rain,
        ),
        roughnessMap: rain ? texture(name) : null,
        envMapIntensity: 0.8 + rain * 0.78,
        metalness: ground ? 0 : city ? 0.17 : 0.03,
        color: ground && woods ? 0xafa981 : 0xffffff,
      })
    }
    const tracks = {
      asphalt: road('worn_asphalt'),
      gravel: road('gravelly_sand'),
      sand: road('coast_sand_03'),
    }
    const earth = road(woods ? 'forrest_ground_01' : sea ? 'coast_sand_03' : 'worn_asphalt', true)
    earth.vertexColors = true
    earth.aoMap = null
    earth.color.set(0xffffff)
    earth.normalScale.set(0.17, 0.17)
    for (const track of [earth, ...Object.values(tracks)]) {
      track.color.lerp(new T.Color(0.31, 0.386, 0.46), rain)
      if (rain && track.roughnessMap) track.roughness = Math.max(0.48, track.roughness)
    }
    const grass = new T.MeshBasicMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      color: night ? 0x415478 : 0xffffff,
    })
    const wash = sea
      ? new T.MeshBasicMaterial({
          map: (this.foam = breakers()),
          transparent: true,
          opacity: night ? 0.28 : 0.83,
          depthWrite: false,
          side: T.DoubleSide,
        })
      : undefined
    if (city) {
      earth.map = paving()
      earth.roughnessMap = null
      earth.roughness = 0.86 - 0.43 * rain
    }
    if (sea) {
      const geo = new T.PlaneGeometry(3600, 6000)
      const uv = geo.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 240, uv.getY(i) * 400)
      const seaMesh = new T.Mesh(geo, ocean)
      seaMesh.rotation.x = -Math.PI / 2
      seaMesh.position.set(0, -8.85, -1700)
      this.root.add(seaMesh)
    }
    const stripes = solid('#efe8d0'),
      median = solid('#ffb929'),
      metal = solid('#a7abac', 0.43),
      red = solid('#ec3919'),
      black = solid('#232933'),
      concrete = solid('#848788'),
      brown = solid('#795339')
    const wood = new T.MeshLambertMaterial({ map: bark(sea), emissive: night ? 0x010207 : 0x221b13 })
    const treePit = new T.CylinderGeometry(0.5, 0.49, 1, 18)
    const vegetation = (map: T.Texture) =>
      new T.MeshLambertMaterial({
        map,
        emissiveMap: map,
        emissive: night ? 0x222539 : 0x756451,
        alphaTest: 0.4,
        side: T.DoubleSide,
      })
    const pine = vegetation(texture('pine')),
      oak = vegetation(texture('oak')),
      palmMat = new T.MeshLambertMaterial({ color: 0x6c8b38, vertexColors: true, side: T.DoubleSide })
    pine.emissiveMap = null
    pine.emissive.set(night ? 0x09131a : 0x3f4a41)
    oak.emissiveMap = null
    oak.emissive.set(night ? 0x0a101c : 0x334632)
    const fir = spruce(),
      branches = new T.MeshLambertMaterial({
        map: needles(),
        alphaTest: 0.36,
        vertexColors: true,
        emissive: night ? 0x070d17 : 0x334537,
        color: 0x708967,
        flatShading: false,
        side: T.DoubleSide,
      })
    const worn = wornTrack()
    worn.wrapS = worn.wrapT = T.RepeatWrapping
    worn.anisotropy = 8
    const rut = new T.MeshStandardMaterial({
      map: worn,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: T.DoubleSide,
    })
    stripes.polygonOffset = median.polygonOffset = true
    stripes.polygonOffsetFactor = median.polygonOffsetFactor = -1
    stripes.polygonOffsetUnits = median.polygonOffsetUnits = -1
    const village = sea ? coastalVillage(night) : null
    const lights = basic(night ? '#ffefd1' : '#fffbee')
    const stone = rocks(),
      plants = fern()
    const granite = new T.MeshStandardMaterial({
      map: texture('rocky_terrain_02'),
      normalMap: texture('rocky_terrain_02-n'),
      normalScale: new T.Vector2(0.65, 0.65),
      roughness: 0.86,
      emissive: night ? 0x070a12 : 0x373534,
      color: woods ? 0xc6c5ae : 0xcac3ab,
      vertexColors: true,
    })
    const leaves = new T.MeshLambertMaterial({
      vertexColors: true,
      side: T.DoubleSide,
      emissive: night ? 0x070d15 : 0x303820,
    })
    const marker = basic(night ? '#ffdd8a' : '#f2d8a1')
    const startSign = sign('START', '#ffecdc', '#11161b'),
      finish = sign('FINISH', '#fff', '#16191a'),
      checks = sign('SPLIT', '#f4f8ff', '#203843')
    const shop = city ? storefront(night) : null
    const towers = city ? [0, 1, 2, 3].map((x) => tower(night, x)) : []
    const unit = new T.BoxGeometry(),
      quad = new T.PlaneGeometry(),
      trunk = new T.CylinderGeometry(0.35, 0.52, 1, 7)
    const crown = palmCrown()
    for (let start = -64; start < course.length + 140; start += 160) {
      const g = new T.Group()
      this.chunks.push({ s: start + 80, g })
      this.root.add(g)
      const end = Math.min(course.length + 144, start + 160)
      const groups = new Map<T.BufferGeometry, Map<Mat, T.Matrix4[]>>()
      const stamp = (
        shape: T.BufferGeometry,
        m: Mat,
        p: P,
        d: number,
        y: number,
        size: Point,
        rot = 0,
        tilt = 0,
        roll = 0,
      ) => {
        const rooted =
          m === granite ||
          m === leaves ||
          shape === fir ||
          m === pine ||
          shape === crown ||
          (shape === trunk && Math.abs(d) > p.w + 2 && !city)
        const q =
          rooted || (city && Math.abs(d) > 35)
            ? ground(course, p, Math.sign(d), Math.abs(d))
            : offset(p, d)
        if (!rooted && Math.abs(d) < 8 && !('side' in p)) y += course.height(p.s, d) - course.at(p.s).y
        if ('side' in p && (city || bridge(id, p.s)))
          y += course.relief(p.s, Number(p.side) * (p.w + 0.36))
        const matrix = new T.Matrix4().compose(
          new T.Vector3(q.x, q.y + y, q.z),
          new T.Quaternion().setFromEuler(new T.Euler(tilt, rot - p.a, roll, 'YXZ')),
          new T.Vector3(...size),
        )
        if (!groups.has(shape)) groups.set(shape, new Map())
        const items = groups.get(shape)!
        if (!items.has(m)) items.set(m, [])
        items.get(m)!.push(matrix)
      }
      for (let s = start; s < end;) {
        const mat = surface(id, s)
        let e = s + 4
        while (e < end && surface(id, e) === mat) e += 4
        ribbon(g, course, s, e, tracks[mat], (p) => [-p.w, p.w, 0, 0], 6, 1)
        if (mat !== 'asphalt') ribbon(g, course, s, e, rut, (p) => [-p.w, p.w, 0.017, 0.017], 12, 1)
        if (mat === 'asphalt') {
          for (const k of [-1, 1])
            ribbon(g, course, s, e, stripes, (p) => [
              k * (p.w - 0.48) - 0.069,
              k * (p.w - 0.48) + 0.069,
              0.022,
              0.022,
            ])
          if (sea && s < 810) ribbon(g, course, s, e, median, () => [-0.058, 0.058, 0.026, 0.026])
        }
        s = e
      }
      landscape(g, course, start, end, earth, grass, wash)
      for (const w of course.walls) {
        if (w.s < start || w.s >= end) continue
        const k = w.side
        if (city || bridge(id, w.s)) {
          stamp(unit, concrete, w, 0, 0.335, [0.41, 0.71, w.len])
          stamp(unit, Math.floor(w.s / 8) % 2 ? red : stripes, w, 0, 0.715, [0.42, 0.08, w.len])
          if (tunnel(id, w.s)) {
            stamp(unit, black, w, k * 0.36, 3, [0.78, 6.4, w.len + 0.3])
            stamp(unit, concrete, w, -k * 2.06, 6.14, [5.5, 0.34, w.len + 2])
            stamp(unit, lights, w, -k * 1.1, 5.86, [0.21, 0.14, 4.42])
            stamp(unit, median, w, -k * 0.08, 1.34, [0.23, 0.16, w.len + 0.04])
          }
          if (bridge(id, w.s)) {
            stamp(unit, brown, w, 0, 1.17, [0.24, 0.16, w.len])
            stamp(unit, brown, w, 0, 0.64, [0.19, 1.36, 0.24])
          }
        }
      }
      // Solid objects are instanced from the server's collision list.
      for (const item of course.obstacles) {
        if (item.s < start || item.s >= end) continue
        const p = course.at(item.s),
          d = item.d,
          k = Math.sign(d)
        const h = 7 + 5 * rnd()
        switch (item.kind) {
          case 'post':
            break
          case 'pine':
            stamp(trunk, wood, p, d, h * 0.29 - 0.49, [0.416, h * 0.718, 0.416])
            stamp(
              fir,
              branches,
              p,
              d,
              -0.24,
              [h * 0.89, h * 1.18, h * 0.89],
              rnd() * 6.28,
              0,
              rnd() * 0.044 - 0.022,
            )
            break
          case 'palm':
            stamp(trunk, wood, p, d, h * 0.44, [0.485, h * 1.12, 0.485])
            stamp(crown, palmMat, p, d, h - 0.12, [8.4, 7.8, 8.4], rnd() * 6.28)
            break
          case 'lamp':
            stamp(trunk, black, p, d, 0.127, [0.42, 0.335, 0.42])
            stamp(trunk, metal, p, d, 0.074, [0.56, 0.17, 0.56])
            stamp(trunk, metal, p, d, 3.23, [0.24, 7, 0.24])
            stamp(unit, metal, p, d - k * 1.02, 6.7, [2.17, 0.098, 0.106])
            stamp(unit, lights, p, d - k * 1.8, 6.63, [0.75, 0.125, 0.41])
            break
          case 'oak':
            stamp(treePit, concrete, p, d, -0.033, [1.65, 0.182, 1.65])
            stamp(treePit, black, p, d, 0.032, [1.51, 0.096, 1.51])
            stamp(treePit, brown, p, d, 0.045, [0.93, 0.086, 0.93])
            for (const a of [0.54, -0.69]) stamp(quad, oak, p, d, 3.26, [4.17, 6.69, 1], a)
            break
          case 'rock': {
            const r = item.radius
            stamp(
              stone[Math.floor(rnd() * 3)],
              granite,
              p,
              d,
              -0.16,
              [r * 1.18, r * (1.09 + rnd() * 0.74), r * 1.14],
              rnd() * 6.28,
              0.08,
            )
            for (let j = 0; j < 3; j++) {
              const w = 0.14 + 0.18 * rnd()
              stamp(
                stone[j],
                granite,
                course.at(p.s + (j - 1) * r * 1.5),
                d - k * (r - 0.05),
                -0.05,
                [w, w * 0.86, w * 1.3],
                rnd() * 6.28,
              )
            }
          }
        }
      }
      for (let s = start; s < end; s += 4) {
        const p = course.at(s),
          a = Math.abs(s),
          isTunnel = tunnel(id, s)
        if (city && s % 12 === 0) stamp(unit, stripes, p, 0, 0.021, [0.15, 0.024, 4])
        if (isTunnel) continue
        for (const k of [-1, 1]) {
          const side = (d: number) => k * (d + p.w)
          // Flexible reflectors pick out corners after dark. The shoulders remain open.
          if (!city && !bridge(id, s) && s % 24 === 0) {
            const d = side(0.78)
            stamp(trunk, stripes, p, d, 0.238, [0.093, 0.87, 0.093])
            stamp(trunk, black, p, d, 0.532, [0.113, 0.18, 0.113])
            stamp(trunk, k < 0 ? red : marker, p, d, 0.547, [0.128, 0.075, 0.128])
          }
          if (!city && !bridge(id, s)) {
            const cut = woods
              ? k === 1 && Math.sin(s / 83 + 0.26) > 0.32
              : k === -1 && Math.cos(s / 95) < 0.04
            if (cut) {
              const h = 1.7 + 2.1 * Math.sin(s * 0.067) ** 2 + 1.4 * rnd(),
                r = 1.67 + rnd() * 1.75
              stamp(
                stone[3 + (s % 8 === 0 ? 0 : 1)],
                granite,
                p,
                side(r + 4.7 + rnd() * 1.85),
                -0.56,
                [r, h, 3 + rnd() * 2.1],
                p.a + 0.18 * rnd(),
                0.12 * rnd(),
                -k * 0.163,
              )
              const w = 0.68 + 1.44 * rnd()
              stamp(stone[1], granite, p, side(5 + w), -0.31, [w, w * 0.78, w * 1.23], rnd() * 6.28)
            }
            if ((woods || k < 0) && Math.sin(s * 0.061 + k) + rnd() > 0.14) {
              for (let j = 0; j < (woods ? 6 : 3); j++) {
                const h = 0.29 + rnd() ** 2 * (woods ? 0.83 : 1.22)
                stamp(
                  plants,
                  leaves,
                  course.at(s + j * 0.67),
                  side((woods ? 1.06 : 5.46) + rnd() * 2.94),
                  -0.084,
                  [h, h * 1.2, h],
                  rnd() * 6.28,
                )
              }
            }
            if (woods || (s > 810 && s < 1450) || (s > 2750 && s < 3270)) {
              for (let j = 0; j < 7; j++) {
                const q = course.at(s + 0.56 * j)
                const w = 0.018 + rnd() ** 2 * 0.095
                stamp(
                  stone[0],
                  granite,
                  q,
                  k * (q.w - 0.32 + rnd() * 1.13),
                  -0.012,
                  [w, w * 0.53, w * 0.82],
                  rnd() * 6.28,
                )
              }
            }
          }
          if (sea && k === 1 && s % 8 === 0 && Math.sin(s * 0.058) > 0.45) {
            // Low granite outcrops on the tidal shelf.
            const n = 1.8 + 1.12 * Math.cos(s * 0.197)
            stamp(
              stone[2],
              granite,
              p,
              side(24 + 5 * Math.sin(s * 0.15)),
              0.43,
              [n, n * 1.46, n * 1.12],
              s * 0.3,
            )
            stamp(
              stone[1],
              granite,
              p,
              side(27 + 4 * Math.sin(s * 0.87)),
              0.37,
              [n * 1.41, n * 0.76, n],
              s,
            )
          }
          if (city) {
            if (
              s % 20 === 0 &&
              !course.turns.some(
                (t) => t.grade === 1 && Math.sign(t.angle) === k && s > t.start - 13 && s < t.end + 13,
              )
            ) {
              const h = 11 + rnd() ** 2 * 78,
                d = side(14 + rnd() * 4)
              stamp(unit, towers[Math.floor(rnd() * 4)], p, d, h / 2 - 2, [16, h + 4, 16 + rnd() * 4])
              stamp(unit, black, p, d, h, [12, 1.33, 14])
              const frontage = 17.9,
                depth = 17.94
              stamp(unit, shop!, p, d, 1.94, [frontage, 4.1, depth])
              const front = offset(p, d - (k * frontage) / 2)
              this.facades.push({
                s,
                x: front.x,
                z: front.z,
                nx: Math.cos(p.a),
                nz: Math.sin(p.a),
                half: depth / 2,
              })
              stamp(unit, black, p, d, 4.04, [18.12, 0.35, 18.1])
              stamp(unit, concrete, p, d, 0.11, [18.36, 0.32, 18.4])
              stamp(unit, metal, p, d, 3.41, [19, 0.19, 18.32])
              stamp(unit, night ? lights : metal, p, d, 3.32, [18.83, 0.046, 18.17])
              stamp(unit, towers[2], p, side(54), 16, [30, 60 + rnd() * 75, 26])
            }
          } else if (!bridge(id, s)) {
            if (woods) {
              if (rnd() > (k < 0 ? 0.75 : 0.53)) {
                const h = 9 + rnd() * 10,
                  d = side(4 + rnd() * 8)
                stamp(trunk, wood, p, d, h * 0.27 - 0.4, [0.31, h * 0.64, 0.31])
                stamp(
                  fir,
                  branches,
                  p,
                  d,
                  -0.26,
                  [0.87 * h, h, 0.87 * h],
                  rnd() * 3,
                  0,
                  rnd() * 0.054 - 0.027,
                )
              }
              for (let j = 0; j < 4; j++) {
                if (j > 1 && (s / 4 + j) % 2 === 0) continue
                const h = 10 + rnd() * 14,
                  d = side(12 + j * 9 + rnd() * 8)
                const q = course.at(s - 1.96 + 3.92 * rnd())
                stamp(quad, pine, q, d, h * 0.428, [h * 0.6, h, 1], q.a + rnd() * 0.94 - 0.47)
              }
            }
            if (sea && k === -1 && s % 20 === 0 && Math.sin(s * 0.043) > 0.02) {
              for (let j = 0; j < 3; j++) {
                const q = course.at(s + 3.6 * j),
                  h = 6 + 3.2 * rnd(),
                  d = -19 - 9 * rnd()
                stamp(trunk, wood, q, d, h * 0.43, [0.38, h * 1.14, 0.38])
                stamp(crown, palmMat, q, d, h - 0.28, [7.4, 7.4, 7.4], s + j)
              }
            }
            if (
              village &&
              k === -1 &&
              s % 36 === 0 &&
              Math.cos(s / 95) > 0.1 &&
              !course.turns.some((t) => t.grade === 1 && s > t.start - 13 && s < t.end + 13)
            )
              village(stamp, p, Math.abs(s / 36))
          }
        }
      }
      for (const s of [0, ...course.gates]) {
        if (s < start || s >= end) continue
        const q = course.at(s),
          full = s === 0 || s === course.length
        for (const k of [-1, 1]) stamp(unit, black, q, k * (q.w + 1.12), 3.122, [0.43, 6.25, 0.5])
        stamp(unit, black, q, 0, 5.6, [2 * q.w + 2.67, 1.29, 0.39])
        stamp(
          quad,
          s === 0 ? startSign : full ? finish : checks,
          q,
          0,
          5.59,
          [2 * q.w + 2.18, 1.21, 1],
          0,
          0,
          0,
        )
        // Move the printed face in front of the overhead beam.
        const last = groups
          .get(quad)!
          .get(s === 0 ? startSign : full ? finish : checks)!
          .at(-1)!
        last.elements[12] -= 0.205 * Math.sin(q.a)
        last.elements[14] += 0.205 * Math.cos(q.a)
        for (let j = 0; j < 24; j++)
          stamp(unit, j % 2 ? stripes : black, q, q.w * ((j + 0.5) / 12 - 1), 0.021, [
            q.w / 12,
            0.032,
            0.48,
          ])
      }
      groups.forEach((mats, shape) =>
        mats.forEach((arrays, mat) => {
          for (let n = 0; n < arrays.length; n += 180) {
            const instances = arrays.slice(n, n + 180)
            const o = new T.InstancedMesh(shape, mat, instances.length)
            instances.forEach((m, i) => o.setMatrixAt(i, m))
            o.castShadow =
              (shape !== quad || mat === pine || mat === oak) && mat !== leaves && shape !== stone[0]
            o.receiveShadow = true
            g.add(o)
          }
        }),
      )
      // The terrain and instanced props never move. Only visibility changes
      // as the car crosses sectors. Keep the dynamic lights and weather live.
      g.updateMatrixWorld(true)
      g.traverse((o) => {
        o.matrixAutoUpdate = false
        o.matrixWorldAutoUpdate = false
      })
    }
    scene.add(this.root)
  }
  update(pos: T.Vector3, s: number, a: number, enabled: boolean, quality: number, dt: number) {
    if (this.foam) this.foam.offset.x += 0.059 * dt
    this.sky.position.copy(pos)
    this.shower?.update(pos, dt, !tunnel(this.course.id, s))
    this.sun.position.copy(pos).add(new T.Vector3(68, 32, -30))
    this.sun.target.position.copy(pos)
    this.sun.castShadow = quality > 0 && (!this.night || quality === 2)
    for (const { s: k, g } of this.chunks)
      g.visible =
        Math.abs(s - k) < (quality === 2 ? 570 : quality ? (this.course.id === 1 ? 346 : 408) : 298)
    this.spots.forEach((l, i) => {
      const d = i ? -0.68 : 0.68
      l.intensity = enabled ? (this.night ? 670 : 58) : 0
      l.position
        .copy(pos)
        .add(
          new T.Vector3(
            2.08 * Math.sin(a) + d * Math.cos(a),
            0.78,
            -2.08 * Math.cos(a) + d * Math.sin(a),
          ),
        )
      l.target.position
        .copy(pos)
        .add(
          new T.Vector3(
            32 * Math.sin(a) + d * 3 * Math.cos(a),
            this.course.at(s + 29).y - this.course.at(s).y - 0.52,
            -32 * Math.cos(a) + d * 3 * Math.sin(a),
          ),
        )
    })
    this.water.offset.x += dt * 0.026
    this.water.offset.y += dt * 0.012
  }
}
