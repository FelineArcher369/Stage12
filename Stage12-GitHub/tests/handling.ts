import assert from 'node:assert/strict'
import { Course, idle, type Input } from '../src/course'
import { Sim, dt, initial, settle } from '../src/sim'
import { droop, radius } from '../src/vehicle'
import { pack, unpack } from '../src/wire'
import { ghostAt, sample } from '../src/ghost'

// Hold route progress on a specific surface while measuring world-space
// displacement. These tests still run the game's full collision and tyre step.
function pad(speed = 0, gear = 1, rain = 0, damage = 100) {
  const road = new Course(0, { rain, damage })
  road.height = () => 0
  road.at = (s) => ({ s, x: 0, y: 0, z: -s, a: 0, w: 10000 })
  road.project = (x) => ({ ...road.at(100), side: x })
  road.obstacles = []
  road.walls = []
  road.structures = []
  road.gates = [1e6]
  const sim = new Sim(road, false)
  const d = sim.add('pad')
  sim.restore(d, {
    ...initial(),
    s: 100,
    gear,
    speed,
    vz: -speed,
    rpm: speed ? (7950 * speed) / (gear === 3 ? 32 : 24) : 1050,
  })
  function run(ticks: number, input: Partial<Input> = {}) {
    d.input = { ...idle(), ...input }
    for (let i = 0; i < ticks; i++) sim.tick()
    return d.v
  }
  return { sim, d, run }
}

function launch(gear: number, auto = false, target = 50) {
  const { sim, d, run } = pad(0, gear)
  let ticks = 0
  while (d.v.speed * 3.6 < target && ticks < 900) {
    run(1, { throttle: 1, auto })
    ticks++
    assert(d.v.rpm >= 1050 && d.v.rpm <= 8350)
    if (d.v.lock > 0) assert.equal(d.v.clutch, 0)
  }
  assert(ticks < 900)
  if (auto) assert(d.v.gear >= 3)
  else assert.equal(d.v.gear, gear)
  sim.free()
  return ticks * dt
}
const starts = [1, 2, 3, 4, 5, 6].map((gear) => launch(gear))
for (let i = 1; i < starts.length; i++) assert(starts[i] > starts[i - 1])
assert(starts[0] < 2.5 && starts[5] > starts[0] * 3)
const sprint = launch(1, true, 100)
assert(sprint > 3 && sprint < 5.5 && sprint < launch(3, false, 100))
console.log('0–50 km/h by gear and automatic 0–100 (s)', starts, sprint)

{
  const { sim, d, run } = pad(0, 1, 100)
  run(70, { throttle: 1 })
  assert(Math.max(...d.v.omega) * radius > d.v.speed + 1, 'full throttle breaks traction on wet tarmac')
  assert(d.v.load[2] > d.v.load[0], 'rearward load transfer')
  const packet = JSON.parse(JSON.stringify(pack(d.v)))
  const decoded = unpack(packet)
  assert.deepEqual(pack(decoded), packet)
  const witness = pad(0, 1, 100)
  witness.sim.restore(witness.d, decoded)
  run(12, { throttle: 0.65, steer: 0.15 })
  witness.run(12, { throttle: 0.65, steer: 0.15 })
  assert(Math.hypot(d.v.x - witness.d.v.x, d.v.z - witness.d.v.z) < 0.025, 'prediction over 12 ticks')
  assert.deepEqual(pack(decoded), packet, 'replay cannot mutate a received snapshot')
  const ghost = ghostAt({ time: d.v.time, frames: [sample(decoded), sample(d.v)] }, d.v.time)!
  for (let i = 0; i < 4; i++) assert(Math.abs(ghost.omega[i] - d.v.omega[i]) < 1e-6)
  sim.place(d, 0, true)
  assert(!d.v.omega.some(Boolean) && !d.v.clutch && !d.v.rollRate && !d.v.pitchRate)
  witness.sim.free()
  sim.free()
}
function braking(brake: number, rain: number) {
  const { sim, d, run } = pad(100 / 3.6, 3, rain)
  let locked = false
  for (let t = 0; t < 420 && d.v.speed; t++) {
    run(1, { brake, auto: true })
    if (d.v.speed > 5 && !d.v.omega.some(Boolean)) locked = true
    if (t === 25) assert(d.v.load[0] > d.v.load[2] && d.v.pitch < 0)
  }
  assert(d.v.gear > 0 && d.v.speed === 0)
  const distance = -d.v.z
  run(110, { brake: 1 })
  assert(d.v.gear < 0 && d.v.vz > 2 && d.v.omega[0] < 0)
  run(130, { throttle: 1 })
  assert(d.v.gear === 1 && d.v.vz < 0)
  sim.free()
  return { distance, locked }
}
const full = braking(1, 0),
  threshold = braking(0.85, 0),
  wet = braking(1, 100)
