import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
const url = process.env.GAME_URL || 'http://127.0.0.1:5173/'
const errors = []
async function open(name, webgl = true) {
  const p = await browser.newPage({
    viewport: name === 'Kai' ? { width: 1280, height: 768 } : { width: 960, height: 640 },
  })
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(name, e.stack)
  })
  p.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.log(name, m.text().slice(0, 230))
    }
  })
  await p.goto(url + (webgl ? '?webgl' : '?webgpu'))
  await p.waitForSelector('#loading', { state: 'hidden', timeout: 45000 }).catch(async (e) => {
    console.log('Loading', name, p.url(), await p.locator('#loading').innerText())
    throw e
  })
  console.log(name, 'ready')
  await p.click('#friends')
  await p.fill('#driver', name)
  return p
}
async function create(host) {
  await host.click('#create')
  await host.waitForSelector('#copy')
  return host.locator('#panel h2').innerText()
}
async function join(p, code, watch = false) {
  await p.fill('#joinCode', code)
  await p.selectOption('#joinSeat', watch ? '1' : '0')
  await p.click('#join')
  await p.waitForSelector('#copy:visible, #ride:visible')
}
async function expectView(page, inside, passenger) {
  await page.waitForFunction(
    ([inside, passenger]) => {
      const hud = document.querySelector('#hud')
      return (
        !hud.hidden &&
        hud.classList.contains('inside') === inside &&
        hud.classList.contains('passenger') === passenger
      )
    },
    [inside, passenger],
  )
}
async function driver(page, name) {
  await page.waitForFunction(
    (name) => document.getElementById('rideName').textContent.includes(name),
    name,
  )
}
async function leave(p) {
  await p.keyboard.press('Escape')
  await p.click('#quit')
  await p.waitForSelector('#friends')
}
async function locked(p, inside, passenger) {
  await expectView(p, inside, passenger)
  await p.keyboard.press('c')
  await p.waitForSelector('#toast')
  assert.match(await p.locator('#toast').innerText(), /camera locked/i)
  await p.waitForTimeout(240)
  await expectView(p, inside, passenger)
}
try {
  const viewer = await open('Kai', !process.env.GPU),
    host = await open('Mira'),
    rival = await open('Alex')
  const code = await create(host)
  await join(rival, code)
  await join(viewer, code, true)
  await viewer.waitForSelector('#rideWith')
  await viewer.selectOption('#rideWith', '1')
  assert(await host.isChecked('#collisions'))
  assert(await viewer.isDisabled('#cameraLock'))
  assert(await rival.isDisabled('#collisions'))
  console.log('Lobby seat selection ready')
  await host.uncheck('#collisions')
  await viewer.waitForFunction(() => !document.getElementById('collisions').checked)
  await host.selectOption('#mode', '1')
  await host.waitForFunction(() => document.getElementById('collisions').disabled)
  await host.selectOption('#mode', '0')
  await host.waitForFunction(() => !document.getElementById('collisions').disabled)
  assert(!(await host.isChecked('#collisions')))
  assert.equal(await viewer.inputValue('#rideWith'), '1')
  console.log('Saving view')
  await viewer.screenshot({ path: '.artifacts/copilotLobby.png' })
  await host.click('#startRoom')
  await viewer.waitForSelector('#ride')
  console.log('On board')
  await driver(viewer, 'Alex')
  await expectView(viewer, true, true)
  await viewer.keyboard.press('ArrowLeft')
  await driver(viewer, 'Mira')
  await viewer.click('#nextDriver')
  await driver(viewer, 'Alex')
  await viewer.keyboard.press('c')
  await expectView(viewer, false, false)
  await viewer.click('#rideCamera')
  await expectView(viewer, true, true)
  await viewer.mouse.move(20, 650)
  await viewer.keyboard.press('r')
  await viewer.waitForFunction(() =>
    /00:(?!00)\d{2}/.test(document.getElementById('raceinfo').innerText),
  )
  await rival.keyboard.down('ArrowUp')
  await rival.waitForTimeout(1850)
  await rival.keyboard.press('e')
  await viewer.waitForTimeout(1000)
  console.log('Saving view')
  await viewer.screenshot({ path: '.artifacts/copilot.png' })
  await rival.keyboard.up('ArrowUp')
  assert.match(await viewer.locator('#splits').innerText(), /P1 \/ 2/)
  assert.doesNotMatch(await viewer.locator('#splits').innerText(), /KAI/i)
  await leave(rival)
  await driver(viewer, 'Mira')
  assert(await viewer.isDisabled('#nextDriver'))
  await leave(host)
  await viewer.waitForSelector('#startRoom')
  assert(await viewer.isDisabled('#startRoom'))
  await viewer.click('#exit')
  console.log(
    'Free camera, two drivers with collisions off, passenger switching, disconnect and host migration passed',
  )
  for (const [camera, inside] of [
    ['1', true],
    ['2', false],
  ]) {
    await host.click('#friends')
    await viewer.click('#friends')
    const id = await create(host)
    if (!inside) {
      await host.selectOption('#mode', '1')
      await host.waitForFunction(() => document.getElementById('collisions').disabled)
    }
    await host.selectOption('#cameraLock', camera)
    await join(viewer, id)
    await viewer.selectOption('#seat', '1')
    await host.waitForFunction(() =>
      document.querySelector('.drivers')?.innerText.toLowerCase().includes('co-drivers'),
    )
    assert.equal(await viewer.inputValue('#cameraLock'), camera)
    await host.click('#startRoom')
    await viewer.waitForSelector('#ride')
    console.log('On board')
    await locked(host, inside, false)
    await locked(viewer, inside, inside)
    assert(await viewer.isDisabled('#rideCamera'))
    if (inside) {
      await viewer.waitForFunction(() =>
        /00:(?!00)\d{2}/.test(document.getElementById('raceinfo').innerText),
      )
      await rival.click('#friends')
      await rival.fill('#joinCode', id)
      await rival.click('#join')
      await rival.waitForFunction(() => document.querySelector('#joinSeat')?.value === '1')
      assert.equal(await rival.inputValue('#joinCode'), id)
      await rival.click('#join')
      await rival.waitForSelector('#ride')
      await driver(rival, 'Mira')
      await locked(rival, true, true)
      await leave(rival)
    } else {
      await viewer.waitForFunction(() =>
        /00:(?!00)\d{2}/.test(document.getElementById('raceinfo').innerText),
      )
      await host.keyboard.press('r')
      await viewer.waitForFunction(() => document.getElementById('raceinfo').innerText.includes('00:00'))
      await expectView(viewer, false, false)
      await viewer.keyboard.press('Escape')
      assert.equal(await viewer.locator('#restart').count(), 0)
      await viewer.click('#resume')
    }
    await leave(viewer)
    await leave(host)
    console.log(
      inside
        ? 'Cockpit lock, lobby seat change, live late joins passed'
        : 'Chase lock in Time Attack and following a retry passed',
    )
  }
  await host.click('#play')
  await expectView(host, false, false)
  await host.keyboard.press('c')
  await expectView(host, true, false)
  assert.equal(errors.length, 0, errors.join('\n'))
  console.log('Returned to solo with free camera')
} finally {
  await browser.close()
}
