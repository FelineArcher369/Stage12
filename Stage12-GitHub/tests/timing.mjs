import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const b = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
try {
  const p = await b.newPage()
  await p.route('**/check-replays', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<main/>' }),
  )
  const url = 'http://127.0.0.1:5173/check-replays'
  await p.goto(url)
  const controls = await p.evaluate(async () => {
    const { Controls, defaultBindings } = await import('/src/input.ts')
    document.body.innerHTML = '<div id="overlay" hidden></div>'
    const events = []
    const keys = new Controls(
      { Throttle: 'KeyW' },
      (k) => events.push(k),
      () => {},
    )
    const fire = (code, down = true) =>
      document.body.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }))
    const read = () => keys.read(0.1, true, 1)
    fire('ArrowUp')
    fire('KeyW')
    fire('ArrowUp', false)
    const combined = read().throttle
    fire('KeyW', false)
    fire('ArrowDown')
    fire('ArrowLeft')
    const left = read()
    fire('ArrowLeft', false)
    fire('ArrowRight')
    const right = read()
    keys.reset()
    // Saved arrows and labelled letters must keep working together. The
    // French A key reports KeyQ and must not trigger the default downshift.
    Object.assign(keys.keys, defaultBindings, {
      Throttle: 'ArrowUp',
      Left: 'ArrowLeft',
      Right: 'ArrowRight',
      Brake: 'ArrowDown',
    })
    const event = (key, code, down = true) =>
      document.body.dispatchEvent(
        new KeyboardEvent(down ? 'keydown' : 'keyup', { key, code, bubbles: true }),
      )
    event('W', 'KeyZ')
    event('a', 'KeyQ')
    const azerty = read()
    event('a', 'KeyQ', false)
    event('w', 'KeyZ', false)
    event('s', '')
    event('D', 'Unidentified')
    const letters = read()
    event('s', '', false)
    event('d', 'Unidentified', false)
    const released = read()
    keys.keys.Camera = 'KeyW'
    event('w', 'KeyW')
    const custom = read()
    event('w', 'KeyW', false)
    keys.reset()
    const buttons = Array.from({ length: 16 }, (_, i) => ({
      value: i === 7 ? 0.55 : 0,
      pressed: i === 5,
    }))
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => [{ mapping: 'standard', axes: [-0.6], buttons }],
    })
    const pad = read()
    events.length = 0
    for (const button of [14, 15, 3]) {
      buttons[button].pressed = true
      read()
      read()
      buttons[button].pressed = false
      read()
    }
    return [
      [
        azerty.throttle,
        azerty.steer,
        azerty.shift,
        letters.brake,
        letters.steer,
        released.throttle,
        released.brake,
        released.steer,
        custom.throttle,
      ],
      combined,
      left.throttle,
      left.brake,
      left.steer,
      right.steer,
      pad.throttle,
      pad.steer < 0,
      pad.shift,
      read().shift,
      events,
    ]
  })
  assert.deepEqual(controls, [
    [1, -1, 0, 1, 1, 0, 0, 0, 0],
    1,
    0,
    1,
    -1,
    1,
    0.55,
    true,
    1,
    0,
    ['Left', 'Right', 'Camera'],
  ])
  console.log('Mixed arrows and WASD plus simulated standard controller passed')
  const results = await p.evaluate(async () => {
    const [{ record, sample, ghostAt }, { Sim }, { Course, clamp, idle }] = await Promise.all([
      import('/src/ghost.ts'),
      import('/src/sim.ts'),
      import('/src/course.ts'),
    ])
    const out = []
    for (const stage of [0, 1, 2]) {
      const course = new Course(stage),
        sim = new Sim(course, false),
        d = sim.add('racer'),
        frames = []
      for (let i = 0; i < 60 * 270 && d.v.status === 'running'; i++) {
        const v = d.v
        const look = 5.7 + v.speed * 0.36,
          t = course.at(v.s + look)
        let speed = 32
        // Brake before a narrow, washed-out sector even if the next bend is fast.
        for (let j = 0; j <= 94; j += 8)
          if (course.at(v.s + j).w < 2.36) speed = Math.min(speed, Math.sqrt(400 + j * 8))
        for (const turn of course.turns) {
          if (turn.end < v.s) continue
          const r = (turn.end - turn.start) / Math.abs((turn.angle * Math.PI) / 180)
          speed = Math.min(
            speed,
            Math.sqrt(r * (stage === 0 ? 5.2 : 3.6) + Math.max(0, turn.start - v.s - 16) * 7),
          )
        }
        let a = Math.atan2(t.x - v.x, v.z - t.z) - v.a
        a = Math.atan2(Math.sin(a), Math.cos(a))
        d.input = {
          ...idle(),
          auto: true,
          steer: clamp(
            ((a * 5.35) / look + v.speed * v.speed * 0.00024 * a) * ((1 + 0.035 * v.speed) / 0.54),
            -1,
            1,
          ),
          throttle: clamp((speed - v.speed) * 1.1, 0, 1),
          brake: clamp((v.speed - speed) * 0.45, 0, 1),
        }
        sim.tick()
        if (i % 3 === 0) frames.push(sample(v))
      }
      const time = d.v.time
      for (const night of [true, false]) {
        const key = { stage, night, mode: 'time' }
        await record(key, { time, frames })
        const current = await record(key, { time: time + 1, frames: [] })
        const middle = ghostAt(current, time / 2)
        out.push([
          d.v.status,
          current.time === time,
          Number.isFinite(middle.s) && middle.s > 1000 && middle.s < 3000,
        ])
      }
      sim.free()
    }
    return out
  })
  for (const item of results) assert.deepEqual(item, ['finished', true, true])
  await p.reload()
  const stored = await p.evaluate(async () => {
    const { record } = await import('/src/ghost.ts')
    const data = []
    for (const stage of [0, 1, 2])
      for (const night of [true, false]) data.push((await record({ stage, night })).frames.length)
    for (const extra of [{ rain: 35 }, { grip: 95 }, { damage: 120 }]) {
      if (await record({ stage: 1, night: true, ...extra }))
        throw Error('A different set of conditions shared a replay')
    }
    return data
  })
  assert.equal(stored.length, 6)
  assert(stored.every((n) => n > 1500))
  console.log('Reloaded six personal bests with replay lengths', stored)
} finally {
  await b.close()
}
