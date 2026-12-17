import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
// Sample the final cockpit image. A successful offscreen pass alone does not
// tell us if the correct lens displays it, or if a mounting arm covers it.
const gpu = process.argv.includes('--gpu')
const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
try {
  await mkdir('.artifacts', { recursive: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 150))
  })
  await page.route('**/mirror-check*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<style>body{margin:0}</style><canvas></canvas>' }),
  )
  await page.goto('http://127.0.0.1:5173/mirror-check' + (gpu ? '?webgpu' : '?webgl'))
  await page.evaluate(async (gpu) => {
    const [{ View }, { Course, offset }, { initial, settle }] = await Promise.all([
      import('/src/view.ts'),
      import('/src/course.ts'),
      import('/src/sim.ts'),
    ])
    const view = new View(document.querySelector('canvas'))
    await view.init()
    view.quality = gpu ? 2 : 1
    const course = new Course(2)
    view.stage(course, false, { name: 'Test', paint: 1, no: 12 })
    const rivals = [3, 0].map((paint) =>
      view.opponent(String(paint), { name: 'Rival', paint, no: paint + 1 }),
    )
    function at(s, side) {
      return settle(course, { ...initial(), ...offset(course.at(s), side), s, side }, true)
    }
    const driver = at(90, 0)
    window.paint = async (passenger, swap) => {
      rivals.forEach((r, i) => r.update(at(84, (swap ? -1 : 1) * (i ? 2.55 : -2.55)), 0.016))
      for (let i = 0; i < 12; i++) {
        await new Promise(requestAnimationFrame)
        view.draw(driver, 1 / 60, false, false, false, { first: true, passenger, locked: true })
      }
      if (!view.car.root.visible || view.renderer.getRenderTarget() !== null)
        throw Error('Mirror pass leaked into main view')
    }
  }, gpu)
  for (const passenger of [false, true]) {
    const samples = []
    for (const swap of [false, true]) {
      await page.evaluate(([passenger, swap]) => window.paint(passenger, swap), [passenger, swap])
      const name = passenger ? 'passenger' : 'driver'
      const image = await page.screenshot({
        path: swap ? undefined : '.artifacts/mirrors-' + name + '.png',
      })
      const counts = await page.evaluate(
        async ({ png, passenger }) => {
          const img = new Image()
          img.src = 'data:image/png;base64,' + png
          await img.decode()
          const c = document.createElement('canvas')
          c.width = 1280
          c.height = 720
          const g = c.getContext('2d')
          g.drawImage(img, 0, 0)
          return (passenger ? [126, 1047] : [222, 1154]).map((x) => {
            const p = g.getImageData(x - 40, 319, 80, 36).data
            let blue = 0,
              red = 0
            for (let i = 0; i < p.length; i += 4) {
              if (p[i + 2] > 95 && p[i + 2] > p[i] * 1.65 && p[i + 2] > p[i + 1] * 1.25) blue++
              if (p[i] > 110 && p[i] > p[i + 1] * 1.7 && p[i] > p[i + 2] * 1.9) red++
            }
            return { blue, red }
          })
        },
        { png: image.toString('base64'), passenger },
      )
      samples.push(counts)
    }
    console.log(passenger ? 'Passenger' : 'Driver', JSON.stringify(samples))
    for (const i of [0, 1]) {
      assert(samples[i][i].blue > samples[1 - i][i].blue + 20)
      assert(samples[i][1 - i].red > samples[1 - i][1 - i].red + 20)
    }
  }
  assert.deepEqual(errors, [])
  console.log('Both door mirrors followed the correct cars from both seats')
} finally {
  await browser.close()
}
