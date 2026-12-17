import { clamp, mix, type Course } from './course'
import type { State } from './sim'

// Sample movement between fixed ticks. Never interpolate discrete race
// events or take the long path across the heading wrap.
export function interpolatePose(a: State, b: State, t: number) {
  if (t >= 1) return b
  if (
    t <= 0 ||
    b.time < a.time ||
    b.immune > a.immune + 1 ||
    b.penalty !== a.penalty ||
    !!a.respawnTicks !== !!b.respawnTicks ||
    Math.hypot(b.x - a.x, b.z - a.z) > 11
  )
    return a
  const pose = { ...a }
  for (const key of [
    'x',
    'y',
    'z',
    's',
    'side',
    'time',
    'vx',
    'vz',
    'speed',
    'spin',
    'ax',
    'ay',
    'rpm',
    'steer',
    'pitch',
    'roll',
    'bank',
  ] as const)
    pose[key] = mix(a[key], b[key], t)
  const angle = b.a - a.a
  pose.a += Math.atan2(Math.sin(angle), Math.cos(angle)) * t
  pose.omega = a.omega.map((w, i) => mix(w, b.omega[i], t))
  pose.load = a.load.map((w, i) => mix(w, b.load[i], t))
  pose.wheels = a.wheels.map((wheel, i) => mix(wheel, b.wheels[i], t))
  return pose
}

// Acknowledgements arrive at 20 Hz and can change how many physics ticks are
// replayed. Keep a continuous clock for presentation only. A packet arriving a
// tick early or late should not move the chase camera an entire tick in one frame.
export function renderPose(
  course: Course,
  previous: State | undefined,
  v: State,
  delta: number,
  remainder: number,
): State {
  const pose = { ...v }
  if (
    !previous ||
    !v.time ||
    delta >= 0.1 ||
    v.status !== 'running' ||
    previous.status !== 'running' ||
    v.respawnTicks ||
    previous.respawnTicks ||
    v.immune > previous.immune + 1 ||
    v.penalty !== previous.penalty ||
    v.hit > previous.hit + 0.08 ||
    Math.abs(v.time + remainder - previous.time - delta) > 0.22
  )
    return pose

  const now = previous.time + delta
  const target = v.time + remainder
  // Limit extrapolation on a stalled connection. Close the remaining gap
  // gradually as updates resume, including on high refresh rate displays.
  pose.time = clamp(mix(now, target, 1 - Math.exp(-delta * 5)), target - 0.09, target + 0.09)
  const lead = pose.time - v.time
  const x = previous.x + (previous.vx + v.vx) * delta * 0.5
  const z = previous.z + (previous.vz + v.vz) * delta * 0.5
  const dx = v.x + lead * v.vx - x
  const dz = v.z + lead * v.vz - z
  const error = Math.hypot(dx, dz)
  if (error > 3) return { ...v }
  const k = 1 - Math.exp(-delta * (12 + 16 * error))
  pose.x = x + dx * k
  pose.z = z + dz * k
  const angle = previous.a + (previous.spin + v.spin) * delta * 0.5
  const diff = v.a + lead * v.spin - angle
  pose.a = angle + Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-delta * 20))

  // Suspension is replicated at a lower rate than the display. Filter the
  // small attitude corrections without delaying steering or contact physics.
  const suspension = 1 - Math.exp(-delta * 24)
  pose.pitch = mix(previous.pitch, v.pitch, suspension)
  pose.roll = mix(previous.roll, v.roll, suspension)
  pose.bank = mix(previous.bank, v.bank, suspension)
  pose.wheels = previous.wheels.map((w, i) => mix(w, v.wheels[i], suspension))

  // Carry suspension clearance over the corrected road position on slopes.
  const road = course.project(pose.x, pose.z, v.s)
  pose.s = road.s
  pose.side = road.side
  pose.y += course.height(road.s, road.side) - course.height(v.s, v.side)
  return pose
}
