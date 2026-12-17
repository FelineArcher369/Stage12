import './handling'
import './contacts'
import { Course, clamp, idle } from '../src/course'
import { Sim, crashTicks, rejoinTicks, initial, dt } from '../src/sim'
import { ghostAt, sample } from '../src/ghost'
import assert from 'node:assert/strict'
for (let i = 0; i < 3; i++) {
  const course = new Course(i)
  for (const night of [false, true]) {
    const sim = new Sim(course, false),
      d = sim.add('test')
    for (let frame = 0; frame < 60 * 300 && d.v.status === 'running'; frame++) {
      const v = d.v,
        look = 5.7 + v.speed * 0.36,
        t = course.at(v.s + look)
      let speed = 32
      // Brake before a narrow, washed-out sector even if the next bend is fast.
      for (let j = 0; j <= 94; j += 8)
        if (course.at(v.s + j).w < 2.36) speed = Math.min(speed, Math.sqrt(400 + j * 8))
      for (const turn of course.turns) {
        if (turn.end < v.s) continue
        const r = (turn.end - turn.start) / Math.abs((turn.angle * Math.PI) / 180)
        speed = Math.min(
          speed,
          Math.sqrt(r * (i === 0 ? 5.2 : 3.6) + Math.max(0, turn.start - v.s - 16) * 7),
        )
      }
      let a = Math.atan2(t.x - v.x, v.z - t.z) - v.a
      a = Math.atan2(Math.sin(a), Math.cos(a))
      d.input = {
        ...idle(),
        auto: true,
        steer: clamp(
          ((a * 5.35) / look + v.speed * v.speed * 0.00024 * a) * ((1 + 0.035 * v.speed) / 0.54),
          -1,
          1,
        ),
        throttle: clamp((speed - v.speed) * 1.1, 0, 1),
        brake: clamp((v.speed - speed) * 0.45, 0, 1),
      }
      sim.tick()
    }
    console.log(i, night, d.v.status, d.v.s, d.v.time, d.v.body, d.v.penalty)
    assert.equal(d.v.status, 'finished')
    assert.equal(d.v.gate, 8)
    sim.free()
  }
}
const sim = new Sim(new Course(0), true)
const a = sim.add('A', 0),
  b = sim.add('B', 2)
