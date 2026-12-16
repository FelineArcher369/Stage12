import { clamp, tunnel, type Course } from '../course'
import type { State } from '../sim'
import { clips } from './clips'

const files = {
  car: new URL('./rally.wav', import.meta.url),
  city: new URL('./city.mp3', import.meta.url),
  forest: new URL('./forest.mp3', import.meta.url),
  night: new URL('./night.mp3', import.meta.url),
  beach: new URL('./beach.mp3', import.meta.url),
  rain: new URL('./rain.mp3', import.meta.url),
}
type Bed = Exclude<keyof typeof files, 'car'>
export type Clip = keyof typeof clips
export type Mix = {
  volume: number
  engineVolume: number
  ambience: boolean
  ambientVolume: number
  soundTracing: boolean
}

export async function readSample(c: BaseAudioContext, key: keyof typeof files) {
  const response = await fetch(files[key])
  if (!response.ok) throw Error('Missing audio file ' + key)
  return c.decodeAudioData(await response.arrayBuffer())
}

export function gain(c: BaseAudioContext, out: AudioNode, value = 0) {
  const node = c.createGain()
  node.gain.value = value
  node.connect(out)
  return node
}

export function loop(
  c: BaseAudioContext,
  out: AudioNode,
  buffer: AudioBuffer,
  [offset, duration]: readonly number[] = [0, buffer.duration],
  start = c.currentTime,
  rate = 1,
) {
  const node = c.createBufferSource(),
    level = gain(c, out)
  node.buffer = buffer
  node.playbackRate.value = rate
  node.loop = true
  node.loopStart = offset
  node.loopEnd = offset + duration
  node.connect(level)
  node.start(start, offset)
  return { node, level, amount: level.gain, rate: node.playbackRate }
}

export type Loop = ReturnType<typeof loop>
export function retire(sound: Loop, now: number) {
  sound.amount.setTargetAtTime(0, now, 0.018)
  sound.node.stop(now + 0.12)
  sound.node.onended = () => sound.level.disconnect()
}

// Decode just the active stage and weather. A late download never starts a
// sound by itself, e.g. after the listener has returned to the lobby.
export class Ambience {
  private buffers = new Map<Bed, AudioBuffer>()
  private requested = new Set<Bed>()
  private playing = new Map<Bed, Loop>()
  private tone: BiquadFilterNode
  private pan: StereoPannerNode
  constructor(
    private ctx: BaseAudioContext,
    out: AudioNode,
  ) {
    this.tone = ctx.createBiquadFilter()
    this.tone.Q.value = -4
    this.tone.connect(out)
    this.pan = ctx.createStereoPanner()
    this.pan.connect(this.tone)
  }
  private set(name: Bed, amount: number, now: number) {
    let sound = this.playing.get(name)
    if (!sound && amount > 0) {
      const sample = this.buffers.get(name)
      if (!sample) {
        if (!this.requested.has(name)) {
          this.requested.add(name)
          void readSample(this.ctx, name)
            .then((buffer) => this.buffers.set(name, buffer))
            .catch((e) => console.warn('Stage ambience unavailable', name, e))
        }
        return
      }
      // The MP3s have a wrapped quarter-second at either end to keep encoder
      // padding and decoder transients outside the loop.
      sound = loop(this.ctx, name === 'beach' ? this.pan : this.tone, sample, [
        0.25,
        Math.round(sample.duration - 0.5),
      ])
      this.playing.set(name, sound)
    }
    sound?.amount.setTargetAtTime(amount, now, 0.14)
  }
  update(now: number, v: State, course: Course, night: boolean, inside: boolean, mix: Mix) {
    if (!mix.ambience || !mix.ambientVolume || !mix.volume) {
      this.stop(now)
      return
    }
    const roof = tunnel(course.id, v.s)
    const volume = roof ? 0 : mix.ambientVolume
    const outside = volume * (inside ? 0.42 : 1) * (1 - course.rain * 0.63)
    this.tone.frequency.setTargetAtTime(inside ? 2650 : 9400, now, 0.08)
    if (course.id === 0) {
      this.set('city', outside * (night ? 0.17 : 0.31), now)
    } else if (course.id === 1) {
      this.set(night ? 'night' : 'forest', outside * (night ? 0.112 : 0.16), now)
    } else {
      const facing = Math.cos(v.a - course.at(v.s).a)
      this.pan.pan.setTargetAtTime(0.45 * facing, now, 0.15)
      this.set('beach', outside * (0.29 + clamp(v.side / 80, -0.06, 0.06)), now)
      if (night) this.set('night', outside * 0.053, now)
    }
    this.set('rain', volume * course.rain * (inside ? 0.59 : 0.37), now)
  }
  stop(now: number) {
    for (const sound of this.playing.values()) retire(sound, now)
    this.playing.clear()
  }
}

export class VehicleSamples {
  private transients = new Set<AudioBufferSourceNode>()
  private buffer?: AudioBuffer
  private loops?: Record<'idle' | 'low' | 'mid' | 'high' | 'intake' | 'gravel' | 'skid', Loop>
  readonly ready: Promise<void>
  constructor(
    private ctx: BaseAudioContext,
    private exhaust: AudioNode,
    private road: AudioNode,
  ) {
    this.ready = readSample(ctx, 'car')
      .then((buffer) => {
        this.buffer = buffer
      })
      .catch((e) => console.warn('Using backup engine sound', e))
  }
  // All five layers have integer cycle counts at the same reference RPM.
  // A common start time and playback rate keep cylinders phase-aligned.
  start(rate: number) {
    if (!this.buffer || this.loops) return this.loops
    const buffer = this.buffer,
      when = this.ctx.currentTime + 0.012
    const part = (key: Clip, target = this.exhaust) =>
      loop(this.ctx, target, buffer, clips[key], when, target === this.exhaust ? rate : 1)
    return (this.loops = {
      idle: part('idle'),
      low: part('low'),
      mid: part('mid'),
      high: part('high'),
      intake: part('intake'),
      gravel: part('gravel', this.road),
      skid: part('skid', this.road),
    })
  }
  rival(out: AudioNode, rate: number) {
    if (this.buffer) return loop(this.ctx, out, this.buffer, clips.mid, this.ctx.currentTime, rate)
  }
  play(key: 'impact' | 'shift' | 'vent', out: AudioNode, amount: number, pitch: number, pan: number) {
    if (!this.buffer) return
    const now = this.ctx.currentTime,
      node = this.ctx.createBufferSource()
    const [start, duration] = clips[key]
    const place = this.ctx.createStereoPanner()
    place.pan.value = pan
    const level = gain(this.ctx, place, amount)
    node.buffer = this.buffer
    node.playbackRate.value = pitch
    node.connect(level)
    place.connect(out)
    node.start(now, start)
    node.stop(now + duration / pitch)
    this.transients.add(node)
    node.onended = () => {
      place.disconnect()
      this.transients.delete(node)
    }
  }
  stop(now: number) {
    for (const effect of this.transients) effect.stop(now)
    this.transients.clear()
    if (this.loops) for (const sound of Object.values(this.loops)) retire(sound, now)
    this.loops = undefined
  }
}
