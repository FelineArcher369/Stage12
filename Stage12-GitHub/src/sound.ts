import R from '@dimforge/rapier3d'
import { clamp, surface, tunnel, type Turn } from './course'
import type { State, Sim } from './sim'
export class Motor {
  ctx = new AudioContext()
  master = this.ctx.createGain()
  filter = this.ctx.createBiquadFilter()
  delay = this.ctx.createDelay()
  echo = this.ctx.createGain()
  motor: OscillatorNode[] = []
  wind = this.ctx.createGain()
  rain = this.ctx.createGain()
  gravel = this.ctx.createGain()
  tyres = this.ctx.createGain()
  others = new Map<
    string,
    { tone: OscillatorNode; pan: StereoPannerNode; level: GainNode; low: BiquadFilterNode }
  >()
  last = 0
  lastHit = 0
  called = -1
  private muted = true
  constructor() {
    const c = this.ctx
    this.master.gain.value = 0
    this.master.connect(c.destination)
    this.filter.connect(this.master)
    this.filter.connect(this.delay)
    this.delay.connect(this.echo)
    this.echo.connect(this.master)
    for (const [idx, amp] of [0.12, 0.105, 0.07, 0.048, 0.024, 0.013].entries()) {
      const o = c.createOscillator(),
        g = c.createGain()
      o.type = idx === 0 ? 'triangle' : idx === 5 ? 'sine' : 'sawtooth'
      g.gain.value = amp
      o.connect(g)
      g.connect(this.filter)
      o.start()
      this.motor.push(o)
    }
    const buffer = c.createBuffer(1, c.sampleRate * 2, c.sampleRate),
      data = buffer.getChannelData(0)
    for (let j = 0; j < data.length; j++) data[j] = Math.random() * 2 - 1
    for (const [g, hz] of [
      [this.wind, 380],
      [this.rain, 1800],
      [this.gravel, 1350],
      [this.tyres, 2600],
    ] as const) {
      const b = c.createBufferSource(),
        f = c.createBiquadFilter()
      g.gain.value = 0
      b.buffer = buffer
      b.loop = true
      b.connect(f)
      f.type = 'bandpass'
      f.frequency.value = hz
      f.Q.value = hz > 2000 ? 5 : 1
      f.connect(g)
      g.connect(this.master)
      b.start()
    }
  }
  say(t: Turn) {
    if (this.called === t.start || !window.speechSynthesis) return
    this.called = t.start
    const line = new SpeechSynthesisUtterance(
      (t.angle < 0 ? 'Left ' : 'Right ') + t.grade + (t.extra ? ', ' + t.extra : ''),
    )
    line.rate = 1.15
    line.lang = 'en-US'
    speechSynthesis.cancel()
    speechSynthesis.speak(line)
  }
  quiet() {
    if (this.muted) return
    this.muted = true
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04)
    window.speechSynthesis?.cancel()
    this.called = -1
    for (const m of this.others.values()) {
      m.tone.stop()
      m.pan.disconnect()
    }
    this.others.clear()
  }
  update(
    v: State,
    sim: Sim,
    volume: number,
    inside: boolean,
    others: Map<string, State>,
    followedID?: string,
  ) {
    const c = this.ctx,
      now = c.currentTime
    const set = (param: AudioParam, x: number) => param.setTargetAtTime(x, now, 0.041)
    this.muted = false
    set(this.master.gain, volume)
    const tunnelSound = tunnel(sim.course.id, v.s)
    this.motor.forEach((o, i) =>
      set(o.frequency, i === 5 ? 670 + 2200 * v.boost : (v.rpm / 60) * [1, 2, 2.013, 4, 6][i]),
    )
    set(this.filter.frequency, (inside ? 610 : 960) + v.boost * 980 + v.rpm * 0.096)
    set(
      this.rain.gain,
      tunnelSound ? 0 : sim.course.rain * ((inside ? 0.146 : 0.093) + v.speed * 0.0019),
    )
    set(this.wind.gain, 0.0032 * v.speed)
    if (v.respawnTicks && this.called !== -1) {
      window.speechSynthesis?.cancel()
      this.called = -1
    }
    if (v.hit > 0 && !this.lastHit) {
      this.gravel.gain.cancelScheduledValues(now)
      this.gravel.gain.setValueAtTime(1.55, now)
    }
    this.lastHit = v.hit
    set(this.gravel.gain, v.speed * (surface(sim.course.id, v.s) === 'asphalt' ? 0.00075 : 0.0055))
    set(this.tyres.gain, clamp((v.slip - 1.28) * 0.135, 0, 0.52))
    if (now - this.last < 0.107) return
    this.last = now
    const cast = (x: number, z: number, len: number) =>
      sim.world.castRay(
        new R.Ray({ x: v.x, y: 0, z: v.z }, { x, y: 0, z }),
        len,
        true,
        undefined,
        0x00020001,
      )?.timeOfImpact
    const dx = Math.cos(v.a),
      dz = Math.sin(v.a),
      wall = Math.min(cast(dx, dz, 34) ?? 34, cast(-dx, -dz, 34) ?? 34)
    set(this.delay.delayTime, 0.012 + (wall * 2) / 343)
    set(
      this.echo.gain,
      (tunnelSound ? 0.66 : sim.course.id === 0 ? 0.35 : 0.16) * clamp(1 - wall / 34, 0, 1),
    )
    for (const m of this.others.values()) set(m.level.gain, 0)
    for (const [id, o] of others) {
      if (id === followedID) continue
      const x = o.x - v.x,
        z = o.z - v.z,
        d = Math.hypot(x, z) || 0.01
      if (d > 100 || o.status !== 'running') continue
      if (!this.others.has(id)) {
        const tone = c.createOscillator(),
          level = c.createGain(),
          pan = c.createStereoPanner(),
          low = c.createBiquadFilter()
        level.gain.value = 0
        tone.type = 'sawtooth'
        tone.connect(low)
        low.connect(level)
        level.connect(pan)
        pan.connect(this.master)
        tone.start()
        this.others.set(id, { tone, level, pan, low })
      }
      const m = this.others.get(id)!,
        hidden = cast(x / d, z / d, d)! < d
      set(m.low.frequency, hidden ? 350 : 1600)
      set(m.level.gain, (hidden ? 0.025 : 0.105) / (1 + d * 0.18))
      set(m.pan.pan, clamp((x * dx + z * dz) / d, -1, 1))
      set(
        m.tone.frequency,
        (o.rpm / 30) * clamp(1 + ((v.vx - o.vx) * x + (v.vz - o.vz) * z) / (343 * d), 0.68, 1.45),
      )
    }
  }
}
