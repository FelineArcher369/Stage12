import { clamp, mix } from './course'
import type { State } from './sim'

type Snapshot = { time: number; cars: Map<string, State> }

// The room sends a frame every 50 ms. Render two frames behind so the
// passenger camera follows the same suspension and steering as the driver.
export class SpectatorFeed {
  private frames: Snapshot[] = []
  clear() {
    this.frames.length = 0
  }
  push(time: number, cars: Map<string, State>) {
    this.frames.push({ time, cars: new Map(cars) })
    if (this.frames.length > 8) this.frames.shift()
  }
  read(now: number, output: Map<string, State>) {
    const time = now - 100
    const frames = this.frames
    while (frames.length > 1 && frames[1].time <= time) frames.shift()
    const [a, b] = frames
    if (!a) return
    const t = b ? clamp((time - a.time) / Math.max(1, b.time - a.time), 0, 1) : 0
    output.clear()
    for (const [id, v] of a.cars) {
      const next = b?.cars.get(id)
      // Switch instantly across a reset, a tow or a time attack retry.
      if (
        !next ||
        !t ||
        next.time < v.time ||
        next.immune > v.immune + 1 ||
        (v.respawnTicks && !next.respawnTicks) ||
        Math.hypot(next.x - v.x, next.z - v.z) > 11
      ) {
        output.set(id, v)
        continue
      }
      const d = { ...v }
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
        'ax',
        'ay',
        'rpm',
        'steer',
        'pitch',
        'roll',
        'bank',
      ] as const)
        d[key] = mix(v[key], next[key], t)
      const angle = next.a - v.a
      d.a += Math.atan2(Math.sin(angle), Math.cos(angle)) * t
      d.wheels = v.wheels.map((wheel, i) => mix(wheel, next.wheels[i], t))
      output.set(id, d)
    }
  }
}
