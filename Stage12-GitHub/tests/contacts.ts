import assert from 'node:assert/strict'
import { Course, offset } from '../src/course'
import { Sim, initial, settle } from '../src/sim'
import { Impact } from '../src/impact'
import { pack, unpack } from '../src/wire'

// These are the actual generated roads and colliders, including the seams
// between parapet segments. Approach in the local frame of each bend.
let samples = 0
for (const id of [0, 1, 2]) {
  const course = new Course(id)
  const sim = new Sim(course, false)
  const car = sim.add('probe')
  const hit = (s: number, k: number, speed: number, side = 0, angle = Math.PI / 2, reverse = false) => {
    const road = course.at(s)
    const a = road.a + angle * k
    sim.restore(
      car,
      settle(
        course,
        {
          ...initial(),
          ...offset(road, side),
          side,
          gate: course.gates.filter((g) => g < s).length,
          a: a + (reverse ? Math.PI : 0),
          vx: speed * Math.sin(a),
          vz: -speed * Math.cos(a),
          speed,
          gear: 3,
        },
        true,
      ),
    )
    for (let step = 0; step < 95 && !car.v.strike; step++) sim.tick()
    const v = car.v
    assert(
      v.strike > 0 && v.hit > 0 && v.body > 0,
      'missed contact on stage ' + id + ' at ' + s + ' m and ' + speed + ' m/s',
    )
    assert(v.impactSpeed > 0 && Number.isFinite(v.body))
    return v
  }

  for (const { s, side: k } of course.walls.filter((_, i) => i % 5 === 0)) {
    for (const speed of [3, 24, 58]) {
      const v = hit(s, k, speed, k * (course.at(s).w - 2.4))
      assert.equal(v.impactKind, Impact.wall)
      samples++
    }
  }
  if (id === 0) {
    assert.equal(hit(5, 1, 12).impactKind, Impact.wall, 'city storefront')
    const s = 1260,
      side = course.at(s).w - 2.4
    const tap = hit(s, 1, 1.5, side)
    assert(tap.body < 0.02 && tap.impactLong > 0.8)
    const damage = tap.body
    for (let i = 0; i < 100; i++) sim.tick()
    assert(car.v.body - damage < 0.01 && !car.v.respawnTicks, 'a resting car must not accumulate damage')
    const back = hit(s, 1, 4, side, Math.PI / 2, true)
    assert(back.impactLong < -0.8 && back.dentRL + back.dentRR > back.dentFL + back.dentFR)
    const glancing = hit(s, 1, 25, course.at(s).w - 1.13, 0.02)
    assert(glancing.scrape > 0 && glancing.dentFR > glancing.dentFL && glancing.body < 0.025)
    const data = pack(glancing)
    const decoded = unpack(data)
    assert.deepEqual(pack(decoded), data)
    assert.equal(decoded.strike, glancing.strike)
    assert(decoded.scrape > 0 && decoded.impactSide > 0.9)
    const severe = hit(s, 1, 36, side)
    assert(severe.respawnTicks > 0)
    const gate = severe.gate
    for (let i = severe.respawnTicks; i > 0; i--) sim.tick()
    assert(Math.abs(car.v.s - course.gates[gate - 1]) < 0.001)
    assert.equal(car.v.body + car.v.scrape + car.v.hit + car.v.strike, 0)
  }
  if (id === 1) {
    const wedged = hit(943, -1, 1.5, -(course.at(943).w - 2.4))
    assert(wedged.body < 0.02 && !wedged.respawnTicks, 'opposing bridge impulses do not multiply damage')
    assert(wedged.impactLong > 0.9, 'the nose hit first, even between two walls')
    assert.equal(hit(8, 1, 25).impactKind, Impact.rock)
    assert.equal(hit(8, -1, 25).impactKind, Impact.wood)
  }
  if (id === 2) assert.equal(hit(75, -1, 12).impactKind, Impact.wood, 'beach building')
  sim.free()
}
assert(samples > 150)
console.log(
  samples,
  'wall approaches, facade, tree, rock, scrape, reverse, network and recovery checks passed',
)
