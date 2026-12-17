import * as T from 'three'
import { clamp, type Course } from './course'
import { Impact } from './impact'
import type { State } from './sim'
import { paints, type Car } from './car'

// Both pools stay bounded, even in a twelve-car pileup. They are purely
// visual. A replayed server tick must never fire a second burst.
class Fragments {
  private index = 0
  private transform = new T.Object3D()
  private direction = new T.Vector3()
  private axis = new T.Vector3(0, 0, 1)
  private color = new T.Color()
  private pool = Array.from({ length: 96 }, () => ({
    p: new T.Vector3(),
    velocity: new T.Vector3(),
    size: new T.Vector3(),
    c: new T.Color(),
    life: 0,
    spin: 0,
    angle: 0,
    floor: 0,
  }))
  private mesh: T.InstancedMesh
  constructor(
    scene: T.Scene,
    private spark: boolean,
  ) {
    const material = spark
      ? new T.MeshBasicMaterial({ toneMapped: false })
      : new T.MeshStandardMaterial({ metalness: 0.32, roughness: 0.44 })
    this.mesh = new T.InstancedMesh(new T.OctahedronGeometry(1), material, this.pool.length)
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.visible = false
    scene.add(this.mesh)
  }
  clear() {
    for (const p of this.pool) p.life = 0
    this.mesh.visible = false
  }
  spawn(
    origin: T.Vector3,
    velocity: T.Vector3,
    floor: number,
    color: string | number,
    splinter: boolean,
  ) {
    const o = this.pool[this.index++ % this.pool.length]
    const r = Math.random
    o.p.copy(origin)
    o.velocity.copy(velocity)
    o.floor = floor
    const s = 0.019 + r() * 0.046
    if (this.spark) {
      o.size.set(0.006 + r() * 0.005, 0.007, 0.009 + r() * 0.014)
      o.life = 0.09 + r() * 0.29
      o.c.setRGB(2.5 + r() * 2, 0.48 + r() * 0.42, 0.08)
    } else {
      o.c.set(color)
      o.size.set(s * (splinter ? 0.21 : 0.6), s * 0.135, s * (splinter ? 1.85 : 1))
      o.life = 0.73 + r() * 0.87
      o.spin = r() * 26 - 13
      o.angle = r() * 6
    }
  }
  advance(dt: number) {
    const t = this.transform
    let count = 0
    for (const o of this.pool) {
      if (o.life <= 0 || (o.life -= dt) <= 0) continue
      const v = o.velocity
      v.y -= dt * 9.81
      o.p.addScaledVector(v, dt)
      if (o.p.y < o.floor) {
        o.p.y = o.floor
        v.y *= -0.32
        v.x *= 0.6
        v.z *= 0.6
        o.spin *= 0.48
      }
      t.position.copy(o.p)
      const fade = Math.min(1, o.life * 8)
      t.scale.copy(o.size).multiplyScalar(fade)
      if (this.spark) {
        t.scale.z *= v.length()
        t.quaternion.setFromUnitVectors(this.axis, this.direction.copy(v).normalize())
      } else {
        o.angle += o.spin * dt
        t.rotation.set(o.angle, o.angle * 0.7, o.angle * 0.33)
      }
      t.updateMatrix()
      this.mesh.setMatrixAt(count, t.matrix)
      this.mesh.setColorAt(count++, this.color.copy(o.c).multiplyScalar(this.spark ? fade : 1))
    }
    this.mesh.count = count
    this.mesh.visible = count > 0
    if (count) {
      this.mesh.instanceMatrix.needsUpdate = true
      this.mesh.instanceColor!.needsUpdate = true
    }
  }
}

export class ImpactFX {
  private sparks: Fragments
  private chips: Fragments
  private seen = new WeakMap<Car, { strike: number; grind: number }>()
  private origin = new T.Vector3()
  private speed = new T.Vector3()
  constructor(
    scene: T.Scene,
    private course: Course,
  ) {
    this.sparks = new Fragments(scene, true)
    this.chips = new Fragments(scene, false)
  }
  clear() {
    this.sparks.clear()
    this.chips.clear()
    this.seen = new WeakMap()
  }
  advance(dt: number) {
    this.sparks.advance(dt)
    this.chips.advance(dt)
  }
  emit(car: Car, v: State, dt: number) {
    if (!v.strike) {
      this.seen.delete(car)
      return
    }
    let last = this.seen.get(car)
    if (!last) {
      last = { strike: 0, grind: 0 }
      this.seen.set(car, last)
    }
    const hit = v.strike > last.strike && v.hit > 0
    last.strike = Math.max(last.strike, v.strike)
    const grind = v.scrape > 0.09 && !v.respawnTicks
    last.grind = grind ? Math.min(5, last.grind + dt * v.scrape * 72) : 0
    const spray = Math.floor(last.grind)
    last.grind -= spray
    if (!hit && !spray) return
    const strength = hit ? clamp((v.impactSpeed - 1.6) / 19, 0, 1) : 0
    const wood = v.impactKind === Impact.wood
    const fragments = Math.ceil(strength * 24)
    const sparks = wood
      ? 0
      : spray + Math.round(Math.max(0, strength - 0.15) * (v.impactKind === Impact.metal ? 36 : 23))
    if (!(fragments + sparks)) return
    const sin = Math.sin(v.a),
      cos = Math.cos(v.a)
    const forward = v.impactLong,
      side = v.impactSide
    const x = v.x + sin * forward * 1.96 + cos * side * 0.94
    const z = v.z - cos * forward * 1.96 + sin * side * 0.94
    const ground = this.course.project(x, z, v.s)
    const floor = this.course.height(ground.s, ground.side) + 0.023
    const nx = sin * forward + cos * side,
      nz = -cos * forward + sin * side
    const rng = Math.random
    for (let i = 0; i < sparks + fragments; i++) {
      const spark = i < sparks
      const lateral = (rng() - 0.5) * (spark ? 14 : 9) * (0.53 + 0.86 * strength)
      const inward = 0.35 + rng() * 2.4
      const throwSpeed = spark ? 1.45 : 1
      const drift = spray && spark ? -0.19 : 0.27
      this.origin.set(x, floor + (spark ? 0.28 : 0.45) + rng() * 0.32, z)
      this.speed.set(
        (nz * lateral - nx * inward) * throwSpeed + v.vx * drift,
        (0.8 + rng() * 3.55) * (0.63 + 0.58 * strength),
        (-nx * lateral - nz * inward) * throwSpeed + v.vz * drift,
      )
      const color =
        wood && i % 2
          ? 0xa56c3e
          : i % 4 === 1
            ? paints[car.profile.paint]
            : i % 5 === 0
              ? 0xbacbd0
              : 0x2b2d31
      ;(spark ? this.sparks : this.chips).spawn(this.origin, this.speed, floor, color, wood)
    }
  }
}