b.input = { ...idle(), throttle: 1 }
for (let i = 0; i < 140; i++) sim.tick()
assert(a.v.body > 0 && b.v.body > 0, 'car contact')
sim.place(a, 0, true)
assert.equal(a.v.penalty, 5)
// A sideways impact into an actual lamppost, away from the grid.
const pole = sim.course.obstacles.find((p) => p.kind === 'lamp' && p.d > 0 && p.s === 64)!
const road = sim.course.at(pole.s)
sim.restore(b, { ...b.v, x: road.x, z: road.z, side: 0, s: road.s, vx: 39, vz: 0 })
for (let i = 0; i < 40; i++) sim.tick()
assert.equal(b.v.status, 'running')
assert(b.v.respawnTicks > 0 && !b.body.isEnabled())
const timer = b.v.respawnTicks
sim.place(b, 0, true)
assert.equal(timer, b.v.respawnTicks, 'manual recovery must not bypass the checkpoint')
for (let i = 0; i < timer; i++) sim.tick()
assert(
  Math.abs(b.v.s) < 0.01 && !b.v.body && b.v.immune > 0 && b.body.isEnabled(),
  'first split fallback to start',
)
sim.free()
// A parked car blocks the same line. A driver who chooses the available half can pass.
for (const mode of ['blocked', 'outside', 'ghost', 'noContact']) {
  const duo = new Sim(new Course(1), mode !== 'ghost', mode !== 'noContact')
  const lead = duo.add('lead', 0),
    chase = duo.add('chase', mode === 'outside' ? 3 : 2)
  if (mode === 'noContact') {
    assert(duo.race && !duo.contact)
    assert(
      chase.v.s < lead.v.s && Math.abs(chase.v.side - lead.v.side) < 0.02,
      'the race grid is preserved',
    )
    duo.restore(chase, { ...chase.v, immune: dt })
  }
  if (mode === 'ghost') duo.restore(chase, { ...chase.v, z: 12, s: -12 })
  chase.input = { ...idle(), throttle: 1, auto: true }
  for (let tick = 0; tick < 135; tick++) duo.tick()
  if (mode === 'blocked') {
    assert(chase.v.s < lead.v.s && lead.v.vz < 0, 'rear impact should move the lead driver')
    assert(chase.v.body > 0 && lead.v.body > 0)
  } else {
    assert(chase.v.s > lead.v.s + 4, 'clean pass or ghost')
    assert.equal(chase.v.body, 0)
  }
  console.log(mode, 'gap (m)', (chase.v.s - lead.v.s).toFixed(1), 'damage', chase.v.body.toFixed(2))
  if (mode === 'noContact') {
    assert.equal(lead.v.body, 0)
    duo.place(chase, 0, true)
    assert.equal(chase.v.penalty, 5)
  }
  duo.free()
}
for (let i = 0; i < 3; i++) {
  const c = new Course(i),
    s = new Sim(c, true)
  assert(
    c.path.some((p) => p.w < 2.12),
    'technical section',
  )
  assert(
    c.turns.some((t) => Math.abs(t.angle) >= 130 && t.grade === 1),
    'hairpin',
  )
  const cars = Array.from({ length: 12 }, (_, slot) => s.add(String(slot), slot))
  assert(new Set(cars.map((d) => d.v.z)).size === 6)
  assert(c.path.filter((p) => p.s > 88).every((p) => p.w < 3.94 && p.w > 1.81))
  for (const car of cars) car.input = { ...idle(), throttle: 1, auto: true }
  for (let tick = 0; tick < 210; tick++) s.tick()
  for (const car of cars) {
    assert.equal(car.v.body, 0)
    assert(car.v.speed > 12)
  }
  s.free()
}
// Run the same room state machine against a stepped clock so the end-of-round,
// rematch and retry rules are covered without a twelve-minute wall-clock wait.
import { RaceRoom } from '../server/room'
import { unpack, pack } from '../src/wire'
import { settle } from '../src/sim'
const originalNow = Date.now
let now = 1000
const match = new RaceRoom()
try {
  Date.now = () => now
  for (const id of ['1', '2']) {
    match.peers.set(id, {
      ws: { send() {} } as unknown as WebSocket,
      id,
      ack: 0,
      best: null,
      profile: { name: id, no: +id, paint: +id },
      last: 0,
    })
  }
  match.state.host = '1'
  const host = match.peers.get('1')!
  const spectator = { ...host, id: '3', profile: { name: 'Viewer', no: 1, paint: 0 }, spectator: true }
  match.peers.set('3', spectator)
  const run = (mode: 'race' | 'time') => {
    match.receive(host, { type: 'config', setup: { stage: 1, mode, night: true } })
    match.receive(host, { type: 'start' })
    clearInterval(match.timer)
    now = match.state.start + 60
    match.tick()
    assert.equal(match.state.phase, 'active')
    assert.equal(match.state.players.length, 2)
    assert.equal(match.state.spectators.length, 1)
    assert.equal(match.sim!.contact, mode === 'race')
    assert(!match.sim!.drivers.has(spectator.id))
    match.receive(spectator, { type: 'seat', watch: false })
    match.receive(spectator, { type: 'input', seq: 1, throttle: 1 })
    match.receive(spectator, { type: 'retry' })
    match.receive(spectator, { type: 'recover' })
    assert(spectator.spectator && spectator.ack === 0 && spectator.best === null)
    const sim = match.sim!,
      car = sim.drivers.get('1')!
    const p = sim.course.at(sim.course.length - 0.5)
    sim.restore(
      car,
      settle(
        sim.course,
        {
          ...car.v,
          x: p.x,
          z: p.z,
          s: p.s,
          a: p.a,
          side: 0,
          vx: 14 * Math.sin(p.a),
          vz: -14 * Math.cos(p.a),
          time: 165,
          gate: 7,
          penalty: mode === 'race' ? 5 : 0,
        },
        true,
      ),
    )
    assert.equal(unpack(pack(car.v)).gate, 7)
    now += 110
    match.tick()
    assert.equal(car.v.status, 'finished')
    assert(Math.abs(host.best! - (mode === 'race' ? 170 : 165)) < 0.2)
    assert.equal(match.state.phase, 'active')
  }
  run('race')
  const remaining = match.sim!.drivers.get('2')!
  remaining.v.heat = 0.9999
  remaining.v.engine = 0.85
  match.receive(match.peers.get('2')!, { type: 'input', throttle: 1, seq: 1 })
  now += 60
  match.tick()
  assert(remaining.v.respawnTicks > 0)
  assert.equal(match.state.phase, 'active', 'a crash cannot end a live race')
  for (let step = 0; step < 22; step++) {
    now += 100
    match.tick()
  }
  assert.equal(remaining.v.status, 'running')
  assert(!remaining.v.respawnTicks && !remaining.v.engine)
  now = match.state.deadline
  now += 60
  match.tick()
  assert.equal(remaining.v.status, 'dnf', 'race timeout still applies')
  assert.equal(match.state.phase, 'results')
  match.receive(host, { type: 'return' })
  assert.equal(host.best, null)
  run('time')
  const record = host.best
  match.receive(host, { type: 'retry' })
  assert.equal(match.sim!.drivers.get('1')!.v.time, 0)
  assert.equal(host.best, record)
  now = match.state.deadline
  match.tick()
  assert.equal(String(match.state.phase), 'results')
  match.receive(host, { type: 'return' })
  match.receive(host, { type: 'config', setup: { mode: 'race', collisions: false, camera: 'chase' } })
  for (const peer of match.peers.values()) match.receive(peer, { type: 'seat', watch: true })
  match.receive(host, { type: 'start' })
  assert(!match.sim, 'no drivers means no race')
  match.receive(spectator, { type: 'seat', watch: false })
  match.receive(host, { type: 'start' })
  clearInterval(match.timer)
  const oneCar = match.sim as Sim | undefined
  assert(oneCar?.race && !oneCar.contact)
  assert.equal(oneCar.drivers.size, 1)
  assert.equal(match.state.setup.camera, 'chase')
  match.disconnect(spectator.id)
  assert.equal(String(match.state.phase), 'lobby', 'return to lobby when last driver leaves')
  assert.equal(match.state.spectators.length, 2)
  console.log(
    'Race and time attack results, checkpoint recovery, timeout, retry, penalty and rematch passed',
  )
} finally {
  match.reset()
  Date.now = originalNow
}

