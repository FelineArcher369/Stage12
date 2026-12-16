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
const base = initial()
type Numeric = { [K in keyof State]: State[K] extends number ? K : never }[keyof State]
const keys = (Object.keys(base) as (keyof State)[]).filter(
  (k): k is Numeric => typeof base[k] === 'number',
)
const groups = ['omega', 'load', 'wheels'] as const
// Keep the order of the scalar fields stable and include the tyre and spring
// state in every correction. Reconstructing speed from road speed loses lockup.
export function pack(v: State) {
  const data = keys.map((k) => Math.round(v[k] * 10000))
  for (const key of groups) for (const x of v[key]) data.push(Math.round(x * 1000))
  data.push(['running', 'finished', 'dnf'].indexOf(v.status))
  return data
}
export function unpack(a: number[]) {
  const v = initial()
  let i = 0
  for (const k of keys) v[k] = a[i++] / 10000
  for (const key of groups) for (let j = 0; j < 4; j++) v[key][j] = a[i++] / 1000
  v.status = (['running', 'finished', 'dnf'] as const)[a[i]]
  return v
}
