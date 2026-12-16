// Run against the Vite dev server. Inspect the graph without shipping test APIs.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
const b = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = [],
    urls = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error' || m.text().includes('unavailable')) errors.push(m.text())
  })
  p.on('request', (r) => {
    if (/\.mp3|\.wav/.test(r.url())) urls.push(r.url())
  })
  p.setDefaultTimeout(18000)
  await p.route('**/src/main.ts*', async (route) => {
    const response = await route.fetch()
    await route.fulfill({
      response,
      body: (await response.text()) + '\nwindow.inspectRace=()=>({motor,sim,view,me,config});',
    })
  })
  await p.goto('http://127.0.0.1:5173/?webgl')
  await p.waitForSelector('#loading', { state: 'hidden' })
  await p.click('#settings')
  assert(await p.isChecked('#ambience'))
  assert(await p.isChecked('#soundTracing'))
  await p.uncheck('#voice')
  await p.fill('#ambientVolume', '.78')
  await p.fill('#engineVolume', '.82')
  await p.uncheck('#ambience')
  await p.uncheck('#soundTracing')
  assert(await p.isDisabled('#ambientVolume'))
  await mkdir('.artifacts', { recursive: true })
  await p.screenshot({ path: '.artifacts/audio-settings.png' })
  await p.reload()
  await p.waitForSelector('#loading', { state: 'hidden' })
  await p.click('#settings')
  assert.equal(await p.isChecked('#ambience'), false)
  assert.equal(await p.isChecked('#soundTracing'), false)
  assert.equal(+(await p.inputValue('#ambientVolume')), 0.78)
  assert.equal(+(await p.inputValue('#engineVolume')), 0.82)
  await p.click('#done')
  await p.click('#play')
  await p.waitForFunction(() => window.inspectRace().motor?.recordings.loops)
  await p.waitForTimeout(350)
  assert.equal(urls.filter((u) => u.includes('.mp3')).length, 0)
  const listen = async () => {
    return await p.evaluate(async () => {
      const { motor } = window.inspectRace()
      const meter = motor.ctx.createAnalyser()
      meter.fftSize = 8192
      motor.master.connect(meter)
      // A headless audio device can start late. Wait for actual output
      // frames instead of assuming it advances with the wall clock.
      const end = motor.ctx.currentTime + 0.38,
        deadline = performance.now() + 4500
      while (motor.ctx.currentTime < end) {
        if (performance.now() > deadline) throw Error('Audio clock stalled: ' + motor.ctx.state)
        await new Promise((r) => setTimeout(r, 40))
      }
      const data = new Float32Array(meter.fftSize)
      meter.getFloatTimeDomainData(data)
      motor.master.disconnect(meter)
      return Math.sqrt(data.reduce((sum, v) => sum + v * v, 0) / data.length)
    })
  }
  const idle = await listen()
  assert(idle > 0.005 && idle < 0.45)
  await p.keyboard.press('Escape')
  assert((await listen()) < 0.0005)
  await p.click('#tune')
  await p.check('#ambience')
  await p.check('#soundTracing')
  await p.fill('#engineVolume', '0')
  await p.screenshot({ path: '.artifacts/audio-enabled.png' })
  await p.click('#done')
  await p.click('#resume')
  await p.waitForFunction(() => window.inspectRace().motor.ambient.playing.has('forest'))
  const birds = await listen()
  assert(birds > 0.0001)
  const leave = async () => {
    await p.keyboard.press('Escape')
    await p.click('#quit')
  }
  await leave()
  await p.click('#night')
  await p.click('#play')
  await p.waitForFunction(() => window.inspectRace().motor.ambient.playing.has('night'))
  assert((await listen()) > 0.0002)
  await leave()
  await p.click('#conditions')
  await p.fill('#rain', '95')
  await p.click('#applyWeather')
  await p.click('#map2')
  await p.click('#play')
  await p.waitForFunction(() => {
    const bed = window.inspectRace().motor.ambient.playing
    return bed.has('rain') && bed.has('night') && bed.has('beach') && !bed.has('forest')
  })
  await p.keyboard.press('c')
  await p.waitForTimeout(480)
  const rain = await listen()
  assert(rain > 0.001)
  await leave()
  await p.click('#map0')
  await p.click('#day')
  await p.click('#play')
  await p.waitForFunction(() => window.inspectRace().motor.ambient.playing.has('city'))
  const check = await p.evaluate(async () => {
    const { trace, passBy } = await import('/src/audio/space.ts')
    const { motor, sim, view, me, config } = window.inspectRace()
    sim.world.step()
    const scene = view.scenery
    const v = { ...me.v, ...sim.course.at(1260) }
    const dx = Math.cos(v.a),
      dz = Math.sin(v.a)
    const wall = trace(sim, scene.facades, v, dx, dz, 36)
    const street = { ...me.v, ...sim.course.at(5) }
    const front = trace(sim, scene.facades, street, 1, 0, 36)
    const rival = { ...v, x: v.x + dx * 14, z: v.z + dz * 14, vx: -dx * 24, vz: -dz * 24 }
    const muffled = passBy(v, rival, sim, scene, true)
    const open = passBy(v, rival, sim, scene, false)
    const others = new Map([['followed', v]])
    for (let i = 1; i <= 11; i++) others.set('car' + i, { ...v, x: v.x + dx * i, z: v.z + dz * i })
    motor.nextProbe = 0
    const cast = sim.world.castRay.bind(sim.world)
    let rays = 0
    sim.world.castRay = (...args) => {
      rays++
      return cast(...args)
    }
    motor.update(v, sim, config, false, others, scene, 'followed')
    const active = Array.from(motor.others.keys()),
      traced = rays
    motor.nextProbe = 0
    motor.update(v, sim, { ...config, soundTracing: false }, false, new Map(), scene)
    sim.world.castRay = cast
    return { wall, front, open, muffled, active, traced, off: rays - traced, cleared: motor.others.size }
  })
  assert(check.wall.distance < 5 && check.wall.strength > 0.9)
  assert(check.front.strength > 0.75 && check.front.distance < 15)
  assert(check.muffled.level < check.open.level && check.muffled.cutoff < check.open.cutoff)
  assert(check.open.pan > 0.99 && check.open.rate > 1050 / 3000)
  assert.equal(check.active.length, 6)
  assert(!check.active.includes('followed'))
  assert.equal(check.traced, 12)
  assert.equal(check.off, 0)
  assert.equal(check.cleared, 0)
  await p.keyboard.press('Escape')
  await p.click('#tune')
  await p.fill('#volume', '0')
  await p.click('#done')
  await p.click('#resume')
  assert((await listen()) < 0.0005)
  assert.deepEqual(errors, [])
  console.log({ idle, birds, rain, files: urls.length, check })
  console.log('Audio, persistence, cabin, pause, all stage beds, shelter and rival tracing passed')
} finally {
  await b.close()
}
