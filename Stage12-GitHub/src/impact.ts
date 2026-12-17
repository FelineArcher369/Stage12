import type R from '@dimforge/rapier3d'
import { clamp } from './course'
import type { State } from './sim'
import { dt, mass } from './vehicle'

export const Impact = { wall: 1, rock: 2, wood: 3, metal: 4, car: 5 } as const

// Rapier may split a single contact across several panels at a wall seam.
// Use total change of velocity for severity and the pressure centre for location.
// This also avoids adding two opposing impulses when wedged between walls.
export function resolveContact(
  world: R.World,
  shape: R.Collider,
  v: State,
  materials: Map<number, number>,
  beforeX: number,
  beforeZ: number,
  afterX: number,
  afterZ: number,
  damage: number,
) {
  const delta = Math.hypot(afterX - beforeX, afterZ - beforeZ)
  v.scrape = Math.max(0, v.scrape - dt * 7)
  if (delta < 0.002) return
  let sx = 0,
    sz = 0,
    weight = 0,
    largest = 0,
    kind = 0,
    shear = 0
  world.contactPairsWith(shape, (other) => {
    world.contactPair(shape, other, (pair, flipped) => {
      let force = 0,
        cx = 0,
        cz = 0
      for (let j = 0; j < pair.numContacts(); j++) {
        const impulse = pair.contactImpulse(j) / mass
        if (impulse <= 0) continue
        const p = flipped ? pair.localContactPoint2(j) : pair.localContactPoint1(j)
        if (!p) continue
        cx += p.x * impulse
        cz -= p.z * impulse
        force += impulse
      }
      if (!force) return
      // A wedged car can press on the opposite wall too. Only the
      // manifolds that resist this motion locate the strike.
      const n = pair.normal()
      const resisted = (flipped ? -1 : 1) * (n.x * (beforeX - afterX) + n.z * (beforeZ - afterZ))
      if (resisted <= 0) return
      weight += force
      sx += cx
      sz += cz
      if (force > largest) {
        largest = force
        kind = materials.get(other.handle) ?? Impact.car
        const rival = other.parent()?.linvel()
        shear = Math.abs((beforeX - (rival?.x ?? 0)) * n.z - (beforeZ - (rival?.z ?? 0)) * n.x)
      }
    })
  })
  if (!weight) return
  const across = clamp(sx / (0.9 * weight), -1, 1)
  const along = clamp(sz / (1.95 * weight), -1, 1)
  const sideHit = clamp(1 - Math.abs(along) * 1.16, 0, 1)
  // A glancing contact can have almost no normal impulse. Sustained friction
  // scuffs the paint, but doesn't keep damaging a stationary car.
  const rubbing = shear > 2.3 && delta > 0.012
  const touch = rubbing && !v.scrape && !v.hit
  if (rubbing) v.scrape = Math.max(v.scrape, clamp(0.25 + shear / 38, 0, 1))
  const samePatch =
    Math.abs(v.impactSide - across) < 0.72 &&
    Math.abs(v.impactLong - along) < 0.68 &&
    v.impactKind === kind
  const struck =
    (delta >= 0.47 && (!samePatch || v.hit <= 0 || delta > Math.max(1.8, v.impactSpeed * 0.72))) || touch
  if (!struck && !rubbing) return
  if (struck || !v.hit) {
    v.impactLong = along
    v.impactSide = across
    v.impactKind = kind
  }
  const load = Math.min(delta, weight * 1.16)
  const scrape = rubbing ? Math.min(0.0018, shear * Math.min(delta, 0.22) * 0.00032) * damage : 0
  const severity = struck
    ? (Math.pow(Math.max(0, load - 1.75) / 20, 1.18) + 0.005 * Math.min(1, load)) * damage
    : 0
  const mark = severity + scrape + (struck ? (0.017 + Math.min(0.032, load * 0.009)) * damage : 0)
  const nose = clamp(0.5 + 0.99 * along, 0, 1)
  const left = 0.5 - 0.5 * across
  const crush = (n: number, t: number) => Math.min(1.24, n + mark * t)
  const end = 1 - sideHit
  v.dentFL = crush(v.dentFL, end * nose * (0.13 + 1.6 * left))
  v.dentFR = crush(v.dentFR, end * nose * (1.73 - 1.6 * left))
  v.dentRL = crush(v.dentRL, end * (1 - nose) * (0.13 + 1.6 * left))
  v.dentRR = crush(v.dentRR, end * (1 - nose) * (1.73 - 1.6 * left))
  v.doorL = crush(v.doorL, 1.64 * sideHit * left)
  v.doorR = crush(v.doorR, 1.64 * sideHit * (1 - left))
  v.body += severity + scrape * 0.16
  if (!struck) return
  v.strike++
  v.impactSpeed = load
  v.hit = clamp(0.13 + load * 0.013, 0.14, 0.28)
  if (v.tyre < 1 && (load > 3.5 || v.bentWheel < 0) && (sideHit > 0.12 || Math.abs(across) > 0.19))
    v.bentWheel = (along < 0 ? 2 : 0) + (across > 0 ? 1 : 0)
  v.engine += severity * (0.16 + 0.92 * Math.max(0, along))
  v.axle += severity * (1.08 - 0.7 * Math.abs(along))
  v.tyre += severity * (1.5 - 1.1 * Math.abs(along))
  v.lamps += severity * Math.max(0, along) * 2.6
  // The chassis pitches into the load, then the four springs rebound.
  v.pitchRate -= along * Math.min(load * 0.042, 1.1)
  v.rollRate -= across * Math.min(load * 0.059, 1.3)
}
