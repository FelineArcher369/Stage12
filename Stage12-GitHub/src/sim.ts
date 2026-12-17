import R from '@dimforge/rapier3d'
import { Course, clamp, idle, offset, type Input } from './course'
import { dt, mass, radius, runningGear, settle } from './vehicle'
import { Impact, resolveContact } from './impact'
import { advance } from './powertrain'
export { dt, settle }
export const crashTicks = Math.round(2 / dt),
  rejoinTicks = Math.round(4 / dt)
const orientation = (a: number) => ({ x: 0, y: -Math.sin(a / 2), z: 0, w: Math.cos(a / 2) })
export function initial() {
  return {
    x: 0,
    y: 0,
    z: 0,
    a: 0,
    vx: 0,
    vz: 0,
    spin: 0,
    s: 0,
    side: 0,
    speed: 0,
    rpm: 1050,
    gear: 1,
    boost: 0,
    lock: 0,
    steer: 0,
    slip: 0,
    ax: 0,
    ay: 0,
    roll: 0,
    pitch: 0,
    vy: 0,
    bank: 0,
    wheels: [0, 0, 0, 0],
    body: 0,
    engine: 0,
    tyre: 0,
    axle: 0,
    lamps: 0,
    heat: 0,
    hit: 0,
    strike: 0,
    impactSpeed: 0,
    impactKind: 0,
    scrape: 0,
    impactSide: 0,
    impactLong: 0,
    dentFL: 0,
    dentFR: 0,
    dentRL: 0,
    dentRR: 0,
    doorL: 0,
    doorR: 0,
    bentWheel: -1,
    reverseHold: 0,
    gate: 0,
    time: 0,
    penalty: 0,
    immune: 0,
    respawnTicks: 0,
    offTicks: 0,
    ...runningGear(),
    status: 'running' as 'running' | 'finished' | 'dnf',
  }
}
export type State = ReturnType<typeof initial>
export type Driver = {
  id: string
  body: R.RigidBody
  shape: R.Collider
  v: State
  input: Input
  beforeX: number
  beforeZ: number
}
export class Sim {
  world = new R.World({ x: 0, y: 0, z: 0 })
  materials = new Map<number, number>()
  drivers = new Map<string, Driver>()
  readonly contact: boolean
  constructor(
    public course: Course,
    public race: boolean,
    collisions = true,
  ) {
    // Grid order, penalties and the finish clock are independent of car contact.
    this.contact = race && collisions
    this.world.timestep = dt
    // Project contacts onto the road plane. Vertical motion uses the four sampled suspension contacts.
    const fixed = (mat: number, desc: R.ColliderDesc) => {
      const obj = this.world.createCollider(desc.setCollisionGroups(0x00010002))
      this.materials.set(obj.handle, mat)
    }
    for (const p of course.walls)
      fixed(
        Impact.wall,
        R.ColliderDesc.cuboid(0.22, 1, p.len / 2)
          .setTranslation(p.x, 0, p.z)
          .setRotation(orientation(p.a))
          .setFriction(0.18)
          .setRestitution(0.12),
      )
    for (const p of course.structures) {
      const rock = p.kind === 'outcrop',
        fir = p.kind === 'fir'
      const shape = fir
        ? R.ColliderDesc.cylinder(2, p.width * 0.5)
        : rock
          ? R.ColliderDesc.roundCuboid(
              p.width * 0.13,
              1,
              p.depth * 0.13,
              Math.min(p.width, p.depth) * 0.34,
            )
          : R.ColliderDesc.cuboid(p.width / 2, 2, p.depth / 2)
      fixed(
        rock ? Impact.rock : fir || p.kind === 'deck' ? Impact.wood : Impact.wall,
        shape
          .setTranslation(p.x, 0, p.z)
          .setRotation(orientation(p.a))
          .setFriction(rock ? 0.54 : 0.27)
          .setRestitution(0.08),
      )
    }
    for (const p of course.obstacles)
      fixed(
        p.kind === 'rock'
          ? Impact.rock
          : p.kind === 'lamp' || p.kind === 'post'
            ? Impact.metal
            : Impact.wood,
        R.ColliderDesc.cylinder(
          1.7,
          p.kind === 'lamp'
            ? 0.17
            : p.kind === 'post'
              ? 0.245
              : p.kind === 'rock'
                ? p.radius * 1.12
                : p.radius,
        )
          .setTranslation(p.x, 0, p.z)
          .setFriction(p.kind === 'rock' ? 0.58 : 0.37)
          .setRestitution(0.08),
      )
  }
  add(id: string, slot = 0) {
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .enabledTranslations(true, false, true)
        .enabledRotations(false, true, false)
        .setCcdEnabled(true)
        .setCanSleep(false),
    )
    const shape = this.world.createCollider(
      R.ColliderDesc.roundCuboid(0.765, 0.55, 1.92, 0.205)
        .setMass(mass)
        .setFriction(0.26)
        .setRestitution(0.1),
      body,
    )
    const d = { id, body, shape, v: initial(), input: idle(), beforeX: 0, beforeZ: 0 }
    this.drivers.set(id, d)
    this.place(d, slot)
    return d
  }
  place(d: Driver, slot = 0, recovery = false) {
    const old = d.v
    if (recovery && (old.status !== 'running' || old.respawnTicks > 0)) return
    const s = recovery
      ? Math.max(-4, Math.min(old.s, this.course.gates[old.gate] - 0.5))
      : this.race
        ? -4 - 6.4 * Math.floor(slot / 2)
        : -4
    const p = offset(this.course.at(s), this.race && !recovery ? (slot % 2 ? 1 : -1) * 1.41 : 0)
    const v = recovery
      ? { ...old, offTicks: 0, gear: 1, penalty: old.penalty + 5, immune: 3, vy: 0, ax: 0, ay: 0 }
      : initial()
    this.position(d, v, p)
  }
  // A wreck stays in the current run. The gate index points at the next split,
  // so only a gate already crossed can be used as a checkpoint.
  private respawn(d: Driver) {
    const { gate, time, penalty } = d.v
    const s = gate > 0 ? this.course.gates[gate - 1] : 0
    this.position(d, { ...initial(), gate, time, penalty, immune: 3 }, this.course.at(s))
  }
  private position(d: Driver, v: State, p: ReturnType<Course['at']>) {
    const s = p.s
    this.restore(d, {
      ...v,
      ...runningGear(),
      rpm: 1050,
      lock: 0,
      reverseHold: 0,
      boost: 0,
      slip: 0,
      hit: 0,
      scrape: 0,
      impactSpeed: 0,
      x: p.x,
      y: this.course.height(s, 0),
      z: p.z,
      a: p.a,
      s,
      spin: 0,
      vx: 0,
      vz: 0,
      speed: 0,
      steer: 0,
    })
    d.v.side = this.course.project(p.x, p.z, s).side
    settle(this.course, d.v, true)
    d.input = idle()
  }
  restore(d: Driver, v: State) {
    d.v = { ...v, wheels: [...v.wheels], omega: [...v.omega], load: [...v.load] }
    // Flying starts created from a parked pose have no wheel history.
    if (v.time === 0 && v.speed && !v.omega.some(Boolean))
      d.v.omega.fill((v.vx * Math.sin(v.a) - v.vz * Math.cos(v.a)) / radius)
    const b = d.body
    b.setEnabled(v.status === 'running' && !v.respawnTicks)
    b.setTranslation({ x: v.x, y: 0, z: v.z }, true)
    b.setRotation(orientation(v.a), true)
    b.setLinvel({ x: v.vx, y: 0, z: v.vz }, true)
    b.setAngvel({ x: 0, y: -v.spin, z: 0 }, true)
    d.shape.setCollisionGroups(this.contact && v.immune <= 0 ? 0x00020003 : 0x00020001)
  }
  obstructed(v: State, eye: { x: number; z: number }) {
    const ray = new R.Ray({ x: v.x, y: 0, z: v.z }, { x: eye.x - v.x, y: 0, z: eye.z - v.z })
    return !!this.world.castRay(ray, 1.05, true, undefined, 0x00020001)
  }
  free() {
    this.world.free()
  }
  tick() {
    for (const d of this.drivers.values()) {
      const v = d.v
      if (v.status !== 'running') {
        d.body.setEnabled(false)
        continue
      }
      if (v.respawnTicks > 0) {
        d.body.setEnabled(false)
        v.time += dt
        v.hit = Math.max(0, v.hit - dt)
        v.scrape = 0
        if (--v.respawnTicks === 0) this.respawn(d)
        continue
      }
      if (v.immune > 0 && (v.immune -= dt) <= 0 && this.contact) {
        const blocked = [...this.drivers.values()].some(
          (o) =>
            o !== d &&
            o.v.status === 'running' &&
            !o.v.respawnTicks &&
            Math.abs(o.v.s - v.s) < 4.5 &&
            Math.abs(o.v.side - v.side) < 2.15,
        )
        if (blocked) v.immune = 0.2
        else d.shape.setCollisionGroups(0x00020003)
      }
      this.drive(d)
      v.time += dt
      v.hit = Math.max(0, v.hit - dt)
    }
    this.world.step()
    for (const d of this.drivers.values()) {
      const v = d.v
      if (!d.body.isEnabled()) continue
      const p = d.body.translation(),
        r = d.body.rotation(),
        vel = d.body.linvel()
      resolveContact(
        this.world,
        d.shape,
        v,
        this.materials,
        d.beforeX,
        d.beforeZ,
        vel.x,
        vel.z,
        this.course.damage,
      )
      if (v.engine >= 1 || (v.hit > 0 && v.impactSpeed >= 26)) v.respawnTicks = crashTicks
      v.x = p.x
      v.z = p.z
      v.a = -2 * Math.atan2(r.y, r.w)
      v.vx = vel.x
      v.vz = vel.z
      v.spin = -d.body.angvel().y
      v.speed = Math.hypot(vel.x, vel.z)
      const road = this.course.project(v.x, v.z, v.s)
      v.s = road.s
      v.side = road.side
      settle(this.course, v)
      if (v.body >= 1.4) v.respawnTicks = crashTicks
      if (v.status !== 'running') continue
      if (v.respawnTicks > 0) {
        v.speed = v.vx = v.vz = v.spin = v.slip = v.ax = v.ay = v.offTicks = 0
        v.omega.fill(0)
        v.rpm = 0
        d.body.setEnabled(false)
        continue
      }
      const next = this.course.gates[v.gate]
      if (v.s >= next && v.s <= next + 2 && Math.abs(v.side) < road.w + 2) {
        if (++v.gate === this.course.gates.length) v.status = 'finished'
      }
      // Heading is never a reason to align a car to the route. Give a driver
      // who slid beyond the run-off time to back out or rejoin under power.
      const outside =
        Math.abs(v.side) > road.w + 3.43 || v.s <= -60 || v.s > this.course.gates[v.gate] + 2
      v.offTicks = outside ? v.offTicks + 1 : 0
      if (v.status === 'running' && v.offTicks >= rejoinTicks) this.place(d, 0, true)
    }
  }
  drive(d: Driver) {
    const { v, body, input: u } = d
    const sin = Math.sin(v.a),
      cos = Math.cos(v.a)
    let f = v.vx * sin - v.vz * cos,
      l = v.vx * cos + v.vz * sin
    const q = this.course.at(v.s)
    const wheelPull = v.bentWheel < 0 ? 0 : v.bentWheel % 2 === 0 ? -1 : 1
    const target =
      u.steer * (0.553 / (1 + 0.036 * Math.abs(f))) + wheelPull * 0.023 * Math.min(1, v.axle)
    const rackSpeed = dt * (2.24 - 0.74 * clamp(Math.abs(f) / 43, 0, 1))
    v.steer += clamp((target - v.steer) * (u.steer * v.steer < 0 ? 0.49 : 0.32), -rackSpeed, rackSpeed)
    const motion = advance(this.course, v, u, f, l)
    if (v.heat >= 1) v.respawnTicks = crashTicks
    f = motion.f
    l = motion.l
    if (v.offTicks) {
      // Slow travel into deep run-off without steering, suppressing reverse
      // or letting a high-speed slide cross the edge of the rendered terrain.
      const distance = Math.max(
        Math.abs(v.side) - q.w - 3.43,
        -60 - v.s,
        v.s - this.course.gates[v.gate] - 2,
      )
      const drag = Math.exp(
        -dt * clamp(0.32 + distance * 0.37 + Math.max(0, distance - 4) ** 2, 0.32, 18),
      )
      f *= drag
      l *= drag
    }
    body.setAngvel({ x: 0, y: -motion.spin, z: 0 }, true)
    d.beforeX = f * sin + l * cos
    d.beforeZ = -f * cos + l * sin
    body.setLinvel({ x: d.beforeX, y: 0, z: d.beforeZ }, true)
  }
}