// Separate grip, surface, damage and rendering checks keep weather consequential.
function stoppingDistance(rain: number, grip: number) {
  const sim = new Sim(new Course(0, { rain, grip }), false),
    driver = sim.add('driver')
  const start = sim.course.at(40)
  sim.restore(driver, settle(sim.course, { ...driver.v, ...start, gear: 3, vz: -24, speed: 24 }, true))
  driver.input = { ...idle(), brake: 1 }
  let ticks = 0
  while (driver.v.speed > 0.5 && ticks++ < 480) sim.tick()
  assert(ticks < 480 && driver.v.gear > 0, 'braking to a stop should not engage reverse')
  const distance = driver.v.s - start.s
  sim.free()
  return distance
}
const dry = stoppingDistance(0, 100),
  wet = stoppingDistance(100, 100),
  slick = stoppingDistance(100, 70)
console.log('Stopping distances from 86 km/h', { dry, wet, slick })
assert(dry > 19 && dry * 1.18 < wet && slick > wet * 1.18)
function impact(scale: number, collisions = true) {
  const s = new Sim(new Course(0, { damage: scale }), true, collisions),
    driver = s.add('driver')
  const post = s.course.obstacles.find((p) => p.kind === 'lamp' && p.d > 0 && p.s === 64)!
  const p = s.course.at(post.s)
  s.restore(driver, settle(s.course, { ...driver.v, ...p, side: 0, vx: 15, speed: 15 }, true))
  for (let i = 0; i < 47; i++) s.tick()
  const struck = unpack(pack(driver.v))
  console.log(
    'Impact',
    scale,
    struck.s,
    struck.body,
    struck.impactLong,
    struck.impactSide,
    struck.doorR,
    struck.doorL,
  )
  assert(struck.doorR > 0.09 && struck.doorR > struck.doorL, 'contact should dent the struck door')
  s.place(driver, 0, true)
  assert(Math.abs(driver.v.doorR - struck.doorR) < 0.001, 'recovery must not repair dents')
  s.place(driver, 0)
  assert.equal(driver.v.doorR, 0, 'new run begins repaired')
  s.free()
  return struck.doorR
}
assert(impact(150) > impact(50) * 1.6)
assert.equal(impact(100), impact(100, false), 'lamp impact unaffected by car collision rule')
for (let id = 0; id < 3; id++) {
  const c = new Course(id)
  let smooth = 0,
    rough = 0,
    ns = 0,
    nr = 0
  for (let s = 32; s < c.length; s++) {
    const p = c.at(s),
      q = c.at(s - 1)
    const dz = c.relief(s, 0) - c.relief(s - 1, 0)
    if (p.w < 2.2) {
      rough += dz * dz
      nr++
    }
    if (p.w > 2.77) {
      smooth += dz * dz
      ns++
    }
    for (const k of [-1, 1]) {
      assert(p.z + k * 8 * Math.sin(p.a) < q.z + k * 8 * Math.sin(q.a), 'terrain grid folds')
      assert(Math.abs(c.height(s, p.w * k) - c.height(s, (p.w + 0.0001) * k)) < 0.012)
    }
  }
  assert(nr > 200 && ns > 560 && rough / nr > (smooth / ns) * 1.5, 'washed sectors and smooth straights')
}
console.log('Conditions, directional impacts, repair and terrain continuity passed')

