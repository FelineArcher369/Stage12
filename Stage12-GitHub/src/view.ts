import { WebGLRenderer, WebGLRenderTarget } from 'three'
import * as T from 'three/webgpu'
import { pass } from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { Car, paintTexture } from './car'
import { RaceResolution } from './resolution'
import { Scenery, loadSurfaces } from './scenery'
import { Course, clamp, mix, surface, type Profile } from './course'
import { ImpactFX } from './impactFX'
import { initial, settle, type Sim, type State } from './sim'
const V = T.Vector3
function dispose(root: T.Object3D) {
  root.removeFromParent()
  const used = new Set<T.Material>()
  root.traverse((o) => {
    if (o instanceof T.InstancedMesh) o.dispose()
    if (o instanceof T.Mesh || o instanceof T.LineSegments || o instanceof T.Sprite) {
      if (o instanceof T.Mesh || o instanceof T.LineSegments) o.geometry.dispose()
      const m = o.material
      if (!used.has(m)) {
        used.add(m)
        if (m.map?.isCanvasTexture) m.map.dispose()
        m.dispose()
      }
    }
  })
}
export class View {
  renderer: T.WebGPURenderer | WebGLRenderer
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(65, 1, 0.045, 1000)
  rear = new T.PerspectiveCamera(44, 3.42, 0.18, 155)
  mirror = new T.RenderTarget(384, 112)
  private sideCameras = [-1, 1].map(() => new T.PerspectiveCamera(38, 1.8, 0.12, 120))
  private sideTargets: T.RenderTarget[]
  private mirrorFrame = 0
  private mirrorReady = [false, false, false]
  private centerGlass?: T.Mesh
  scenery!: Scenery
  car!: Car
  others = new Map<string, Car>()
  quality = 1
  post?: T.PostProcessing
  private releaseTargets?: () => void
  elapsed = 0
  first = false
  free = true
  frame = 0
  debris: T.Mesh[] = []
  impacts!: ImpactFX
  private lastStrike = 0
  private crashEye = new V()
  private wasWrecked = false
  private lastImmune = 0
  dust: T.Sprite[] = []
  trails: T.Mesh[] = []
  particle = 0
  rotation = 1.2
  drag = false
  private resolution = new RaceResolution()
  private mirrorEnabled = true
  private chaseYaw = 0
  private chaseGrade = 0
  private chaseSteer = 0
  private chaseSpeed = 0
  private chaseRoll = 0
  private chaseHeight = 0
  constructor(canvas: HTMLCanvasElement, preferGL = false) {
    // Fine roadside detail is reserved for the main camera.
    this.camera.layers.enable(1)
    const query = new URLSearchParams(location.search)
    const gl = !navigator.gpu || query.has('webgl') || (preferGL && !query.has('webgpu'))
    this.renderer = gl
      ? new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
      : new T.WebGPURenderer({ canvas, antialias: true })
    if (gl) this.mirror = new WebGLRenderTarget(384, 112)
    this.sideTargets = [-1, 1].map(() =>
      gl ? new WebGLRenderTarget(216, 120) : new T.RenderTarget(216, 120),
    )
    this.renderer.toneMapping = T.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.1
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFSoftShadowMap
    window.addEventListener('resize', () => this.resize())
  }
  async init() {
    await loadSurfaces()
    if (this.renderer instanceof T.WebGPURenderer) await this.renderer.init()
    this.resize()
  }
  adapt(delta: number, racing: boolean) {
    if (document.hidden) return
    const scale = this.resolution.scale
    if (this.resolution.sample(delta, racing) !== scale) this.resize()
  }
  resize() {
    this.camera.aspect = innerWidth / innerHeight
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(
      Math.min(
        devicePixelRatio,
        [0.78, 1, 1.5][this.quality],
        Math.sqrt([1080000, 2130000, 3780000][this.quality] / innerWidth / innerHeight),
      ) * this.resolution.scale,
    )
    this.renderer.setSize(innerWidth, innerHeight, false)
  }
  stage(course: Course, night: boolean, profile: Profile) {
    if (this.scenery) {
      this.scenery.water.dispose()
      this.scenery.sun.shadow.dispose()
      dispose(this.scene)
    }
    this.scene = new T.Scene()
    this.others.clear()
    this.scenery = new Scenery(course, night, this.scene)
    this.impacts = new ImpactFX(this.scene, course)
    this.setCar(profile)
    this.dust = []
    this.trails = []
    this.debris = []
    const grit = new T.DodecahedronGeometry(0.033, 0),
      stone = new T.MeshStandardMaterial({ color: 0x614530 })
    for (let j = 0; j < 38; j++) {
      const o = new T.Mesh(grit, stone)
      o.visible = false
      this.scene.add(o)
      this.debris.push(o)
    }
    const tex = paintTexture(128, 128, (g) => {
      const r = g.createRadialGradient(64, 64, 2, 64, 64, 63)
      r.addColorStop(0, '#ffffffcf')
      r.addColorStop(1, '#ffffff00')
      g.fillStyle = r
      g.fillRect(0, 0, 128, 128)
    })
    for (let i = 0; i < 50; i++) {
      const o = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }))
      o.visible = false
      this.dust.push(o)
      this.scene.add(o)
    }
    const mat = new T.MeshBasicMaterial({
      color: 0x11100e,
      transparent: true,
      opacity: 0.49,
      depthWrite: false,
    })
    for (let i = 0; i < 80; i++) {
      const o = new T.Mesh(new T.PlaneGeometry(0.24, 0.92), mat)
      o.visible = false
      this.trails.push(o)
      this.scene.add(o)
    }
    this.setQuality(this.quality)
  }
  setQuality(value: number) {
    this.resolution.sample(0, false)
    this.quality = value
    this.resize()
    this.releaseTargets?.()
    this.releaseTargets = undefined
    this.post?.dispose()
    this.post = undefined
    if (
      value === 2 &&
      this.renderer instanceof T.WebGPURenderer &&
      'isWebGPUBackend' in this.renderer.backend
    ) {
      const pp = new T.PostProcessing(this.renderer)
      const p = pass(this.scene, this.camera)
      const color = p.getTextureNode('output')
      // Reflections come from the environment probe. A single HDR pass prevents
      // depth discontinuities from reprojecting the player onto the road or glass.
      const glow = bloom(color, 0.158, 0.27, 1.06)
      // PostProcessing only frees its full-screen material. Stage changes must
      // release the multisampled scene target and each level of the blur too.
      this.releaseTargets = () => {
        glow.dispose()
        p.dispose()
      }
      pp.outputNode = color.add(glow)
      this.post = pp
    }
  }
  setCar(profile: Profile) {
    this.impacts.clear()
    this.lastStrike = 0
    this.wasWrecked = false
    if (this.car) dispose(this.car.root)
    this.car = new Car(profile, this.scenery.course, this.scenery.probe)
    this.scene.add(this.car.root)
    const m = new T.Mesh(
      new T.PlaneGeometry(0.287, 0.078),
      new T.MeshBasicMaterial({ map: this.mirror.texture }),
    )
    m.position.set(0.082, 1.363, -0.442)
    m.scale.x = -1
    m.scale.y = this.renderer instanceof T.WebGPURenderer ? -1 : 1
    m.material.side = T.DoubleSide
    this.centerGlass = m
    this.mirrorReady.fill(false)
    this.mirrorFrame = 0
    this.car.cabin.add(m)
    this.car.mirrors.forEach((mirror, i) =>
      mirror.connect(this.sideTargets[i].texture, this.renderer instanceof T.WebGPURenderer),
    )
  }
  opponent(id: string, profile: Profile, ghost = false) {
    const c = new Car(profile, this.scenery.course, this.scenery.probe, false)
    if (ghost)
      c.root.traverse((o) => {
        if (o instanceof T.Mesh) {
          o.material.transparent = true
          o.material.opacity = 0.26
          o.material.depthWrite = false
          o.material.forceSinglePass = true
          o.castShadow = false
        }
      })
    this.others.set(id, c)
    this.scene.add(c.root)
    return c
  }
  clearOthers() {
    for (const o of this.others.values()) dispose(o.root)
    this.others.clear()
  }
  // Rotate the three rear views. Only one low-resolution pass may run per frame.
  private reflect(local: (x: number, y: number, z: number) => T.Vector3, v: State) {
    if (!this.mirrorEnabled) return
    if (this.mirrorFrame >= 3) {
      if (this.quality === 0 && this.frame % 2) return
      // Leave a free frame for the main pass in crowded Balanced races.
      if (this.quality === 1 && this.others.size >= 5 && this.frame % 3 === 0) return
    }
    const slot = this.mirrorFrame++ % 3
    const camera = slot === 0 ? this.rear : this.sideCameras[slot - 1]
    const target = slot === 0 ? this.mirror : this.sideTargets[slot - 1]
    if (slot === 0) {
      camera.position.copy(local(0, 1.53, 2.28))
      camera.lookAt(local(0, 0.83, 19))
    } else {
      const k = slot === 1 ? -1 : 1
      const fold = clamp(((k < 0 ? v.doorL : v.doorR) - 0.11) * 1.18, 0, 1)
      camera.position.copy(local(k * 1.09, 1.1, -0.55))
      camera.lookAt(local(k * (3.22 - 7 * fold), 0.57 - 3.1 * fold, 8.55))
    }
    // The car must never sample a target while rendering into that target.
    const shadowMap = this.renderer instanceof WebGLRenderer ? this.renderer.shadowMap : undefined
    const shadows = shadowMap?.autoUpdate
    const visible = this.car.root.visible
    try {
      this.car.root.visible = false
      if (shadowMap) shadowMap.autoUpdate = false
      this.renderer.setRenderTarget(target as WebGLRenderTarget)
      this.renderer.render(this.scene, camera)
      this.mirrorReady[slot] = true
    } catch (error) {
      this.mirrorEnabled = false
      this.mirrorReady.fill(false)
      console.warn('Rear-view mirror unavailable', error)
    } finally {
      this.car.root.visible = visible
      if (shadowMap) shadowMap.autoUpdate = shadows!
      this.renderer.setRenderTarget(null)
    }
  }
  fx(v: State, dt: number) {
    const sin = Math.sin(v.a),
      cos = Math.cos(v.a)
    for (const o of this.dust)
      if (o.visible) {
        o.material.opacity -= dt * 0.55
        o.position.y += dt * 0.68
        o.scale.addScalar(dt * 2.51)
        if (o.material.opacity <= 0) o.visible = false
      }
    this.impacts.emit(this.car, v, dt)
    this.impacts.advance(dt)
    const crash = v.strike > this.lastStrike && v.hit > 0 && v.impactSpeed > 3
    this.lastStrike = v.strike
    if (crash) {
      const n = Math.min(8, Math.ceil(v.impactSpeed * 0.42))
      for (let i = 0; i < n; i++) {
        const o = this.dust[this.particle++ % this.dust.length]
        const f = v.impactLong * 1.98 + (Math.random() - 0.5) * 0.64
        const k = v.impactSide * 0.96 + (Math.random() - 0.5) * 1.3
        o.position.set(
          v.x + sin * f + cos * k,
          v.y + 0.45 + Math.random() * 0.39,
          v.z - cos * f + sin * k,
        )
        o.material.color.set(this.scenery.course.rain > 0.12 ? 0xb2bec4 : 0xb6a798)
        o.material.opacity = 0.14 + Math.random() * 0.18
        o.scale.setScalar(0.54 + Math.random() * 0.37)
        o.visible = true
      }
    }
    if (v.engine > 0.55 && this.frame % 4 === 0) {
      const o = this.dust[this.particle++ % this.dust.length]
      const k = (v.dentFR > v.dentFL ? 0.48 : -0.48) + (Math.random() - 0.5) * 0.23
      o.position.set(v.x + sin * 1.68 + cos * k, v.y + 0.89 + v.pitch * 1.65, v.z - cos * 1.68 + sin * k)
      o.material.color.set(0xc2c9c9)
      o.material.opacity = 0.27
      o.scale.setScalar(0.32)
      o.visible = true
    }
    const loose = surface(this.scenery.course.id, v.s) !== 'asphalt'
    for (const o of this.debris) {
      if (o.visible) {
        const speed = o.userData.speed as T.Vector3
        o.position.addScaledVector(speed, dt)
        speed.y -= dt * 12
        o.rotation.z += dt * 8
        if ((o.userData.life -= dt) < 0) o.visible = false
      }
    }
    const rearContact = v.load[2] + v.load[3] > 0.05
    if (rearContact && loose && v.speed > 10) {
      for (let i = 0; i < 2; i++) {
        const o = this.debris.find((d) => !d.visible)
        if (!o) break
        const side = Math.random() > 0.5 ? 1 : -1,
          shift = -1.54
        o.visible = true
        o.userData.life = 0.36
        o.position.set(
          v.x + shift * sin + side * 0.87 * cos,
          v.y + 0.19,
          v.z - shift * cos + side * 0.87 * sin,
        )
        o.userData.speed = new V((Math.random() - 0.5) * 6, Math.random() * 2.7, Math.random() * 4)
        o.scale.set(0.8, 0.5, 0.7)
      }
    }
    if ((this.frame % 2 && v.speed < 14) || v.speed < 3) return
    const hard = surface(this.scenery.course.id, v.s) === 'asphalt'
    const wet = this.scenery.course.rain
    const sliding = v.slip > 2.2 || v.ax < -7.8
    if (rearContact && (!hard || wet > 0 || sliding)) {
      const side = this.particle % 2 ? 1 : -1,
        o = this.dust[this.particle++ % 50]
      o.visible = true
      o.position.set(
        v.x - 1.84 * sin + side * 0.82 * cos,
        v.y + 0.334 - v.pitch * 1.84,
        v.z + 1.84 * cos + side * 0.82 * sin,
      )
      o.material.color.set(wet > 0 ? 0xbac3c6 : hard ? 0xcccccc : 0xa47d51)
      o.material.opacity = sliding ? 0.74 : wet > 0 ? 0.31 * wet : 0.5
      o.scale.setScalar(0.48 + Math.random() * 0.46)
      if (sliding)
        for (const k of [-1, 1]) {
          const tyre = k < 0 ? 2 : 3
          if (v.load[tyre] < 0.02) continue
          const m = this.trails[(this.frame + (k > 0 ? 1 : 0)) % 80]
          m.visible = true
          m.position.set(
            v.x - 1.28 * sin + k * 0.85 * cos,
            v.y + 0.046 - 1.275 * Math.sin(v.pitch) + v.wheels[tyre] * Math.cos(v.pitch),
            v.z + 1.28 * cos + k * 0.85 * sin,
          )
          m.rotation.set(-Math.PI / 2 + v.grade, -v.a, 0, 'YXZ')
        }
    }
  }
  // Position the camera and its aim around the same interpolated car pose.
  // Damping world-space positions independently makes the car surge in the
  // frame as the time between renders varies. Only damp the rig's angles,
  // speed and clearance, keeping the road horizon separate from suspension.
  private chase(v: State, dt: number, look: T.Vector3) {
    const course = this.scenery.course
    const approach = (rate: number) => (this.free ? 1 : 1 - Math.exp(-dt * rate))
    const turn = v.a - this.chaseYaw
    this.chaseYaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * approach(13)
    const sin = Math.sin(this.chaseYaw),
      cos = Math.cos(this.chaseYaw)
    const road = course.at(v.s)
    const slope = (course.at(v.s + 6).y - course.at(v.s - 6).y) / 12
    this.chaseGrade = mix(this.chaseGrade, slope * Math.cos(this.chaseYaw - road.a), approach(10))
    this.chaseSpeed = mix(this.chaseSpeed, v.speed, approach(7))
    this.chaseSteer = mix(this.chaseSteer, clamp(v.steer, -0.42, 0.42), approach(8))
    this.chaseRoll = mix(this.chaseRoll, clamp(v.bank, -0.22, 0.22) * 0.14, approach(7))
    const distance = 6.78 + 0.018 * this.chaseSpeed
    const x = v.x - sin * distance,
      z = v.z + cos * distance
    const behind = course.project(x, z, v.s)
    const clearance = course.height(behind.s, behind.side) + 1.15 - v.y
    // Lift above an uphill verge instead of pulling the camera through the
    // spoiler when the driver slides or cuts a tight corner.
    const height = 2.79 + 0.004 * this.chaseSpeed - distance * this.chaseGrade
    this.chaseHeight = Math.max(
      clearance - 0.3,
      mix(this.chaseHeight, Math.max(height, clearance), approach(12)),
    )
    this.camera.position.set(x, v.y + this.chaseHeight, z)
    const lead = 0.68 * this.chaseSteer
    look.set(
      v.x + 4.84 * sin + lead * cos,
      v.y + 0.05 + 4.84 * this.chaseGrade,
      v.z - 4.84 * cos + lead * sin,
    )
    return 57 + Math.min(12, this.chaseSpeed * 0.249)
  }
  draw(
    v: State,
    dt: number,
    menu: boolean,
    lights = true,
    garage = false,
    perspective?: { first: boolean; passenger: boolean; locked: boolean },
    sim?: Sim,
  ) {
    this.frame++
    this.elapsed += dt
    const camera = this.camera,
      wreck = !menu && v.respawnTicks > 0,
      cutaway = wreck && !perspective?.locked,
      passenger = !!perspective?.passenger,
      first = (perspective?.first ?? this.first) && !menu && !cutaway,
      car = this.car
    if (menu) {
      const p = this.scenery.course.at(76)
      v = settle(this.scenery.course, { ...initial(), x: p.x, z: p.z, s: p.s, a: p.a - 0.11 }, true)
    }
    if ((this.wasWrecked && !wreck) || v.immune > this.lastImmune + 1) {
      this.free = true
      this.lastStrike = 0
      this.impacts.clear()
      for (const o of [...this.dust, ...this.debris]) o.visible = false
    }
    const entering = wreck && !this.wasWrecked
    this.wasWrecked = wreck
    this.lastImmune = v.immune
    car.update(v, dt, first, lights)
    const center = new V(v.x, v.y, v.z)
    this.scenery.update(center, v.s, v.a, lights && v.lamps < 1, this.quality, dt)
    if (!menu) this.fx(v, dt)
    const local = (x: number, y: number, z: number) => car.root.localToWorld(new V(x, y, z))
    const look = new V()
    let fov = 65
    if (menu) {
      const theta = garage
        ? this.rotation + (this.drag ? 0 : this.elapsed * 0.09)
        : 2.32 + 0.045 * Math.sin(this.elapsed * 0.34)
      const dist = innerWidth / innerHeight < 1.31 ? 8.55 : 7.53
      camera.position.copy(
        local(
          dist * Math.sin(theta),
          1.6 + 0.08 * Math.sin(this.elapsed * 0.59),
          dist * Math.cos(theta),
        ),
      )
      look.copy(local(0, 0.78, 0))
      fov = 39
      camera.clearViewOffset()
      camera.setViewOffset(
        innerWidth,
        innerHeight,
        -innerWidth * (garage ? 0.13 : 0.163),
        -innerHeight * 0.013,
        innerWidth,
        innerHeight,
      )
    } else {
      camera.clearViewOffset()
      if (cutaway) {
        if (entering || this.free) {
          const z = v.dentFL + v.dentFR > v.dentRL + v.dentRR ? -1 : 1
          const k = v.impactSide < 0 ? -1 : 1
          // Keep the wreck visible. Choose an unobstructed angle once on
          // impact so the camera won't fly through a wall or switch sides.
          const sideImpact = Math.abs(v.impactLong) < 0.62 && Math.abs(v.impactSide) > 0.6
          const angles = sideImpact
            ? [
                [5.86 * k, z * 1.32],
                [4.32 * k, z * 4.48],
                [4.32 * k, -z * 4.48],
                [3 * k, z * 5.48],
                [3 * k, -z * 5.48],
              ]
            : []
          for (const [x, d] of [
            ...angles,
            [4.32 * k, z * 4.48],
            [-4.32 * k, z * 4.48],
            [5.86 * k, z * 1.32],
            [-5.86 * k, z * 1.32],
            [3.42 * k, -z * 5],
            [-3.42 * k, -z * 5],
            [0, -z * 6],
            [0, z * 6],
          ]) {
            this.crashEye.copy(local(x, 2.71, d))
            if (!sim?.obstructed(v, this.crashEye)) break
            this.crashEye.copy(local(0.4 * k, 5.05, 1.1))
          }
        }
        camera.position.copy(this.crashEye)
        look.copy(local(0, 0.72, 0))
        fov = 38
        camera.clearViewOffset()
      } else if (first) {
        camera.position.copy(
          local(
            (passenger ? 0.337 : -0.337) - v.ay * 0.0019,
            1.213 - 0.0015 * v.ax,
            0.38 + v.ax * 0.0022,
          ),
        )
        look.copy(local((passenger ? -0.65 : 0.65) + 0.52 * v.steer, -0.31, -9))
        fov = 79 + 12 * clamp((1.61 - camera.aspect) / 0.29, 0, 1)
        this.reflect(local, v)
      } else {
        fov = this.chase(v, dt, look)
      }
      // Impact feedback stays brief and cannot accumulate into the next frame.
      if (!wreck && v.hit > 0) camera.position.y += Math.sin(v.hit * 60) * v.hit * (first ? 0.14 : 0.07)
    }
    if (!first && this.mirrorFrame) {
      this.mirrorReady.fill(false)
      this.mirrorFrame = 0
    }
    if (this.centerGlass) this.centerGlass.visible = first && this.mirrorReady[0]
    car.mirrors.forEach((mirror, i) =>
      mirror.update(i === 0 ? v.doorL : v.doorR, first && this.mirrorReady[i + 1]),
    )
    this.free = menu
    camera.fov = fov
    camera.updateProjectionMatrix()
    camera.lookAt(look)
    document.getElementById('hud')?.classList.toggle('inside', first)
    document.getElementById('hud')?.classList.toggle('passenger', first && passenger)
    if (first) camera.rotateZ(v.roll * 0.65)
    else if (!menu && !cutaway) camera.rotateZ(this.chaseRoll)
    if (this.post) this.post.render()
    else this.renderer.render(this.scene, camera)
  }
}
