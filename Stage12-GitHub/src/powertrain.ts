import { clamp, mix, section, surface, tunnel, type Course, type Input } from './course'
import { arm, droop, dt, gravity, mass, radius, track } from './vehicle'
import type { State } from './sim'

// The chassis runs at 60 Hz. The much lighter wheels and clutch need smaller
// time steps, without stepping the whole collision world at that frequency.
const steps = 5,
  h = dt / steps
const inertia = 1.64,
  engineInertia = 0.245,
  rpmToRad = Math.PI / 30
const redline = 7950,
  idleRPM = 1050
// Road speed at redline, from which we derive the overall gear and final drive ratio.
const gears = [0, 15, 24, 32, 41, 51, 64]
const torqueCurve = [110, 154, 254, 359, 407, 408, 385, 349, 286, 0] // N m at full boost, every 1000 rpm

function gearbox(v: State, u: Input, speed: number) {
  v.lock = Math.max(0, v.lock - dt)
  if (!v.lock && v.gear > 0) {
    let next = v.gear + u.shift
    if (u.auto) {
      // A spinning wheel alone must not send the automatic up two gears.
      const up = speed > gears[v.gear] * 0.93 || (v.rpm > 7750 && speed > gears[v.gear] * 0.78)
      const down = v.gear > 1 && speed < gears[v.gear - 1] * 0.68
      next = v.gear + (up ? 1 : down ? -1 : 0)
    }
    if (next !== v.gear && next >= 1 && next <= 6 && speed < gears[next] * 1.035) {
      v.gear = next
      v.lock = 0.14
      v.clutch = 0
    }
  }
  u.shift = 0
  v.reverseHold = v.speed < 0.15 && u.brake > 0.4 && !u.throttle ? v.reverseHold + dt : 0
  if (v.reverseHold > 0.32 && v.gear > 0) {
    v.gear = -1
    v.clutch = v.lock = 0
  }
  if (v.gear === -1 && u.throttle > 0.1 && speed > -0.15) {
    v.gear = 1
    v.clutch = v.lock = 0
  }
}

function engine(v: State, gas: number, ratio: number, split: number, shaftSpeed: number) {
  const rpm = v.rpm
  const pedal = v.lock > 0 ? 0 : gas * clamp((redline + 40 - rpm) / 160, 0, 1)
  const i = Math.floor(rpm * 0.001)
  const torque = mix(torqueCurve[i], torqueCurve[i + 1], rpm * 0.001 - i)
  const drive = pedal * torque * (0.76 + 0.24 * v.boost) * (1 - 0.62 * Math.min(1, v.engine))
  const drag = (1 - pedal) * (18 + 0.005 * rpm) * clamp((rpm - idleRPM) / 500, 0, 1)
  const free = rpm * rpmToRad + ((drive - drag) * h) / engineInertia

  // Auto-clutch also operates with manual gears. Feed in torque as the
  // engine builds revs, release near a stall, and reconnect after a shift.
  const launch = clamp((rpm - idleRPM - 650 * gas) / (510 + 700 * gas), 0, 1)
  const rolling = clamp((shaftSpeed / rpmToRad - 960) / 500, 0, 1)
  const target = v.lock > 0 ? 0 : Math.max(launch, rolling)
  v.clutch += clamp(target - v.clutch, -h * 24, h * 12)
  const capacity = v.clutch * 540
  // Exchange angular momentum between the flywheel and the two axles.
  // Solve for the torque that would bring both ends to the same speed.
  const reflected = (ratio * ratio * (split ** 2 + (1 - split) ** 2)) / (2 * inertia)
  const sync = (free - shaftSpeed) / (h * (1 / engineInertia + reflected) + 0.004)
  const clutch = clamp(sync, -capacity, capacity)
  v.rpm = clamp((free - (clutch * h) / engineInertia) / rpmToRad, idleRPM, 8350)
  return ratio * clutch * (clutch > 0 ? 0.92 : 1 / 0.92)
}

