import R from '@dimforge/rapier3d'
import { clamp, random, tunnel } from '../course'
import type { Sim, State } from '../sim'

// End the ray on the rendered shop front even though buildings are outside
// the driveable verge and don't need physics bodies.
export type Facade = { s: number; x: number; z: number; nx: number; nz: number; half: number }
export type Surroundings = { facades: Facade[]; night: boolean }
const soundSpeed = 343
const reach = 36
const distances = [3, 10, 22, reach]

export function trace(sim: Sim, walls: Facade[], v: State, dx: number, dz: number, range: number) {
  // Rapier uses planar collisions here. Only intersect solid scenery, never
  // the listener, their car or another driver on the starting grid.
  const hit = sim.world.castRay(
    new R.Ray({ x: v.x, y: 0, z: v.z }, { x: dx, y: 0, z: dz }),
    range,
    true,
    undefined,
    0x00020001,
  )
  let distance = range,
    strength = 0
  if (hit) {
    distance = hit.timeOfImpact
    const wall = hit.collider.shapeType() === R.ShapeType.Cuboid
    strength = wall ? 0.94 : hit.collider.radius() > 0.45 ? 0.58 : 0.12
  }
  for (const wall of walls) {
    if (Math.abs(wall.s - v.s) > 2 * range + 18) continue
    const dot = dx * wall.nx + dz * wall.nz
    if (Math.abs(dot) < 0.001) continue
    const x = wall.x - v.x,
      z = wall.z - v.z
    const t = (x * wall.nx + z * wall.nz) / dot
    if (t <= 0 || t >= distance) continue
    if (Math.abs((x - dx * t) * wall.nz - (z - dz * t) * wall.nx) <= wall.half) {
      distance = t
      strength = 0.82
    }
  }
  return { distance, strength }
}

// Steer energy between fixed round-trip delays. Moving a live delay head
// every time a ray crosses a tree would bend the pitch of the exhaust.
function sideBank(ctx: BaseAudioContext, input: AudioNode, out: AudioNode, side: number) {
  const pan = ctx.createStereoPanner()
  pan.pan.value = side * 0.82
  pan.connect(out)
  const taps = distances.map((metres) => {
    const delay = ctx.createDelay(0.25),
      gain = ctx.createGain()
    delay.delayTime.value = (2 * metres) / soundSpeed
    gain.gain.value = 0
    input.connect(delay).connect(gain).connect(pan)
    return gain.gain
  })
  return { side, taps }
}

export class Reflections {
  private banks
  private tail
  private color
  private enabled = false
  constructor(
    ctx: BaseAudioContext,
    private source: AudioNode,
    out: AudioNode,
  ) {
    this.color = ctx.createBiquadFilter()
    this.color.frequency.value = 3000
    this.color.Q.value = -3
    this.banks = [-1, 1].map((side) => sideBank(ctx, this.color, out, side))
    // A short diffuse stereo tail follows the individual first bounces.
    const rng = random(257),
      n = Math.floor(ctx.sampleRate * 0.72)
    const impulse = ctx.createBuffer(2, n, ctx.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch)
      let energy = 0
      for (let i = Math.floor(0.036 * ctx.sampleRate); i < n; i++) {
        const t = i / ctx.sampleRate - 0.036
        data[i] = (rng() * 2 - 1) * Math.min(1, t * 50) * Math.exp(-t * 9)
        energy += data[i] ** 2
      }
      for (let i = 0; i < n; i++) data[i] /= Math.sqrt(energy)
    }
    const diffuser = ctx.createConvolver()
    diffuser.normalize = false
    diffuser.buffer = impulse
    this.tail = ctx.createGain()
    this.tail.gain.value = 0
    this.color.connect(diffuser).connect(this.tail).connect(out)
  }
  update(now: number, v: State, sim: Sim, walls: Facade[], inside: boolean, enabled: boolean) {
    if (enabled !== this.enabled) {
      if (enabled) this.source.connect(this.color)
      else this.source.disconnect(this.color)
      this.enabled = enabled
    } else if (!enabled) return
    const enclosed = tunnel(sim.course.id, v.s)
    const amount = (inside ? 0.52 : 1) * (enclosed ? 0.34 : 0.23)
    this.color.frequency.setTargetAtTime(inside ? 1050 : enclosed ? 3900 : 2450, now, 0.055)
    let energy = 0
    for (const { side, taps } of this.banks) {
      const level = [0, 0, 0, 0]
      if (enabled)
        for (const offset of [-0.86, 0, 0.86]) {
          const dx = side * Math.cos(v.a + offset),
            dz = side * Math.sin(v.a + offset)
          const { distance, strength } = trace(sim, walls, v, dx, dz, reach)
          if (!strength) continue
          const gain = strength * (1 - distance / reach) * (offset ? 0.28 : 0.44)
          let i = 0
          while (i < distances.length - 2 && distance > distances[i + 1]) i++
          const blend = clamp((distance - distances[i]) / (distances[i + 1] - distances[i]), 0, 1)
          level[i] += gain * (1 - blend)
          level[i + 1] += gain * blend
          energy += gain
        }
      taps.forEach((tap, i) => tap.setTargetAtTime(amount * level[i], now, 0.058))
    }
    this.tail.gain.setTargetAtTime(amount * energy * (enclosed ? 0.61 : 0.29), now, 0.095)
  }
}

export function passBy(v: State, car: State, sim: Sim, scene: Surroundings, tracing: boolean) {
  const x = car.x - v.x,
    z = car.z - v.z
  const d = Math.max(0.01, Math.hypot(x, z))
  const closing = ((v.vx - car.vx) * x + (v.vz - car.vz) * z) / d
  const hidden = tracing && trace(sim, scene.facades, v, x / d, z / d, d).strength > 0.25
  return {
    pan: clamp((x * Math.cos(v.a) + z * Math.sin(v.a)) / Math.max(2, d), -1, 1),
    rate: (car.rpm / 3000) * clamp(1 + closing / soundSpeed, 0.72, 1.36),
    level: ((hidden ? 0.11 : 0.49) * (0.54 + 0.46 * car.boost)) / (1 + d * 0.13),
    cutoff: hidden ? 460 : 3800 / (1 + d * 0.044),
  }
}
