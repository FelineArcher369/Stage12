// Install a test-only starting pose on the local Vite server. From there
// Rapier, the race clock, camera, controls and HUD follow their normal paths.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const b = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
try {
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.stack)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.log(m.text().slice(0, 240))
    }
  })
  await page.goto('http://127.0.0.1:5173/')
  await page.waitForSelector('#loading', { state: 'hidden' })
  await page.click('#map0')
  await page.click('#settings')
  await page.selectOption('#quality', '2')
  await page.click('#done')
  await page.evaluate(async () => {
    // Use the same Vite revision (including its HMR timestamp) as the running game.
    const moduleURL = performance
      .getEntriesByType('resource')
      .find((r) => new URL(r.name).pathname === '/src/sim.ts').name
    const { Sim, settle, initial } = await import(moduleURL)
    const tick = Sim.prototype.tick
    Sim.prototype.tick = function () {
      const car = this.drivers.get('local')
      if (!window.pilot && car && car.v.time > 0.94) {
        window.pilot = car
        const course = this.course
        const lamp = course.obstacles.find(
          (o) =>
            o.kind === 'lamp' && o.d > 0 && o.s > course.gates[2] + 310 && o.s < course.gates[3] - 25,
        )
        const p = course.at(lamp.s)
        this.restore(
          car,
          settle(
            course,
            {
              ...initial(),
              ...p,
              gate: 3,
              time: 89,
              penalty: 5,
              speed: 36,
              vx: 36 * Math.cos(p.a),
              vz: 36 * Math.sin(p.a),
            },
            true,
          ),
        )
      }
      tick.call(this)
    }
  })
  await page.click('#play')
  await page.keyboard.press('c')
  await page.waitForSelector('#hud.inside')
  await page.waitForFunction(
    () => document.querySelector('#notice').textContent.includes('Checkpoint 3'),
    undefined,
    { timeout: 16000 },
  )
  console.log(await page.innerText('#notice'))
  await page.screenshot({ path: '.artifacts/recovery.png' })
  await page.waitForFunction(() => window.pilot.v.immune > 0 && window.pilot.v.respawnTicks === 0)
  await page.waitForSelector('#hud.inside')
  const v = await page.evaluate(() => window.pilot.v)
  assert.equal(v.status, 'running')
  assert.equal(v.penalty, 5)
  assert.equal(v.gate, 3)
  assert.equal(v.body, 0)
  assert(Math.abs(v.s - 1332) < 1 && v.time > 91)
  await page.keyboard.down('ArrowUp')
  await page.waitForTimeout(1150)
  await page.keyboard.up('ArrowUp')
  await page.screenshot({ path: '.artifacts/afterRecovery.png' })
  assert(
    await page.evaluate(() => window.pilot.v.speed > 2 && document.querySelector('#overlay').hidden),
  )
  assert.deepEqual(errors, [])
  console.log('Ultra crash camera, checkpoint and cockpit return passed', v.time, v.s)
} finally {
  await b.close()
}
