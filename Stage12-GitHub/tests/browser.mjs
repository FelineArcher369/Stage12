import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const b = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
try {
  const c = await b.newContext({ viewport: { width: 1280, height: 720 } }),
    p = await c.newPage()
  const errors = []
  p.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.log(m.type(), m.text().slice(0, 250))
    }
  })
  p.on('pageerror', (e) => {
    console.log(e.stack)
    errors.push(e.message)
  })
  const snap = async (name) => {
    await p.waitForTimeout(640)
    await p.screenshot({ path: '.artifacts/' + name + '.png', timeout: 45000 })
  }
  await p.addInitScript(() => {
    localStorage.setItem(
      'stage12',
      JSON.stringify({
        keys: { Throttle: 'ArrowUp', Brake: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight' },
        config: { voice: false },
      }),
    )
  })
  await p.goto((process.env.GAME_URL ?? 'http://127.0.0.1:5173/') + (process.env.GPU ? '?webgpu' : ''))
  await p.waitForSelector('#loading', { state: 'hidden' })
  await p.click('#play')
  await p.waitForTimeout(3750)
  await snap('start')
  await p.keyboard.down('w')
  await p.waitForTimeout(1400)
  await p.keyboard.press('e')
  await p.waitForTimeout(1750)
  await p.waitForFunction(
    () => parseInt(document.querySelector('#raceinfo b').textContent) > 0,
    undefined,
    { timeout: 6500 },
  )
  await p.keyboard.up('w')
  for (const k of ['a', 'd', 's']) {
    await p.keyboard.down(k)
    await p.waitForTimeout(135)
    await p.keyboard.up(k)
  }
  await snap('drive')
  console.log('hud', await p.locator('#hud').innerText())
  await p.keyboard.press('c')
  await snap('cabin')
  await p.keyboard.press('c')
  await p.keyboard.press('Escape')
  await p.click('#quit')
  await p.click('#map0')
  await p.click('#night')
  await p.click('#play')
  await snap('city')
  await p.keyboard.press('Escape')
  await p.click('#quit')
  await p.click('#map2')
  await p.click('#day')
  await p.click('#play')
  await snap('beach')
  await p.keyboard.press('Escape')
  await p.click('#quit')
  await p.click('#map1')
  await p.click('#settings')
  await p.click('#resetKeys')
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('stage12')))
  assert.equal(saved.keys.Throttle, 'KeyW')
  assert.equal(saved.config.voice, false)
  await p.selectOption('#quality', '2')
  await p.click('#done')
  await p.click('#conditions')
  await p.locator('#rain').fill('80')
  await p.locator('#grip').fill('90')
  await p.locator('#damage').fill('110')
  await p.click('#applyWeather')
  assert.match(await p.innerText('#weatherName'), /80% rain/i)
  await p.click('#play')
  await p.waitForTimeout(4000)
  await p.keyboard.down('ArrowUp')
  await p.waitForTimeout(2300)
  await p.keyboard.down('ArrowLeft')
  await p.waitForTimeout(120)
  await p.keyboard.up('ArrowLeft')
  await p.keyboard.press('c')
  await p.waitForSelector('#hud.rainy.inside')
  await snap('rainCockpit')
  await p.keyboard.up('ArrowUp')
  await p.keyboard.down('ArrowDown')
  await p.waitForTimeout(520)
  await p.keyboard.up('ArrowDown')
  await p.keyboard.press('Escape')
  await p.click('#quit')
  await p.click('#conditions')
  await p.click('#defaultWeather')
  for (const [field, v] of [
    ['rain', '0'],
    ['grip', '100'],
    ['damage', '100'],
  ])
    assert.equal(await p.inputValue('#' + field), v)
  await p.click('#applyWeather')
  assert.equal(errors.length, 0)
  console.log('Chase and cockpit, arrow keys, Ultra rain and condition reset passed')
} finally {
  await b.close()
}
