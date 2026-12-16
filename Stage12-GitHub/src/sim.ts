import R from '@dimforge/rapier3d'
import { Course, clamp, mix, idle, offset, surface, tunnel, section, type Input } from './course'
export const dt = 1 / 60
export const crashTicks = Math.round(2 / dt),
  rejoinTicks = Math.round(4 / dt)
const mass = 1240,
  gears = [0, 15, 24, 32, 41, 51, 64]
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
    status: 'running' as 'running' | 'finished' | 'dnf',
  }
}
export type State = ReturnType<typeof initial>
// The render mesh, tire contact and service-park preview use the same surface.
export function settle(course: Course, v: State, parked = false) {
  const q = course.at(v.s),
    sc = Math.sin(v.a - q.a),
    cc = Math.cos(v.a - q.a)
  const height = (long: number, lat: number) =>
    course.height(v.s + long * cc - lat * sc, v.side + long * sc + lat * cc)
  const contact = [
    height(1.275, -0.866),
    height(1.275, 0.866),
    height(-1.275, -0.866),
    height(-1.275, 0.866),
  ]
  const [fl, fr, rl, rr] = contact
  const pitch = Math.atan((fl + fr - rl - rr) / 5.1),
    bank = Math.atan((fr + rr - fl - rl) / 3.464)
  const ground = (fl + fr + rl + rr) * 0.25
  if (parked) {
    v.pitch = pitch
    v.roll = v.bank = bank
    v.y = ground
    v.vy = 0
  } else {
    const oldY = v.y
    v.vy -= 9.81 * dt
    v.y += dt * v.vy
    if (v.y < ground) {
      v.y = ground
      v.vy = clamp((ground - oldY) / dt, -10, 10)
    }
    v.pitch += 0.24 * (pitch + v.ax * 0.0032 - v.pitch)
    v.bank += 0.27 * (bank - v.bank)
    v.roll += 0.2 * (bank + v.ay * 0.005 - v.roll)
  }
  for (let i = 0; i < 4; i++) {
    const arm = i < 2 ? 1.275 : -1.275
    v.wheels[i] = clamp((contact[i] - v.y - arm * Math.sin(v.pitch)) / Math.cos(v.pitch), -0.126, 0.104)
  }
  return v
}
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
    d.v = { ...v, wheels: [...v.wheels] }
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
      if (v.status !== 'running') continue
      if (v.respawnTicks > 0) {
        v.speed = v.vx = v.vz = v.spin = v.slip = v.ax = v.ay = v.offTicks = 0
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
    const q = this.course.at(v.s),
      mat = surface(this.course.id, v.s)
    const rain = tunnel(this.course.id, v.s) ? 0 : this.course.rain
    const base =
      (mat === 'asphalt' ? 1.18 : mat === 'gravel' ? 0.888 : 0.756) *
      (1 - rain * (mat === 'asphalt' ? 0.31 : 0.225))
    const rough = section(this.course.id, v.s).rough
    const sc = Math.sin(v.a - q.a),
      cc = Math.cos(v.a - q.a)
    const wheelPull = v.bentWheel % 2 === 0 ? -1 : 1
    const target =
      u.steer * (0.553 / (1 + 0.036 * Math.abs(f))) + wheelPull * 0.023 * Math.min(1, v.axle)
    const rackSpeed = dt * (2.24 - 0.74 * clamp(Math.abs(f) / 43, 0, 1))
    v.steer += clamp((target - v.steer) * (u.steer * v.steer < 0 ? 0.49 : 0.32), -rackSpeed, rackSpeed)
    v.lock = Math.max(0, v.lock - dt)
    if (v.lock === 0) {
      let next = v.gear + u.shift
      if (u.auto && v.gear > 0)
        next =
          v.gear + (f > gears[v.gear] * 0.94 ? 1 : v.gear > 1 && f < gears[v.gear - 1] * 0.73 ? -1 : 0)
      if (next !== v.gear && next >= 1 && next <= 6 && f < gears[next] * 1.14) {
        v.gear = next
        v.lock = 0.16
      }
    }
    u.shift = 0
    v.reverseHold = Math.abs(f) < 0.7 && u.brake > 0.4 && u.throttle === 0 ? v.reverseHold + dt : 0
    if (v.reverseHold > 0.32) v.gear = -1
    if (v.gear === -1 && u.throttle > 0.1 && f > -0.7) v.gear = 1
    const reverse = v.gear < 0,
      gas = reverse ? u.brake : u.throttle,
      brake = reverse ? u.throttle : u.brake
    const ratio = Math.abs(f) / (reverse ? 12 : gears[v.gear])
    v.rpm += 0.18 * (Math.min(8250, Math.max(1050 + gas * 1200, ratio * 7950)) - v.rpm)
    v.boost += (gas * clamp((v.rpm - 1700) / 2700, 0, 1) - v.boost) * 0.062
    v.heat = clamp(v.heat + dt * (Math.max(0, v.engine - 0.42) * gas * 0.13 - 0.012), 0, 1)
    if (v.heat >= 1) v.respawnTicks = crashTicks
    const torque = 0.82 + 0.2 * Math.sin(Math.PI * clamp((v.rpm - 1100) / 7100, 0, 1))
    const accel =
      (reverse ? -4.8 : Math.min(10.6, 219 / (Math.abs(f) + 10))) *
      gas *
      torque *
      (0.78 + 0.36 * v.boost) *
      (1 - 0.62 * Math.min(1, v.engine)) *
      (v.lock || ratio >= 1 ? 0 : 1)
    const engineBrake = (1 - gas) * (0.23 + 0.98 * ratio) * clamp(Math.abs(f) / 4, 0, 1)
    const rolling =
      0.175 +
      (mat === 'sand' ? 0.82 : mat === 'gravel' ? 0.33 : 0.087) +
      0.00079 * f * f +
      engineBrake +
      (v.tyre > 1 ? 1.55 : 0)
    const slope = v.pitch - v.ax * 0.0032,
      bank = v.bank
    const normal = 9.81 * Math.cos(slope) + 0.00052 * f * f
    let fx = 0,
      fy = 0,
      yaw = 0
    // Resolve wheel velocities in each tyre's frame. Combined slip leaves less cornering
    // force under hard braking or power, and a lifted wheel transmits no force.
    for (let i = 0; i < 4; i++) {
      const front = i < 2,
        side = i % 2 ? 1 : -1,
        arm = front ? 1.26 : -1.32,
        track = side * 0.866
      const t = v.s + arm * cc - track * sc,
        d = v.side + arm * sc + track * cc
      const edge = clamp((Math.abs(d) - this.course.at(t).w + 0.074) / 0.31, 0, 1)
      const loose = this.course.id === 0 ? 0.82 : mat === 'sand' ? 0.49 : 0.55
      const tyre = v.tyre > 1 && i === v.bentWheel ? 0.39 : 1
      const mu = this.course.grip * tyre * mix(base, loose * (1 - 0.36 * rain), edge)
      const compression = clamp(1 + v.wheels[i] * 1.63, 0.74, 1.17)
      const load = clamp(
        1 + (front ? 0.025 : -0.025) + (front ? -1 : 1) * v.ax * 0.037 - side * v.ay * 0.047,
        0.17,
        1.91,
      )
      const ground = clamp((v.wheels[i] + 0.125) / 0.055, 0, 1)
      const cap = mu * normal * 0.25 * load * ground * compression * (1 - rough * 0.033)
      const steer = (front ? v.steer : 0) + (i === v.bentWheel ? v.axle * 0.041 * side : 0)
      const c = Math.cos(steer),
        s = Math.sin(steer)
      const uLong = f - v.spin * track,
        uLat = l + v.spin * arm
      const wheelSpeed = c * uLong + s * uLat
      const beta = Math.atan2(c * uLat - s * uLong, Math.max(3.95, Math.abs(wheelSpeed)))
      const locked = u.hand && !front
      const brakeForce = brake * (front ? 3.87 : 2.57) + (locked ? 7.6 : 0)
      const drag = (rolling + edge * (this.course.id === 0 ? 0.9 : 3.88)) * 0.25
      const drive = clamp(
        accel * (front ? 0.236 : 0.264) -
          clamp(wheelSpeed / (4 * dt), -drag - brakeForce, drag + brakeForce),
        -cap * (locked ? 0.985 : 0.945),
        cap * 0.941,
      )
      const reserve = Math.sqrt(Math.max(0, cap * cap - drive * drive))
      const corner = (front ? 16.2 : 17.6) * (1 - edge * 0.32) * (1 - rain * 0.078)
      const drift = 1 - 0.18 * clamp((Math.abs(beta) - 0.21) / 0.44, 0, 1)
      const lat =
        -reserve * Math.tanh((beta * corner) / Math.max(0.38, reserve)) * drift * (locked ? 0.24 : 1)
      const along = c * drive - s * lat,
        across = s * drive + c * lat
      fx += along
      fy += across
      yaw += across * arm - along * track
    }
    v.ax += 0.14 * (fx - v.ax)
    v.ay += 0.14 * (fy - v.ay)
    v.slip = Math.abs(l) + Math.abs(v.spin) * 1.6
    f += (fx - (gas > 0.05 || Math.abs(f) > 0.4 ? slope * 9.81 : 0)) * dt
    l += (fy - (Math.abs(f) > 2 ? bank * 9.81 : 0)) * dt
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
    const spin = clamp(
      (v.spin + (yaw * dt) / 1.43) * Math.exp(-dt * (Math.abs(f) < 2 ? 6 : 0.52)),
      -3.2,
      3.2,
    )
    body.setAngvel({ x: 0, y: -spin, z: 0 }, true)
    body.setLinvel({ x: f * sin + l * cos, y: 0, z: -f * cos + l * sin }, true)
  }
}