// On tarmac a sideways crash at a physical lamp must return the driver to the
// last crossed gate, not the nearest one, without wiping time or extending a race.
for (const race of [true, false]) {
  const c = new Course(0),
    game = new Sim(c, race),
    car = game.add('pilot')
  const last = c.gates[2]
  const lamp = c.obstacles.find(
    (o) => o.kind === 'lamp' && o.d > 0 && o.s > last + 310 && o.s < c.gates[3] - 25,
  )!
  const p = c.at(lamp.s)
  game.restore(
    car,
    settle(
      c,
      {
        ...initial(),
        ...p,
        gate: 3,
        time: 89,
        penalty: 5,
        speed: 36,
        vx: 36 * Math.cos(p.a),
        vz: 36 * Math.sin(p.a),
      },
      true,
    ),
  )
  for (let i = 0; i < 40 && !car.v.respawnTicks; i++) game.tick()
  assert.equal(car.v.respawnTicks, crashTicks)
  assert.equal(car.v.status, 'running')
  const before = sample(car.v)
  const crashedTime = car.v.time
  game.restore(car, unpack(pack(car.v)))
  for (let i = 0; i < crashTicks - 1; i++) game.tick()
  assert.equal(car.v.respawnTicks, 1)
  game.tick()
  assert.equal(car.v.gate, 3)
  assert(Math.abs(car.v.s - last) < 0.15)
  assert.equal(car.v.penalty, 5)
  assert(Math.abs(car.v.time - crashedTime - 2) < 0.001)
  assert.equal(car.v.doorR + car.v.body + car.v.engine + car.v.tyre + car.v.heat, 0)
  assert.equal(car.v.gear, 1)
  assert.equal(car.v.immune, 3)
  assert.equal(car.v.respawnTicks, 0)
  assert(Math.abs(Math.cos(car.v.a - c.at(last).a) - 1) < 0.001)
  const after = sample(car.v)
  assert.equal(ghostAt({ time: after[0], frames: [before, after] }, before[0] + dt)!.s, before[9])
  if (race) {
    const other = game.add('other')
    game.restore(other, { ...car.v, immune: 0 })
    for (let i = 0; i < 205; i++) game.tick()
    assert(car.v.immune > 0 && !other.v.body && !car.v.body, 'overlapping cars stay ghosted')
    game.place(other, 4)
    for (let i = 0; i < 22; i++) game.tick()
    assert(car.v.immune <= 0, 'contact resumes once clear')
  }
  car.input = { ...idle(), auto: true, throttle: 1 }
  for (let j = 0; j < 61; j++) game.tick()
  assert(car.v.s > last + 1 && car.v.speed > 3 && car.v.gate === 3)
  game.free()
}
{
  const c = new Course(0),
    game = new Sim(c, false),
    car = game.add('spin'),
    p = c.at(41)
  const pose = (side: number, a: number) =>
    game.restore(car, settle(c, { ...initial(), ...p, x: p.x + side, side, a }, true))
  pose(0, Math.PI)
  for (let i = 0; i < 600; i++) game.tick()
  assert(Math.cos(car.v.a) < -0.999 && car.v.penalty === 0, 'facing backwards must not trigger recovery')
  pose(p.w + 3.6, -Math.PI / 2)
  for (let i = 0; i < rejoinTicks - 1; i++) game.tick()
  assert.equal(unpack(pack(car.v)).offTicks, rejoinTicks - 1)
  assert(Math.sin(car.v.a) < -0.99 && car.v.penalty === 0)
  game.tick()
  assert.equal(Number(car.v.penalty), 5)
  assert(!car.v.offTicks && Math.abs(car.v.side) < 0.1)
  pose(p.w + 3.6, -Math.PI / 2)
  for (let i = 0; i < 90; i++) game.tick()
  car.input = { ...idle(), throttle: 1 }
  for (let i = 0; i < 55; i++) game.tick()
  assert(
    car.v.offTicks === 0 && !car.v.penalty && Math.sin(car.v.a) < -0.98,
    'a driver can rejoin without snap or penalty',
  )
  game.free()
}
console.log('Checkpoint, shared timer, ghost protection, spin, timed rejoin and self-recovery passed')

