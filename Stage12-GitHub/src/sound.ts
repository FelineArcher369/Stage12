import { clamp, random, section, surface, tunnel, bridge, type Turn } from './course'
import type { State, Sim } from './sim'
import { Ambience, VehicleSamples, gain, loop, retire, type Mix, type Loop } from './audio/samples'
import { passBy, Reflections, type Surroundings } from './audio/space'

const unit = (x: number) => clamp(x, 0, 1)
function target(param: AudioParam, value: number, now: number, fade = 0.034) {
  param.setTargetAtTime(value, now, fade)
}

function filter(ctx: BaseAudioContext, out: AudioNode, hz: number) {
  const f = ctx.createBiquadFilter()
  f.frequency.value = hz
  f.Q.value = -3
  f.connect(out)
  return f
}

// Stereo turbulent air, tyre rumble and intake breath. Independent channels
// keep the road wide without moving the driver's engine off centre.
function air(ctx: BaseAudioContext, road: AudioNode, engine: AudioNode) {
  const data = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 2.6), ctx.sampleRate)
  const rng = random(12345)
  for (let i = 0; i < 2; i++) {
    const a = data.getChannelData(i)
    for (let j = 0; j < a.length; j++) a[j] = rng() * 2 - 1
  }
  const layer = (hz: number, q: number, out: AudioNode) => {
    const f = filter(ctx, out, hz)
    f.type = 'bandpass'
    f.Q.value = q
    const l = loop(ctx, f, data)
    return { level: l.amount, hz: f.frequency }
  }
  return { roll: layer(140, 0.89, road), wind: layer(570, 0.68, road), turbo: layer(2600, 3.2, engine) }
}

type Rival = { sample: Loop; low: BiquadFilterNode; pan: StereoPannerNode }

