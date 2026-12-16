import { initial, type State } from './sim'
import type { Setup, Profile } from './course'
export const maxDrivers = 12,
  maxSpectators = 12
export type Member = { id: string; profile: Profile; best: number | null }
export type Room = {
  phase: 'lobby' | 'countdown' | 'active' | 'results'
  setup: Setup
  players: Member[]
  spectators: Member[]
  host: string
  deadline: number
  start: number
}
const keys = Object.keys(initial()).filter((k) => !['wheels', 'status'].includes(k)) as Exclude<
  keyof State,
  'wheels' | 'status'
>[]
export function pack(v: State) {
  return [
    ...keys.map((k) => Math.round(v[k] * 10000)),
    ...v.wheels.map((x) => Math.round(x * 1000)),
    ['running', 'finished', 'dnf'].indexOf(v.status),
  ]
}
export function unpack(a: number[]) {
  const v = initial()
  keys.forEach((k, i) => (v[k] = a[i] / 10000))
  v.wheels = a.slice(-5, -1).map((x) => x / 1000)
  v.status = (['running', 'finished', 'dnf'] as const)[a[a.length - 1]]
  return v
}