assert(full.locked && !threshold.locked && threshold.distance < full.distance)
assert(wet.locked && wet.distance > full.distance * 1.2)
console.log('100–0 km/h (m)', { full, threshold, wet })

{
  const { sim, d, run } = pad(20, 2)
  run(1, { shift: -1 })
  assert.equal(d.v.gear, 2, 'refuse a downshift that would over-rev first')
  run(18, { hand: true })
  assert(d.v.omega[0] > 28 && d.v.omega[1] > 28)
  assert(d.v.omega[2] === 0 && d.v.omega[3] === 0, 'only the rear axle locks')
  run(28, { throttle: 0.32, steer: 0.28 })
  assert(d.v.omega.every((w) => w > 0))
  assert(
    d.v.omega[0] > d.v.omega[1] && d.v.load[0] > d.v.load[1],
    'outside wheel rolls faster and carries more load',
  )
  sim.free()
}
function drop(height: number, damage = 100) {
  const { sim, d, run } = pad(20, 2, 0, damage)
  d.v.y = height
  d.v.wheels.fill(-droop)
  run(12, { brake: 1, steer: 1 })
  assert(d.v.airTicks === 12 && !d.v.load.some(Boolean))
  assert(
    d.v.speed > 19.9 && !d.v.spin && d.v.omega.every((w) => w * radius < 12),
    'no tyre forces on the chassis during flight',
  )
  if (height >= 2) {
    run(12, { brake: 1, steer: 1 })
    assert(d.v.airTicks > 20 && d.v.omega.every((w) => w === 0), 'wheels lock in mid-air')
  }
  run(150)
  assert(d.v.y > -0.002 && d.v.y < 0.002 && Math.abs(d.v.vy) < 0.01, 'suspension settles')
  assert(!d.v.respawnTicks)
  const result = d.v.axle
  sim.free()
  return result
}
assert.equal(drop(0.5), 0)
assert(drop(2, 50) > 0 && drop(2, 150) > drop(2, 50) * 2.5)

// Launch from the actual forest crest and let the four suspension contacts settle again.
{
  const c = new Course(1),
    sim = new Sim(c, false),
    d = sim.add('crest')
  const p = c.at(2608)
  sim.restore(
    d,
    settle(
      c,
      {
        ...initial(),
        ...p,
        gate: 5,
        gear: 4,
        rpm: 5600,
        speed: 28,
        vx: 28 * Math.sin(p.a),
        vz: -28 * Math.cos(p.a),
      },
      true,
    ),
  )
  d.v.vy = d.v.speed * Math.tan(d.v.grade)
  let air = 0
  for (let i = 0; i < 160; i++) {
    sim.tick()
    air = Math.max(air, d.v.airTicks)
  }
  assert(air > 12 && d.v.airTicks === 0 && d.v.load.some((n) => n > 0) && !d.v.respawnTicks)
  console.log('Forest crest flight (s)', air * dt)
  sim.free()
}
console.log('Wheel slip, braking, differentials, suspension, landing damage and prediction passed')
