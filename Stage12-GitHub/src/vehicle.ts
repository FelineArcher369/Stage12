import { clamp, type Course } from './course'
import type { State } from './sim'

// Distances in metres, speeds in m/s and angles in radians. Wheel order is FL, FR, RL, RR.
export const handlingVersion = '4'
export const roomVersion = '5'
export const dt = 1 / 60,
  mass = 1240,
  radius = 0.347,
  gravity = 9.81
export const arm = [1.275, 1.275, -1.275, -1.275]
export const track = [-0.866, 0.866, -0.866, 0.866]
export const droop = 0.126,
  bump = 0.104
const staticLoad = (mass * gravity) / 4

export function runningGear() {
  return {
    omega: [0, 0, 0, 0], // wheel speeds in rad/s
    load: [1, 1, 1, 1], // fraction of static corner weight
    clutch: 0,
    pitchRate: 0,
    rollRate: 0,
    grade: 0,
    airTicks: 0,
  }
}

// Sample the actual four tyre patches. The body has separate heave, pitch and roll
// inertia. The tyres do not inherit roll from the shell in the renderer.
export function settle(course: Course, v: State, parked = false) {
  const q = course.at(v.s),
    sc = Math.sin(v.a - q.a),
    cc = Math.cos(v.a - q.a)
  const road = arm.map((x, i) =>
    course.height(v.s + x * cc - track[i] * sc, v.side + x * sc + track[i] * cc),
  )
  const [fl, fr, rl, rr] = road
  const grade = Math.atan((fl + fr - rl - rr) / 5.1)
  const bank = Math.atan((fr + rr - fl - rl) / 3.464)
  const centre = (fl + fr + rl + rr) * 0.25
  if (parked) {
    v.pitch = v.grade = grade
    v.roll = v.bank = bank
    v.y = centre
    v.vy = v.rollRate = v.pitchRate = v.airTicks = 0
    v.load.fill(1)
  } else {
    const pitch = Math.sin(v.pitch),
      roll = Math.sin(v.roll),
      up = Math.cos(v.pitch)
    const f = v.vx * Math.sin(v.a) - v.vz * Math.cos(v.a)
    const l = v.vx * Math.cos(v.a) + v.vz * Math.sin(v.a)
    v.grade += (grade - v.grade) * 0.32
    v.bank += (bank - v.bank) * 0.32
    const slopeSpeed = f * Math.tan(v.grade) + l * Math.tan(v.bank)
    let support = 0,
      pitchMoment = 0,
      rollMoment = 0
    let first = 0
    for (let i = 0; i < 4; i++) {
      const x = arm[i],
        y = track[i]
      const mount = v.y + x * pitch + y * roll
      const vertical = v.vy + x * v.pitchRate + y * v.rollRate
      const travel = road[i] - mount - dt * vertical
      // A hanging wheel no longer measures the underlying surface speed.
      const last = v.wheels[i] * up - y * roll
      const groundSpeed =
        last <= -droop + 0.001 || last >= bump - 0.001 ? slopeSpeed : (road[i] - mount - last) / dt
      const compressionRate = clamp(groundSpeed - vertical, -3.5, 4.5)
      const damper = (compressionRate > 0 ? 2650 : 3500) * compressionRate
      const spring = staticLoad + travel * 31400 + Math.max(0, travel - 0.079) * 178000
      const normal = travel <= -droop ? 0 : clamp(spring + damper, 0, 8 * staticLoad)
      v.load[i] = normal / staticLoad
      if (v.load[i] > v.load[first]) first = i
      support += normal
      pitchMoment += x * normal
      rollMoment += y * normal
    }
    if (!support) {
      v.airTicks++
    } else {
      // A landing is one event. Use closing speed normal to the slope so
      // following a fast downhill road does not count as a vertical fall.
      const closing = (slopeSpeed - v.vy) * Math.cos(v.grade) * Math.cos(v.bank)
      if (v.airTicks >= 6 && closing > 4.6) {
        const severity = Math.min(2, (closing * closing - 4.6 ** 2) / 125) * course.damage
        v.body += severity * 0.7
        v.axle += severity
        if (Math.abs(v.roll - bank) > 0.05) {
          if (v.tyre < 1) v.bentWheel = first
          v.tyre += severity * 0.45
        }
        v.hit = Math.max(v.hit, 0.22)
      }
      v.airTicks = 0
    }
    // Centre of mass is about half a metre above the contact plane.
    const transfer = support ? mass * 0.49 : 0
    v.pitchRate += (dt * (pitchMoment + transfer * v.ax)) / 1710
    v.rollRate += (dt * (rollMoment + transfer * v.ay)) / 780
    if (!support) {
      const decay = Math.exp(-dt * 0.82)
      v.pitchRate *= decay
      v.rollRate *= decay
    }
    v.pitch += dt * v.pitchRate
    v.roll += dt * v.rollRate
    // Rapier resolves planar collisions. Limit the attitude at very steep
    // runoff edges rather than letting a planar car rotate through the road.
    if (Math.abs(v.pitch) > 0.49) {
      v.pitch = Math.sign(v.pitch) * 0.49
      v.pitchRate = 0
    }
    if (Math.abs(v.roll) > 0.62) {
      v.roll = Math.sign(v.roll) * 0.62
      v.rollRate = 0
    }
    v.vy += dt * (support / mass - gravity)
    v.y += dt * v.vy
    if (v.y < centre - bump) {
      v.y = centre - bump
      v.vy = Math.max(v.vy, slopeSpeed)
    }
  }
  const roll = Math.sin(v.roll),
    pitch = Math.sin(v.pitch),
    up = Math.cos(v.pitch)
  for (let i = 0; i < 4; i++) {
    const side = track[i] * roll
    const travel = road[i] - v.y - arm[i] * pitch - side
    v.wheels[i] = (clamp(travel, -droop, bump) + side) / up
  }
  return v
}
