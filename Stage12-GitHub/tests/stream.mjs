import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
const url = 'http://127.0.0.1:5173/'
const errors = []
let invitation
let upstreamCount = 0,
  dropped = 0,
  active = false
try {
  const open = async (name) => {
    const p = await browser.newPage({ viewport: { width: 1100, height: 700 } })
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await p.addInitScript(() =>
      localStorage.setItem('stage12', JSON.stringify({ config: { automatic: true, voice: false } })),
    )
    p.setDefaultTimeout(16000)
    p.on('pageerror', (e) => {
      errors.push(e.message)
      if (errors.length < 3) console.log(e.message.slice(0, 150))
    })
    if (name === 'Passenger') {
      // The production game has no testing hooks. Simulate a failed mirror
      // pass and one unrelated exception on early passenger frames.
      await p.route('**/src/main.ts*', async (route) => {
        const response = await route.fetch()
        await route.fulfill({
          response,
          body:
            (await response.text()) +
            `
    window.rideSamples=[]
    window.mirrorFault=false
    const originalDraw=view.draw.bind(view)
    const originalRender=view.renderer.render.bind(view.renderer)
    view.renderer.render=(scene,camera,...args)=>{
      if(camera===view.rear && !window.mirrorFault) {
        window.mirrorFault=true
        throw Error("Simulated mirror failure")
      }
      return originalRender(scene,camera,...args)
    }
    view.draw=(...args)=>{
      if (args[5]?.passenger && window.rideSamples.length===1 && !window.fault) {
        window.fault=true
        throw Error("Simulated dropped frame")
      }
      originalDraw(...args)
      if(args[5]?.passenger) window.rideSamples.push([view.camera.position.z,view.renderer.getRenderTarget()===null])
    }
    `,
        })
      })
      await p.routeWebSocket('**/room/**', (socket) => {
        const first = ++upstreamCount === 1
        const server = socket.connectToServer()
        server.onMessage((data) => {
          const m = JSON.parse(data)
          if (m.type === 'room' && m.room.phase === 'active') active = true
          if (first && active && m.type === 'frame') {
            dropped++
            return
          }
          socket.send(data)
        })
      })
    }
    await p.goto(invitation || url)
    if (!invitation) await p.click('#friends')
    await p.fill('#driver', name)
    return p
  }
  const host = await open('Pilot')
  await host.click('#create')
  await host.waitForSelector('#copy')
  await host.click('#copyRide')
  invitation = await host.evaluate(() => navigator.clipboard.readText())
  assert.equal(new URL(invitation).searchParams.get('watch'), '1')
  const viewer = await open('Passenger')
  assert.equal(await viewer.inputValue('#joinCode'), await host.locator('#panel h2').innerText())
  assert.equal(await viewer.inputValue('#joinSeat'), '1')
  await viewer.click('#join')
  await viewer.waitForSelector('#rideWith')
  await host.click('#startRoom')
  await viewer.waitForSelector('#ride')
  await host.keyboard.down('ArrowUp')
  await viewer.waitForTimeout(9200)
  console.log({
    connections: upstreamCount,
    dropped,
    clock: await viewer.innerText('#raceinfo'),
    driver: await host.innerText('#raceinfo'),
  })
  assert(active && dropped > 10)
  await viewer.waitForFunction(
    () =>
      document.querySelector('#raceinfo').innerText.includes('00:0') &&
      !document.querySelector('#raceinfo').innerText.includes('00:00'),
    undefined,
    { timeout: 3000 },
  )
  const a = await viewer.innerText('#raceinfo')
  await viewer.waitForTimeout(550)
  assert.notEqual(await viewer.innerText('#raceinfo'), a)
  const { samples, mirrorFault } = await viewer.evaluate(() => ({
    samples: window.rideSamples,
    mirrorFault: window.mirrorFault,
  }))
  assert(mirrorFault)
  assert(
    samples.length > 40 && samples.every((x) => x[1]),
    'live passenger frames must return to the visible canvas',
  )
  assert(Math.abs(samples.at(-1)[0] - samples[0][0]) > 5, 'camera should travel with the driver')
  assert.equal(await viewer.isDisabled('#nextDriver'), true)
  await viewer.keyboard.press('c')
  await viewer.waitForFunction(() => !/PASSENGER/i.test(document.querySelector('#rideSeat').innerText))
  await viewer.keyboard.press('Escape')
  await viewer.click('#reconnect')
  await viewer.waitForTimeout(800)
  assert.equal(upstreamCount, 3)
  await viewer.waitForFunction(() => /CHASE/i.test(document.querySelector('#rideSeat').innerText))
  await viewer.keyboard.press('Escape')
  await viewer.click('#quit')
  await host.keyboard.up('ArrowUp')
  assert.deepEqual(errors, ['Simulated dropped frame'])
  console.log('Co-driver stream restored and controls working')
} finally {
  await browser.close()
}