function contacts(course: Course, v: State, brake: number, hand: boolean) {
  const q = course.at(v.s),
    sc = Math.sin(v.a - q.a),
    cc = Math.cos(v.a - q.a)
  const rain = tunnel(course.id, v.s) ? 0 : course.rain
  const rough = section(course.id, v.s).rough
  return arm.map((x, i) => {
    const front = i < 2,
      y = track[i]
    const t = v.s + x * cc - y * sc,
      d = v.side + x * sc + y * cc
    const edge = clamp((Math.abs(d) - course.at(t).w + 0.074) / 0.31, 0, 1)
    const mat = surface(course.id, t),
      paved = mat === 'asphalt'
    const base = (paved ? 1.18 : mat === 'gravel' ? 0.888 : 0.756) * (1 - rain * (paved ? 0.31 : 0.225))
    const loose = course.id === 0 ? 0.82 : mat === 'sand' ? 0.49 : 0.55
    const flat = v.tyre > 1 && i === v.bentWheel
    const mu = course.grip * (flat ? 0.39 : 1) * mix(base, loose * (1 - 0.36 * rain), edge)
    // Load sensitivity keeps total cornering grip from growing with weight transfer.
    const travel = v.wheels[i] * Math.cos(v.pitch) - y * Math.sin(v.roll)
    const load = travel <= -droop + 0.0005 ? 0 : v.load[i]
    const normal = mass * 0.25 * (gravity * Math.cos(v.grade) + 0.00038 * v.speed ** 2) * load
    const cap = normal * mu * clamp(1.08 - 0.08 * load, 0.7, 1.08) * (1 - 0.033 * rough)
    const steer = (front ? v.steer : 0) + (i === v.bentWheel ? v.axle * 0.041 * Math.sign(y) : 0)
    const rolling =
      (paved ? 0.22 : mat === 'gravel' ? 0.47 : 0.92) + edge * (course.id === 0 ? 0.9 : 3.88)
    const r = flat ? radius * 0.82 : radius
    return {
      c: Math.cos(steer),
      s: Math.sin(steer),
      r,
      cap,
      brake: brake * (front ? 1810 : 990) + (hand && !front ? 2650 : 0),
      drag: (r * normal * (rolling + (flat ? 5.8 : 0))) / gravity,
      stiffness: cap * (paved ? 10.8 : 7.5),
      corner: (front ? 6.35 : 6.82) * (1 - edge * 0.32) * (paved ? 1 : mat === 'sand' ? 1.55 : 1.34),
      slide: paved ? 0.19 + rain * 0.055 : 0.125,
    }
  })
}

// Friction brakes can hold the wheel stationary, never drive it backwards.
function resist(momentum: number, impulse: number) {
  return momentum - clamp(momentum, -impulse, impulse)
}

