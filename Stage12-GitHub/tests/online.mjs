import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const b = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
const url = process.env.GAME_URL || 'http://127.0.0.1:5173/'
const errors = []
try {
  async function load() {
    const p = await b.newPage({ viewport: { width: 1120, height: 700 } })
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.log(e.stack)
    })
    p.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text().slice(0, 120))
    })
    await p.goto(url + '?webgl')
    await p.click('#friends')
    return p
  }
  const host = await load(),
    rival = await load()
  await host.fill('#driver', 'Mira')
  await host.click('#create')
  await host.waitForSelector('#copy')
  const code = await host.locator('#panel h2').innerText()
  console.log('Code', code)
  await rival.fill('#driver', 'Alex')
  await rival.fill('#joinCode', code)
  await rival.click('#join')
  await host.waitForFunction(() => document.body.innerText.includes('Alex'))
  await host.selectOption('#course', '2')
  await rival.waitForFunction(() => document.querySelector('#course')?.value === '2')
  for (const [field, n] of [
    ['rain', 35],
    ['grip', 95],
    ['damage', 120],
  ]) {
    await host.locator('#' + field).fill(String(n))
    await rival.waitForFunction(([field, n]) => +document.getElementById(field).value === n, [field, n])
    assert(await rival.locator('#' + field).isDisabled())
    await host.waitForTimeout(320)
  }
  await host.screenshot({ path: '.artifacts/room.png' })
  await host.click('#startRoom')
  await rival.waitForSelector('#hud', { state: 'visible' })
  await host.waitForSelector('#hud', { state: 'visible' })
  await host.waitForTimeout(5200)
  await host.screenshot({ path: '.artifacts/grid.png' })
  await host.keyboard.down('ArrowUp')
  await rival.keyboard.down('w')
  await rival.waitForTimeout(1500)
  await host.keyboard.down('ArrowRight')
  await host.waitForTimeout(270)
  await host.keyboard.up('ArrowRight')
  await host.waitForTimeout(500)
  await host.keyboard.up('ArrowUp')
  await rival.keyboard.up('w')
  await host.screenshot({ path: '.artifacts/pass.png' })
  console.log('Race', await host.locator('#hud').innerText(), await rival.locator('#hud').innerText())
  assert.match(await host.locator('#splits').innerText(), /ALEX/i)
  await host.keyboard.press('Escape')
  await host.click('#quit')
  await rival.waitForFunction(
    () => !document.querySelector('#again') || document.body.innerText.includes('Standings'),
  )
  await rival.keyboard.press('Escape')
  await rival.waitForSelector('#quit, #leave')
  await rival.locator('#quit,#leave').first().click()
  assert.equal(errors.length, 0)
} finally {
  await b.close()
}