export class Motor {
  private master
  private engine
  private road
  private scene
  private bass
  private air
  private recordings
  private ambient
  private reflections
  private others = new Map<string, Rival>()
  private nextProbe = 0
  private lastHit = 0
  private lastBody = 0
  private lastGear = 0
  private lastLoad = 0
  private nextVent = 0
  private lastVertical = 0
  private called = -1
  private muted = true
  constructor(readonly ctx = new AudioContext({ latencyHint: 'interactive' })) {
    const c = this.ctx
    this.master = gain(c, c.destination)
    const limiter = c.createDynamicsCompressor()
    limiter.threshold.value = -8
    limiter.knee.value = 7
    limiter.ratio.value = 14
    limiter.attack.value = 0.002
    limiter.release.value = 0.14
    limiter.connect(this.master)
    this.scene = gain(c, limiter, 1)
    this.reflections = new Reflections(c, this.scene, limiter)
    const exhaust = filter(c, this.scene, 1500)
    this.engine = { level: gain(c, exhaust), tone: exhaust.frequency }
    this.road = filter(c, this.scene, 9000)
    this.recordings = new VehicleSamples(c, this.engine.level, this.road)
    this.ambient = new Ambience(c, limiter)
    this.air = air(c, this.road, this.engine.level)
    // Quiet, rounded lower orders carry the idle until the sample bank
    // decodes, and provide a fallback if the asset request fails.
    const sub = c.createOscillator(),
      level = gain(c, this.engine.level)
    sub.setPeriodicWave(
      c.createPeriodicWave(
        new Float32Array(9),
        new Float32Array([0, 0, 0.25, 0.37, 1, 0.14, 0, 0.075, 0.05]),
      ),
    )
    sub.connect(level)
    sub.start()
    this.bass = { pitch: sub.frequency, amount: level.gain }
  }
  say(t: Turn, volume: number) {
    if (!volume || this.called === t.start || !window.speechSynthesis) return
    this.called = t.start
    const line = new SpeechSynthesisUtterance(
      (t.angle < 0 ? 'Left ' : 'Right ') + t.grade + (t.extra ? ', ' + t.extra : ''),
    )
    line.rate = 1.15
    line.volume = unit(volume * 1.65)
    line.lang = 'en-US'
    speechSynthesis.cancel()
    speechSynthesis.speak(line)
  }
  quiet() {
    if (this.muted) return
    this.muted = true
    const now = this.ctx.currentTime
    target(this.master.gain, 0, now, 0.015)
    window.speechSynthesis?.cancel()
    this.called = -1
    this.lastGear = this.lastHit = this.lastLoad = this.lastBody = this.lastVertical = 0
    this.nextProbe = this.nextVent = 0
    this.recordings.stop(now)
    this.ambient.stop(now)
    for (const car of this.others.values()) retire(car.sample, now)
    this.others.clear()
  }
  private vehicles(
    now: number,
    v: State,
    sim: Sim,
    scene: Surroundings,
    tracing: boolean,
    inside: boolean,
    cars: Map<string, State>,
    engineVolume: number,
    followedID?: string,
  ) {
    const near = []
    for (const [id, car] of cars) {
      if (id === followedID || car.status !== 'running' || car.respawnTicks) continue
      const distance = Math.hypot(car.x - v.x, car.z - v.z)
      if (distance < 96) near.push({ id, car, distance })
    }
    // Bound the DSP and ray budget even with a full 12-driver grid.
    near.sort((a, b) => a.distance - b.distance)
    if (near.length > 6) near.length = 6
    for (const [id, sound] of this.others) {
      if (near.some((c) => c.id === id)) continue
      retire(sound.sample, now)
      this.others.delete(id)
    }
    for (const { id, car } of near) {
      let sound = this.others.get(id)
      if (!sound) {
        const pan = this.ctx.createStereoPanner(),
          low = filter(this.ctx, pan, 1200)
        const sample = this.recordings.rival(low, car.rpm / 3000)
        if (!sample) break
        pan.connect(this.scene)
        sound = { sample, low, pan }
        this.others.set(id, sound)
      }
      const pass = passBy(v, car, sim, scene, tracing)
      target(sound.sample.amount, pass.level * engineVolume * (inside ? 0.62 : 1), now, 0.047)
      target(sound.sample.rate, pass.rate, now, 0.047)
      target(sound.pan.pan, pass.pan, now, 0.044)
      target(sound.low.frequency, pass.cutoff * (inside ? 0.53 : 1), now, 0.065)
    }
  }
  update(
    v: State,
    sim: Sim,
    mix: Mix,
    inside: boolean,
    others: Map<string, State>,
    scene: Surroundings,
    followedID?: string,
    pedal?: number,
  ) {
    if (!mix.volume) return this.quiet()
    const now = this.ctx.currentTime,
      c = sim.course
    const first = this.muted
    this.muted = false
    if (first) {
      this.lastHit = v.hit
      this.lastBody = v.body
      this.lastVertical = v.vy
    }
    target(this.master.gain, unit(mix.volume), now)
    const running = !v.respawnTicks && v.rpm > 0
    const speed = unit(v.speed / 46)
    const rpm = clamp(v.rpm, 950, 8300)
    // The passenger receives boost and acceleration in the existing packet.
    const demand = pedal ?? unit(0.23 * v.boost + Math.max(0, v.ax) * 0.18)
    const shifting = v.lock > 0
    const load = running && !shifting ? unit(demand * 0.65 + v.boost * 0.35) : 0
    const raised = unit((rpm - 1050) / 6800)
    const limiter = rpm > 7920 && load > 0.5 ? Math.max(0, Math.sin(now * 71)) : 0
    const pitch =
      rpm *
      (1 +
        (0.003 + 0.008 * (1 - raised) + v.engine * 0.009) *
          (Math.sin(now * 31) * 0.57 + Math.sin(now * 19)) -
        limiter * 0.036)
    const power = (0.43 + 0.23 * raised + 0.34 * load) * (shifting ? 0.55 : 1) * (1 - 0.35 * limiter)
    target(
      this.engine.level.gain,
      running ? mix.engineVolume * (inside ? 0.83 : 1) * power : 0,
      now,
      0.02,
    )
    target(this.engine.tone, (inside ? 790 : 1670) + (inside ? 1400 : 3320) * load + raised * 460, now)
    const bank = this.recordings.start(pitch / 3000)
    if (first) this.bass.pitch.setValueAtTime(pitch / 120, now)
    target(this.bass.pitch, pitch / 120, now, 0.023)
    target(this.bass.amount, bank ? 0.046 : 0.21, now, 0.06)
    target(this.air.turbo.level, running ? v.boost * (0.024 + load * 0.062) : 0, now, 0.1)
    target(this.air.turbo.hz, 1450 + v.boost * 1850 + raised * 520, now, 0.115)
    const wet = tunnel(c.id, v.s) ? 0 : c.rain
    const mat = surface(c.id, v.s),
      span = bridge(c.id, v.s)
    const loose = span ? 0.06 : mat === 'gravel' ? 1 : mat === 'sand' ? 0.56 : 0
    const shoulder = unit((Math.abs(v.side) - c.at(v.s).w + 0.98) / 1.55)
    const contact = v.wheels.every((h) => h <= -0.12) ? 0 : 1
    const rough = section(c.id, v.s).rough
    const slip = unit((v.slip - 1.15) / 5.7) * unit(v.speed / 6) * contact
    const roll = Math.sqrt(speed) * contact
    const grit = Math.max(loose, shoulder)
    target(this.road.frequency, inside ? 2510 : 9500, now)
    target(this.air.wind.level, speed ** 1.45 * (inside ? 0.092 : 0.164), now, 0.12)
    target(this.air.roll.level, roll * (0.151 + rough * 0.13 + wet * 0.09 + shoulder * 0.14), now)
    target(this.air.roll.hz, 125 + speed * 115 + wet * 680 + slip * 320, now)
    if (bank) {
      // The low and high samples share strong harmonics. Linear fades there
      // avoid a surge. The idle has a different spectrum, so use equal power.
      const a = unit((rpm - 1110) / 1040),
        b = unit((rpm - 2020) / 1260),
        d = unit((rpm - 3150) / 1820)
      const rate = pitch / 3000
      for (const layer of [bank.idle, bank.low, bank.mid, bank.high, bank.intake])
        target(layer.rate, rate, now, 0.023)
      target(bank.idle.amount, Math.cos((a * Math.PI) / 2) * 0.93, now)
      target(bank.low.amount, Math.sin((a * Math.PI) / 2) * (1 - b), now)
      target(bank.mid.amount, b * (1 - d), now)
      target(bank.high.amount, d * (1 - 0.19 * load), now)
      target(
        bank.intake.amount,
        (0.09 + 0.44 * load) * unit((rpm - 1620) / 3240) * (inside ? 1.33 : 1),
        now,
      )
      target(bank.gravel.rate, 0.72 + 0.63 * speed + 0.1 * slip, now)
      target(bank.gravel.amount, grit * (roll * (0.38 + rough * 0.21) + slip * 0.28), now)
      target(bank.skid.rate, 0.76 + 0.22 * speed + 0.12 * slip, now)
      target(bank.skid.amount, slip * (0.38 - 0.33 * grit) * (1 - 0.44 * wet), now)
    }
    const shift = this.lastGear !== 0 && this.lastGear !== v.gear
    if (running && shift)
      this.recordings.play('shift', this.road, inside ? 0.53 : 0.32, 0.93 + raised * 0.12, 0.14)
    if (
      running &&
      (shift || (this.lastLoad > 0.68 && load < 0.48)) &&
      v.boost > 0.36 &&
      now > this.nextVent
    ) {
      this.recordings.play(
        'vent',
        this.road,
        mix.engineVolume * v.boost * (inside ? 0.29 : 0.46),
        0.92 + raised * 0.24,
        -0.22,
      )
      this.nextVent = now + 0.48
    }
    if (v.hit > this.lastHit + 0.06) {
      const force = unit((v.body - this.lastBody) * 1.65)
      this.recordings.play(
        'impact',
        this.road,
        0.48 + force * 0.72,
        1.17 - force * 0.36,
        v.impactSide * 0.78,
      )
    } else if (this.lastVertical < -3 && v.vy - this.lastVertical > 3.6 && contact && running) {
      this.recordings.play('shift', this.road, 0.31, 0.46, 0)
    }
    this.lastVertical = v.vy
    this.lastHit = v.hit
    this.lastGear = running ? v.gear : 0
    this.lastLoad = load
    this.lastBody = v.body
    if (v.respawnTicks && this.called !== -1) {
      window.speechSynthesis?.cancel()
      this.called = -1
    }
    if (now >= this.nextProbe) {
      this.nextProbe = now + 0.08
      this.ambient.update(now, v, c, scene.night, inside, mix)
      this.reflections.update(now, v, sim, scene.facades, inside, mix.soundTracing)
      this.vehicles(now, v, sim, scene, mix.soundTracing, inside, others, mix.engineVolume, followedID)
    }
  }
}
