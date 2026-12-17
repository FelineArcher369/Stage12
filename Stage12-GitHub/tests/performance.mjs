// Local multiplayer benchmark. Render a real driver at the back of the grid.
// The other drivers use the normal room protocol without extra GPU contexts.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import WebSocket from 'ws'
import { chromium } from 'playwright-core'
const size = +(process.env.DRIVERS || 12),
  rate = +(process.env.SLOW_CPU || 1),
  latency = +(process.env.DELAY || 0)
assert(size >= 2 && size <= 12)
const hosting = !!process.env.HOST_DRIVER
const renderer = process.env.RENDERER ?? ''
const impact = !!process.env.IMPACT
assert(['', 'webgl', 'webgpu'].includes(renderer))
let code = randomBytes(3).toString('hex').toUpperCase()
const peers = []
let timer
const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
try {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } })
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message.slice(0, 200))
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.error(m.text().slice(0, 200))
    }
  })
  await page.addInitScript(
    (quality) => {
      localStorage.setItem(
        'stage12',
        JSON.stringify({ config: { quality, voice: false, automatic: true, ghost: false } }),
      )
    },
    Number(process.env.QUALITY ?? 1),
  )
  // Instrument the local dev build only. No test or profiling hooks are shipped.
  await page.route('**/src/main.ts*', async (route) => {
    const response = await route.fetch()
    const body = await response.text()
    await route.fulfill({
      response,
      body:
        body +
        `
   const draw=view.draw.bind(view), tick=Sim.prototype.tick
   let elapsedTick=0, countTick=0, elapsedOthers=0
   Sim.prototype.tick=function(){
     const before=performance.now()
     tick.call(this)
     elapsedTick+=performance.now()-before
     countTick++
   }
   const remoteLoop=stepRemote
   stepRemote=(...args)=>{
     const t=performance.now()
     remoteLoop(...args)
     elapsedOthers+=performance.now()-t
   }
   window.backend=view.renderer.backend?.constructor.name ?? view.renderer.constructor.name
   const rows=window.rows=[]
   view.draw=(...args)=>{
     const start=performance.now(), info=view.renderer.info
     info.autoReset=false
     info.reset()
     draw(...args)
     const v=args[0]
     if (room?.phase==='active' && me && authority) {
       rows.push({t:last, time:authority.time, damaged:[...network.values()].filter(c=>c.body>0).length,camera:view.camera.position.z,x:v.x,z:v.z,speed:v.speed,
         draws:info.render.drawCalls??info.render.calls, triangles:info.render.triangles,
         cpu:performance.now()-start, tick:elapsedTick,ticks:countTick,others:elapsedOthers,
         resolution:el('road').width, visible:[...view.others.values()].filter(c=>c.root.visible).length})
     }
     elapsedTick=countTick=elapsedOthers=0
   }
   window.getRoomInfo=()=>({phase:room?.phase,count:room?.players.length})
   `,
    })
  })
  if (latency) {
    await page.routeWebSocket('**/room/**', (client) => {
      const server = client.connectToServer()
      let index = 0
      client.onMessage((m) => setTimeout(() => server.send(m), latency / 2))
      server.onMessage((m) => setTimeout(() => client.send(m), latency / 2 + (index++ % 3) * 12))
    })
  }
  await page.goto(
    'http://127.0.0.1:' + (process.env.PORT || 5173) + '/' + (renderer ? '?' + renderer : ''),
  )
  await page.click('#friends')
  if (hosting) {
    await page.click('#create')
    await page.waitForSelector('#copy')
    code = await page.locator('#panel h2').innerText()
  }
  let room,
    seq = 0
  for (let i = 1; i < size; i++) {
    const socket = new WebSocket(
      'ws://localhost:8787/room/' +
        code +
        '?physics=5&name=Runner' +
        i +
        '&stage=1&no=' +
        i +
        (i === 1 && !hosting ? '&new=1' : ''),
    )
    peers.push(socket)
    await new Promise((resolve, reject) => {
      socket.on('error', reject)
      socket.on('message', (data) => {
        if (i !== 1 && socket.seated) return
        const msg = JSON.parse(data)
        if (msg.type === 'room') {
          if (i === 1) room = msg.room
          socket.seated = true
          resolve()
        }
        if (msg.type === 'error') reject(Error(msg.reason))
      })
    })
  }
  if (!hosting) {
    await page.fill('#joinCode', code)
    await page.click('#join')
    await page.waitForSelector('#copy')
  }
  await page.waitForFunction((s) => window.getRoomInfo().count === s, size)
  if (hosting) await page.click('#startRoom')
  else peers[0].send(JSON.stringify({ type: 'start' }))
  await page.waitForSelector('#hud', { state: 'visible' })
  if (process.env.COCKPIT) {
    await page.keyboard.press('c')
    await page.waitForSelector('#hud.inside')
  }
  if (rate > 1) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate })
  }
  await page.keyboard.down('ArrowUp')
  timer = setInterval(() => {
    if (room.phase !== 'active') return
    const u = JSON.stringify({ type: 'input', seq: ++seq, throttle: 1, auto: true })
    for (const peer of peers) peer.send(u)
  }, 50)
  await page.waitForFunction((end) => window.rows?.at(-1)?.time > end, impact ? 10.5 : 6.1)
  // Compare forward motion only on the opening straight. The drivers keep
  // going without steering and pile up on the first bend of the crash test.
  const data = await page.evaluate(
    (impact) =>
      window.rows.filter((r) => (impact ? r.time >= 6 && r.time < 10.5 : r.time >= 0.65 && r.time < 6)),
    impact,
  )
  await page.keyboard.up('ArrowUp')
  assert(data.length > 32)
  const dist = [],
    cam = [],
    ms = []
  for (let i = 1; i < data.length; i++) {
    const a = data[i - 1],
      b = data[i],
      d = b.t - a.t
    ms.push(d)
    if (b.speed >= 8) cam.push(Math.abs((1000 * (a.camera - b.camera)) / d - (a.speed + b.speed) * 0.5))
    if (b.speed >= 8) dist.push(Math.abs((1000 * (a.z - b.z)) / d - (a.speed + b.speed) * 0.5))
  }
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
  const p95 = (a) => a.sort((a, b) => a - b)[Math.floor(a.length * 0.95)]
  const avg = (k) => +mean(data.map((r) => r[k])).toFixed(2)
  console.log(
    JSON.stringify({
      hosting,
      cockpit: !!process.env.COCKPIT,
      size,
      rate,
      latency,
      backend: await page.evaluate(() => window.backend),
      fps: +(1000 / mean(ms)).toFixed(1),
      p95ms: +p95(ms).toFixed(2),
      over25: ms.filter((x) => x > 25).length,
      draws: avg('draws'),
      triangles: avg('triangles'),
      cpu: avg('cpu'),
      physics: avg('tick'),
      ticks: avg('ticks'),
      opponents: avg('others'),
      visible: avg('visible'),
      maxFrameMs: +Math.max(...ms).toFixed(1),
      ...(impact
        ? { damaged: Math.max(...data.map((r) => r.damaged)) }
        : {
            cameraError95: +p95(cam).toFixed(2),
            speedError95: +p95(dist).toFixed(2),
          }),
      resolution: avg('resolution'),
    }),
  )
  if (process.env.SCREENSHOT)
    await page.screenshot({ path: '.artifacts/lag/' + process.env.SCREENSHOT + '.png' })
  if (impact)
    assert(
      data.some((r) => r.damaged > 0),
      'expected a collision',
    )
  else assert(data.at(-1).speed > 10)
  assert.deepEqual(errors, [])
} finally {
  clearInterval(timer)
  for (const peer of peers) peer.terminate()
  await browser.close()
}