import { SpectatorFeed } from '../src/spectator'
const feed = new SpectatorFeed(),
  shown = new Map<string, ReturnType<typeof initial>>()
const state = { ...initial(), s: 58, x: 100, a: Math.PI - 0.02, time: 20 }
feed.push(1000, new Map([['1', state]]))
feed.push(1050, new Map([['1', { ...state, x: 102, a: -Math.PI + 0.02, time: 20.05 }]]))
feed.read(1125, shown)
assert.equal(shown.get('1')!.x, 101)
assert(Math.abs(shown.get('1')!.a - Math.PI) < 0.001, 'smooth wrap at 180 degrees')
feed.push(1100, new Map([['1', { ...initial(), x: 100 }]]))
feed.read(1175, shown)
assert.equal(shown.get('1')!.x, 102, 'do not sweep the camera across a retry')
feed.read(1200, shown)
assert.equal(shown.get('1')!.time, 0)
console.log('Co-driver interpolation, angle wrap and retry passed')

import { interpolatePose, renderPose } from '../src/motion'
import { RaceResolution } from '../src/resolution'

{
  const road = new Course(1)
  const straight = (time: number) => ({
    ...initial(),
    ...road.at(time * 20),
    time,
    speed: 20,
    vz: -20,
  })
  // Every third frame the room acknowledges an extra tick. The displayed
  // car should still move forward at a steady speed between refreshes.
  for (const hz of [30, 60, 120]) {
    let shown: ReturnType<typeof initial> = straight(1)
    let maxError = 0
    for (let i = 1; i <= hz * 2; i++) {
      const time = 1 + i / hz + ((i % 3) - 1) * dt
      const server = straight(time)
      const before = structuredClone(server)
      const next = renderPose(road, shown, server, 1 / hz, 0)
      maxError = Math.max(maxError, Math.abs((shown.z - next.z) * hz - 20))
      assert(next.time >= shown.time)
      assert.deepEqual(server, before, 'presentation must leave game state unchanged')
      shown = next
    }
    assert(maxError < 1, 'unexpected speed jumps at ' + hz + ' Hz: ' + maxError)
  }
  const prev = straight(2)
  const live = straight(2 + dt)
  for (const v of [
    { ...live, x: 8 },
    { ...live, x: 0.3, immune: 3 },
    { ...live, x: 0.3, hit: 0.28 },
    { ...live, x: 0.3, status: 'finished' as const },
    { ...live, x: 0.3, respawnTicks: crashTicks },
    straight(0),
  ])
    assert.deepEqual(renderPose(road, prev, v, dt, 0), v, 'snap to an authoritative discontinuity')
  const angle = renderPose(road, { ...prev, a: Math.PI - 0.01 }, { ...live, a: -Math.PI + 0.01 }, dt, 0)
  assert(Math.cos(angle.a) < -0.9999, 'angle wrap should never spin the camera')
}
{
  const r = new RaceResolution()
  const drive = (hz: number, seconds: number) => {
    for (let i = 0; i < seconds * hz; i++) r.sample(1 / hz, true)
    return r.scale
  }
  r.sample(0.1, true)
  assert.equal(drive(60, 3), 1, 'ignore one long frame')
  assert.equal(drive(30, 2), 0.84)
  assert.equal(drive(30, 3), 0.72)
  assert.equal(drive(52, 4), 0.72, 'avoid oscillating resolution')
  assert.equal(drive(60, 28), 1, 'restore image quality after sustained stable frames')
  drive(35, 5)
  assert.equal(r.sample(dt, false), 1, 'full resolution outside multiplayer')
}
console.log('Multiplayer motion, resets and adaptive resolution passed')

