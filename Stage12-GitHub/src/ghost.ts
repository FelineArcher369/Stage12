import { initial, type State } from './sim'
import { handlingVersion } from './vehicle'
import { conditions, clamp, mix, type Setup } from './course'
export type RecordRun = { time: number; frames: number[][] }
let db: Promise<IDBDatabase> | undefined
function openDB() {
  return (db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const q = indexedDB.open('stage12', 1)
    q.onupgradeneeded = () => q.result.createObjectStore('records')
    q.onsuccess = () => resolve(q.result)
    q.onerror = () => reject(q.error)
  }))
}
function key(s: Setup) {
  const c = conditions(s)
  return [handlingVersion, s.stage, Number(s.night), c.rain, c.grip, c.damage].join('/')
}
export async function record(setup: Setup, run?: RecordRun) {
  const db = await openDB()
  return new Promise<RecordRun | undefined>((resolve, reject) => {
    const tx = db.transaction('records', run ? 'readwrite' : 'readonly'),
      store = tx.objectStore('records'),
      q = store.get(key(setup))
    let best: RecordRun | undefined
    q.onsuccess = () => {
      best = q.result
      if (run && (!best || best.time > run.time)) {
        store.put(run, key(setup))
        best = run
      }
    }
    tx.oncomplete = () => resolve(best)
    tx.onabort = () => reject(tx.error)
  })
}
export function sample(v: State) {
  return [v.time, v.x, v.y, v.z, v.a, v.pitch, v.roll, v.speed, v.steer, v.s, ...v.omega, ...v.wheels]
}
export function ghostAt(r: RecordRun, t: number) {
  const frames = r.frames
  if (!frames.length || t > r.time) return
  let low = 0,
    high = frames.length - 1
  while (high > low + 1) {
    const mid = (low + high) >> 1
    if (frames[mid][0] <= t) low = mid
    else high = mid
  }
  const a = frames[low],
    b = frames[high],
    // A recovery jumps between positions in one frame. Never interpolate
    // a ghost across a whole sector or through a car on another bend.
    jump = Math.hypot(b[1] - a[1], b[3] - a[3]) > 6,
    k = jump ? Number(t >= b[0]) : clamp((t - a[0]) / (b[0] - a[0] || 0.01), 0, 1)
  const pose = a.map((v, i) => mix(v, b[i], k))
  const [, x, y, z, , pitch, roll, speed, steer, s] = pose
  const angle = a[4] + k * Math.atan2(Math.sin(b[4] - a[4]), Math.cos(b[4] - a[4]))
  return {
    ...initial(),
    x,
    y,
    z,
    a: angle,
    pitch,
    roll,
    speed,
    steer,
    s,
    omega: pose.slice(10, 14),
    wheels: pose.slice(14, 18),
  }
}