export function advance(course: Course, v: State, u: Input, forward: number, lateral: number) {
  gearbox(v, u, forward)
  const reverse = v.gear < 0
  const gas = reverse ? u.brake * 0.53 : u.throttle
  const brake = reverse ? u.throttle : u.brake
  const ratio = (redline * rpmToRad * radius) / (reverse ? -12 : gears[v.gear])
  v.boost += (gas * clamp((v.rpm - 1650) / 2350, 0, 1) - v.boost) * 0.062
  v.heat = clamp(v.heat + dt * (Math.max(0, v.engine - 0.42) * gas * 0.13 - 0.012), 0, 1)
  const patches = contacts(course, v, brake, u.hand)
  const wheel = v.omega
  let f = forward,
    l = lateral,
    spin = v.spin,
    scrub = 0
  const split = u.hand ? 1 : 0.47
  for (let j = 0; j < steps; j++) {
    const front = (wheel[0] + wheel[1]) * 0.5,
      rear = (wheel[2] + wheel[3]) * 0.5
    const shaft = ratio * mix(rear, front, split)
    const torque = engine(v, gas, ratio, split, shaft)
    // Viscous limited-slip couplings. Each transfer removes the exact
    // torque it gives the slower side. Pulling the handbrake opens the centre.
    const centreCap = 130 + Math.abs(torque) * 0.31
    const centre = u.hand ? 0 : clamp((front - rear) * 46, -centreCap, centreCap)
    const tf = torque * split - centre,
      tr = torque - tf
    const fc = 45 + Math.abs(tf) * 0.26,
      rc = 80 + Math.abs(tr) * 0.33
    const frontDiff = clamp((wheel[0] - wheel[1]) * 14, -fc, fc)
    const rearDiff = clamp((wheel[2] - wheel[3]) * 22, -rc, rc)
    let fx = 0,
      fy = 0,
      yaw = 0
    for (let i = 0; i < 4; i++) {
      const p = patches[i]
      const drive = (i < 2 ? tf : tr) * 0.5 + (i % 2 ? 1 : -1) * (i < 2 ? frontDiff : rearDiff)
      const momentum = inertia * wheel[i] + h * drive
      const brakeImpulse = h * (p.brake + p.drag)
      const free = resist(momentum, brakeImpulse) / inertia
      if (p.cap <= 0) {
        wheel[i] = free
        continue
      }
      const x = f - spin * track[i],
        y = l + spin * arm[i]
      const along = p.c * x + p.s * y,
        across = p.c * y - p.s * x
      // Solve longitudinal slip with tyre reaction included in the wheel
      // speed. This keeps a lightly rolling wheel stable near walking pace.
      const speed = Math.max(3.6, Math.abs(along))
      const slip = (free * p.r - along) / (speed + (h * p.stiffness * p.r ** 2) / inertia)
      const angle = Math.atan2(across, speed)
      const dx = (p.stiffness * slip) / p.cap,
        dy = -p.corner * angle
      // Combined slip shares one friction envelope. Force peaks and then
      // falls back to sliding friction on locked or wildly spinning tyres.
      const demand = Math.sqrt(dx * dx + dy * dy)
      const slide = clamp((demand - 1.6) / 3, 0, 1)
      const scale = (p.cap * (1 - p.slide * slide) * Math.tanh(demand)) / Math.max(demand, 1e-6)
      const long = dx * scale,
        lat = dy * scale
      wheel[i] = resist(momentum - long * p.r * h, brakeImpulse) / inertia
      const a = p.c * long - p.s * lat,
        b = p.s * long + p.c * lat
      fx += a
      fy += b
      yaw += b * arm[i] - a * track[i]
      const excess = Math.abs(wheel[i] * p.r - along) - speed * 0.14
      scrub = Math.max(scrub, excess)
    }
    const onGround = !v.airTicks
    const slope = onGround && (gas > 0.05 || Math.abs(f) > 0.4) ? gravity * Math.sin(v.grade) : 0
    const bank = onGround && Math.abs(f) > 2 ? gravity * Math.sin(v.bank) : 0
    f += h * (fx / mass - 0.0008 * f * Math.abs(f) - slope)
    l += h * (fy / mass - bank)
    spin += (h * yaw) / (mass * 1.43)
  }
  if (brake > 0.25 && !gas && !v.airTicks && Math.hypot(f, l) < 0.09 && Math.abs(spin) < 0.1) {
    f = l = spin = 0
    v.omega.fill(0)
  }
  v.ax += 0.18 * (clamp((f - forward) / dt, -20, 20) - v.ax)
  v.ay += 0.18 * (clamp((l - lateral) / dt, -20, 20) - v.ay)
  v.slip = Math.abs(l) + Math.abs(spin) * 1.6 + Math.min(8, scrub * 0.78)
  return { f, l, spin: clamp(spin * Math.exp(-dt * (Math.abs(f) < 2 ? 6 : 0.42)), -3.2, 3.2) }
}