{
  const from = { ...initial(), time: 8, z: -80, a: Math.PI - 0.03 }
  const to = { ...from, time: 8 + dt, z: -80.5, a: -Math.PI + 0.03 }
  const half = interpolatePose(from, to, 0.5)
  assert.equal(half.z, -80.25)
  assert(Math.cos(half.a) < -0.99999)
  assert.equal(interpolatePose(from, { ...to, time: 0 }, 0.5), from)
  assert.equal(interpolatePose(from, { ...to, penalty: 5 }, 0.5), from)
}
{
  // The room uses Unix time. The viewer uses an independent monotonic
  // clock. Simulate jitter, a long pause and a driver retry.
  const stream = new SpectatorFeed()
  const out = new Map<string, ReturnType<typeof initial>>()
  const send = (elapsed: number, arrival: number) =>
    stream.push(
      1797000000000 + elapsed,
      new Map([['pilot', { ...initial(), time: elapsed / 1000, z: -elapsed * 0.025 }]]),
      arrival,
    )
  let last = 0
  for (let i = 0; i < 30; i++) {
    const jitter = [0, 15, 5, 24][i % 4]
    send(i * 50, i * 50 + jitter)
    for (const offset of [25, 40]) {
      stream.read(i * 50 + offset, out)
      const next = out.get('pilot')!.time
      assert(next >= last && next - last < 0.06, 'co-driver playback must advance smoothly')
      last = next
    }
  }
  assert(last > 1.25)
  send(5000, 5030)
  stream.read(5035, out)
  assert.equal(out.get('pilot')!.time, 5)
  stream.clear()
  send(0, 5900)
  stream.read(5901, out)
  assert.equal(out.get('pilot')!.time, 0)
}
console.log('High-refresh interpolation and delayed passenger playback passed')
