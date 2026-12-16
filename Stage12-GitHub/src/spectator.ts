import { clamp, mix } from './course'
import { interpolatePose } from './motion'
import type { State } from './sim'

type Snapshot = { time: number; arrival: number; cars: Map<string, State> }

// Use packet spacing, not the wall clock or the latest ping, to keep all
// cars on one timeline. A clock correction must not freeze the passenger.
export class SpectatorFeed {
  private frames: Snapshot[] = []
  private cursor = 0
  private lastRead?: number
  private jitter = 0

  clear() {
    this.frames.length = 0
    this.lastRead = undefined
    this.jitter = 0
  }

  push(time: number, cars: Map<string, State>, arrival = time) {
    const last = this.frames.at(-1)
    if (last) {
      const interval = time - last.time
      // The countdown has only a grid snapshot. Start a fresh timeline
      // after it, after a tab sleeps, or after a server clock discontinuity.
      if (interval < 0 || interval > 500 || arrival - last.arrival > 500) this.clear()
      else {
        const noise = Math.abs(arrival - last.arrival - interval)
        this.jitter = clamp(mix(this.jitter, noise, 0.14), 0, 50)
        if (!interval) this.frames.pop()
      }
    }
    this.frames.push({ time, arrival, cars: new Map(cars) })
    if (this.frames.length > 12) this.frames.shift()
  }

  read(now: number, output: Map<string, State>) {
    const frames = this.frames
    const latest = frames.at(-1)
    if (!latest) return
    const target = latest.time + now - latest.arrival - 100 - this.jitter * 2
    const delta = this.lastRead === undefined ? 0 : Math.max(0, now - this.lastRead)
    if (this.lastRead === undefined || delta > 400) this.cursor = target
    else {
      const drift = target - (this.cursor + delta)
      this.cursor += delta + clamp(drift * (1 - Math.exp(-delta / 350)), -0.15 * delta, 0.15 * delta)
    }
    this.lastRead = now
    this.cursor = clamp(this.cursor, frames[0].time, latest.time)
    while (frames.length > 1 && frames[1].time <= this.cursor) frames.shift()
    const [a, b] = frames
    const t = b ? (this.cursor - a.time) / (b.time - a.time) : 0
    output.clear()
    for (const [id, v] of a.cars) {
      const next = b?.cars.get(id)
      output.set(id, next ? interpolatePose(v, next, t) : v)
    }
  }
}
