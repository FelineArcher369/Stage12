import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.on('pageerror', (e) => console.error(e.message.slice(0, 130)))
  await page.route('**/camera-check*', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }),
  )
  await page.goto('http://127.0.0.1:5173/camera-check?webgl')
  const rows = await page.evaluate(async () => {
    const [{ View }, { Course }, { initial, settle }] = await Promise.all([
      import('/src/view.ts'),
      import('/src/course.ts'),
      import('/src/sim.ts'),
    ])
    const view = new View(document.querySelector('canvas'))
    await view.init()
    const course = new Course(1)
    view.stage(course, false, { name: 'Driver', no: 12, paint: 1 })
    // Measure the projected centre of the car in pixels. Skip rasterisation
    // so the same timing pattern can be compared on any graphics processor.
    view.renderer.render = () => {}
    const results = []
    for (const test of ['alternating ticks', 'rough gravel', 'off road']) {
      view.free = true
      const rows = []
      for (let i = 0; i < 240; i++) {
        const t = (test === 'alternating ticks' ? Math.floor(i / 2) : i / 2) / 60
        const p = course.at(4 + t * 28)
        const v = settle(course, { ...initial(), ...p, time: t, speed: 28, vz: -28 }, true)
        if (test === 'rough gravel') {
          v.pitch += 0.028 * Math.sin(t * 53)
          v.roll += 0.023 * Math.sin(t * 42)
          v.y += 0.024 * Math.cos(t * 45)
          v.steer += 0.12 * Math.sin(t * 39)
        }
        if (test === 'off road') {
          v.side = 5.7
          v.x += 5.7
          v.y = course.height(p.s, 5.7)
        }
        view.draw(v, 1 / 120, false, false)
        const cam = view.camera
        cam.updateMatrixWorld(true)
        const center = view.car.root.position.clone()
        center.y += 0.81
        const dist = cam.position.distanceTo(center)
        const project = center.project(cam)
        rows.push({ x: project.x * 720, y: project.y * 450, dist })
      }
      const diff = rows
        .slice(50)
        .map((p, i) => Math.hypot(p.x - rows[i + 49].x, p.y - rows[i + 49].y))
        .sort((a, b) => a - b)
      results.push({
        test,
        p95step: +diff[Math.floor(diff.length * 0.95)].toFixed(3),
        worstStep: +diff.at(-1).toFixed(3),
        minDistance: +Math.min(...rows.map((r) => r.dist)).toFixed(2),
      })
    }
    return results
  })
  console.log(rows)
  for (const row of rows) {
    assert(row.p95step < 0.75, 'chase view jumped during ' + row.test)
    assert(row.minDistance > 5, 'chase camera collapsed during ' + row.test)
  }
} finally {
  await browser.close()
}
