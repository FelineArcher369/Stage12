import R from '@dimforge/rapier3d'
import { Course, clamp, idle, offset, type Input } from './course'
import { dt, mass, radius, runningGear, settle } from './vehicle'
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
    impact: 0,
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
export type Driver = { id: string; body: R.RigidBody; shape: R.Collider; v: State; input: Input }
export class Sim {
  world = new R.World({ x: 0, y: 0, z: 0 })
  events = new R.EventQueue(true)
  drivers = new Map<string, Driver>()
  byShape = new Map<number, Driver>()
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
    for (const p of course.walls)
      this.world.createCollider(
        R.ColliderDesc.cuboid(0.22, 1, p.len / 2)
          .setTranslation(p.x, 0, p.z)
          .setRotation(orientation(p.a))
          .setFriction(0.18)
          .setRestitution(0.12)
          .setCollisionGroups(0x00010002),
      )
    for (const p of course.obstacles)
      this.world.createCollider(
        R.ColliderDesc.cylinder(1.7, p.radius)
          .setTranslation(p.x, 0, p.z)
          .setFriction(p.kind === 'rock' ? 0.58 : 0.37)
          .setRestitution(0.08)
          .setCollisionGroups(0x00010002),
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
      R.ColliderDesc.roundCuboid(0.83, 0.55, 1.89, 0.11)
        .setMass(mass)
        .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS)
        .setFriction(0.26)
        .setRestitution(0.1),
      body,
    )
    const d = { id, body, shape, v: initial(), input: idle() }
    this.drivers.set(id, d)
    this.byShape.set(shape.handle, d)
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
  free() {
    this.events.free()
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
    this.world.step(this.events)
    this.events.drainContactForceEvents((e) => {
      const delta = (e.totalForceMagnitude() * dt) / mass
      if (delta < 2.6) return
      const n = e.totalForce()
      for (const [h, sign] of [
        [e.collider1(), 1],
        [e.collider2(), -1],
      ]) {
        const d = this.byShape.get(h)
        if (!d || (d.v.hit > 0 && delta < 12)) continue
        const v = d.v,
          front = clamp(
            (sign * (n.x * Math.sin(v.a) - n.z * Math.cos(v.a))) / (Math.hypot(n.x, n.z) || 1),
            -1,
            1,
          )
        // Work in local contact coordinates so a left scrape cannot crush the right wing.
        const other = this.world.getCollider(h === e.collider1() ? e.collider2() : e.collider1())
        let across = (sign * (n.x * Math.cos(v.a) + n.z * Math.sin(v.a))) / (Math.hypot(n.x, n.z) || 1)
        let along = front,
          sx = 0,
          sz = 0,
          count = 0
        if (other)
          this.world.contactPair(d.shape, other, (pair, flipped) => {
            for (let j = 0; j < pair.numContacts(); j++) {
              const pt = flipped ? pair.localContactPoint2(j) : pair.localContactPoint1(j)
              if (pt) {
                sx += pt.x
                sz -= pt.z
                count++
              }
            }
          })
        if (count) {
          across = clamp(sx / (0.86 * count), -1, 1)
          along = clamp(sz / (1.88 * count), -1, 1)
        }
        const severity = Math.pow((delta - 2.35) / 20, 1.16) * this.course.damage
        v.impact = along
        v.impactLong = along
        v.impactSide = across
        const sideHit = clamp(1 - Math.abs(along) * 1.28, 0, 1)
        const nose = clamp(0.53 + 1.04 * along, 0, 1)
        const left = 0.5 - 0.5 * across
        const crush = (n: number, t: number) => Math.min(1.24, n + severity * t)
        v.dentFL = crush(v.dentFL, nose * (0.24 + 1.35 * left))
        v.dentFR = crush(v.dentFR, nose * (1.59 - 1.35 * left))
        v.dentRL = crush(v.dentRL, (1 - nose) * (0.24 + 1.35 * left))
        v.dentRR = crush(v.dentRR, (1 - nose) * (1.59 - 1.35 * left))
        v.doorL = crush(v.doorL, 1.64 * sideHit * left)
        v.doorR = crush(v.doorR, 1.64 * sideHit * (1 - left))
        if (v.tyre < 1) v.bentWheel = (along < 0 ? 2 : 0) + (across > 0 ? 1 : 0)
        v.hit = 0.28
        v.body += severity
        v.engine += severity * (0.16 + 0.92 * Math.max(0, along))
        v.axle += severity * (1.08 - 0.7 * Math.abs(along))
        v.tyre += severity * (1.5 - 1.1 * Math.abs(along))
        v.lamps += severity * Math.max(0, along) * 2.6
        if (v.engine >= 1 || v.body >= 1.4 || delta >= 26) v.respawnTicks = crashTicks
      }
    })
    for (const d of this.drivers.values()) {
      const v = d.v
      if (!d.body.isEnabled()) continue
      const p = d.body.translation(),
        r = d.body.rotation(),
        vel = d.body.linvel()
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
  drive({ v, body, input: u }: Driver) {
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
      const drag = Math.exp(-dt * clamp(1.1 + distance * 3, 1.1, 18))
      f *= drag
      l *= drag
    }
    body.setAngvel({ x: 0, y: -motion.spin, z: 0 }, true)
    body.setLinvel({ x: f * sin + l * cos, y: 0, z: -f * cos + l * sin }, true)
  }
}
