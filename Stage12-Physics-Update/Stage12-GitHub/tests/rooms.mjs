import WebSocket from 'ws'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
const root = process.env.ROOMS_URL || 'ws://localhost:8787'
const all = []
async function until(test, max = 6000) {
  for (let i = 0; i < max; i += 25) {
    if (test()) return
    await sleep(25)
  }
  throw new Error(
    'Timeout ' + test.toString() + ' ' + JSON.stringify(all.map((c) => [c.id, c.phase, c.error])),
  )
}
async function join(n, code, watch = false, version = '4') {
  const socket = new WebSocket(
    root +
      '/room/' +
      code +
      '?physics=' +
      version +
      '&name=Test' +
      n +
      (n === 0 ? '&new=1' : '') +
      (watch ? '&watch=1' : ''),
  )
  const c = { socket, frames: 0, send: (m) => socket.send(JSON.stringify(m)) }
  all.push(c)
  socket.on('message', (data) => {
    const msg = JSON.parse(data)
    switch (msg.type) {
      case 'error':
        c.error = msg.reason
        break
      case 'welcome':
        assert.equal(msg.physics, version)
        c.id = msg.id
        break
      case 'room':
        c.room = msg.room
        c.phase = c.room.phase
        break
      case 'frame':
        c.frame = msg
        c.frames++
        break
      case 'reset':
        c.reset = true
        break
    }
  })
  await until(() => c.room || c.error)
  return c
}
try {
  assert.match((await join(0, 'OLD123', false, '3')).error, /Refresh/)
  for (const n of [2, 6, 12]) {
    const code = Math.random().toString(36).slice(2, 8).toUpperCase()
    const players = []
    for (let i = 0; i < n; i++) players.push(await join(i, code))
    const h = players[0]
    await until(() => h.room.players.length === n)
    assert.equal(h.room.setup.collisions, true)
    assert.equal(h.room.setup.camera, 'free')
    const observers = []
    if (n === 12) {
      assert.match((await join(12, code)).error, /full/)
      for (let i = 0; i < 11; i++) observers.push(await join(20 + i, code, true))
      observers[0].send({ type: 'seat', watch: false })
      await sleep(70)
      assert.equal(h.room.players.length, 12)
      assert.equal(h.room.spectators.length, 11)
    }
    players[1].send({ type: 'start' })
    await sleep(110)
    assert.equal(h.phase, 'lobby')
    h.send({
      type: 'config',
      setup: {
        stage: n === 2 ? 2 : 1,
        night: true,
        mode: n === 2 ? 'time' : 'race',
        rain: 65,
        grip: 85,
        damage: 125,
        collisions: n !== 6,
        camera: n === 6 ? 'cockpit' : 'chase',
      },
    })
    await until(() =>
      players.every(
        (c) => c.room.setup.rain === 65 && c.room.setup.grip === 85 && c.room.setup.damage === 125,
      ),
    )
    players[1].send({
      type: 'config',
      setup: { rain: 0, grip: 120, damage: 50, collisions: n === 6, camera: 'free' },
    })
    await sleep(100)
    assert.equal(h.room.setup.grip, 85)
    assert(
      players.every(
        (p) =>
          p.room.setup.collisions === (n !== 6) &&
          p.room.setup.camera === (n === 6 ? 'cockpit' : 'chase'),
      ),
    )
    h.send({ type: 'start' })
    await until(() => h.phase === 'countdown')
    assert.match((await join(n + 1, code)).error, /progress/)
    await until(() => players.every((c) => c.phase === 'active'), 9000)
    const watcher = await join(50, code, true)
    observers.push(watcher)
    await until(() => watcher.frame && h.room.spectators.length === observers.length)
    assert(watcher.phase === 'active' && watcher.frame.cars.length === n)
    assert.equal(watcher.room.setup.camera, h.room.setup.camera)
    if (n === 12) assert.match((await join(55, code, true)).error, /full/)
    watcher.send({ type: 'seat', watch: false })
    watcher.send({ type: 'input', throttle: 1, seq: 1532 })
    const before = h.frame.cars[0][2][7]
    for (let seq = 1; seq <= 28; seq++) {
      for (const c of players) c.send({ type: 'input', seq, throttle: 1, auto: true, lights: false })
      await sleep(50)
    }
    await until(() => players.every((c) => c.frame.cars.length === n && c.frame.cars.at(-1)[1] === 28))
    assert(h.frame.cars[0][2][7] > before)
    await until(() => observers.every((c) => c.frame.cars.length === n && c.frame.cars[0][1] === 28))
    assert(!watcher.frame.cars.some(([id]) => id === watcher.id))
    assert.equal(watcher.frame.cars[0][3], false)
    assert.equal(h.room.players.length, n)
    assert.equal(h.room.spectators.length, observers.length)
    h.send({ type: 'config', setup: { camera: 'free', collisions: n === 6 } })
    await sleep(80)
    assert.equal(h.room.setup.camera, n === 6 ? 'cockpit' : 'chase')
    console.log(
      observers.length,
      'co-drivers, camera',
      h.room.setup.camera,
      'collisions',
      h.room.setup.collisions,
    )
    console.log(n, 'drivers, packets', h.frames, 'distance', h.frame.cars[0][2][7] / 10000)
    if (n === 2) {
      h.send({ type: 'retry' })
      await until(() => h.reset)
    }
    h.socket.close()
    await until(() => players[1].room.host === players[1].id)
    for (const c of [...players, ...observers]) c.socket.close()
  }
} finally {
  for (const c of all) c.socket.close()
}
