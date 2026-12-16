import { chromium } from 'playwright-core'
import { writeFile, mkdir } from 'node:fs/promises'
await mkdir('.artifacts', { recursive: true })
const b = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
const gpu = process.argv.includes('--gpu'),
  bench = process.argv.includes('--bench')
try {
  const c = await b.newContext({ viewport: { width: bench ? 1920 : 960, height: bench ? 1080 : 540 } }),
    p = await c.newPage()
  let errors = 0
  p.on('pageerror', (e) => {
    if (errors++ < 3) console.log('exception', e.stack?.slice(0, 450))
  })
  p.on('console', (m) => {
    if (m.type() === 'error' && errors++ < 5) console.log(m.text().slice(0, 320))
  })
  await p.route('**/render-check*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<style>body{margin:0}</style><canvas></canvas>' }),
  )
  await p.goto('http://127.0.0.1:5173/render-check' + (gpu ? '' : '?webgl'))
  console.log(
    await p.evaluate(async () => {
      const [{ View }, { Course, offset }, { initial, settle }] = await Promise.all([
        import('/src/view.ts'),
        import('/src/course.ts'),
        import('/src/sim.ts'),
      ])
      const canvas = document.querySelector('canvas')
      const view = new View(canvas)
      await view.init()
      window.v = view
      window.stage = (i, night, s, number = 1, quality = 1, rain = 0) => {
        view.quality = quality
        const course = new Course(i, { rain }),
          person = { paint: 1, name: 'Rally', no: 12 }
        view.stage(course, night, person)
        view.free = true
        const data = []
        for (let j = 0; j < number; j++) {
          const k = j,
            dist = s + 6.4 * Math.floor(k / 2)
          const t = offset(course.at(dist), number > 1 ? (k % 2 ? 1 : -1) * 1.41 : 0)
          const state = {
            ...initial(),
            ...t,
            pitch: (course.at(dist + 1).y - course.at(dist - 1).y) / 2,
            speed: 22,
          }
          state.side = number > 1 ? (k % 2 ? 1 : -1) * 1.41 : 0
          settle(course, state, true)
          if (j !== 0) {
            const car = view.opponent(String(j), { ...person, paint: j % 6, no: j })
            car.update(state, 0.016)
          }
          data.push(state)
        }
        window.paint = () => view.draw(data[0], 0.016, false, night)
        window.paint()
      }
      const ctx = view.renderer.getContext?.()
      return [
        view.renderer.constructor.name,
        ctx?.getExtension?.('WEBGL_debug_renderer_info') && ctx.getParameter(37446),
        view.renderer.backend?.constructor.name,
      ]
    }),
  )
  if (!bench) {
    for (const [i, night, s] of [
      [1, false, 133],
      [0, true, 185],
      [2, false, 230],
      [1, true, 401],
      [0, false, 132],
      [2, true, 595],
    ]) {
      await p.evaluate(([i, n, s]) => stage(i, n, s), [i, night, s])
      await p.waitForTimeout(600)
      await p.evaluate(() => {
        for (let i = 0; i < 4; i++) paint()
      })
      await p.screenshot({ path: '.artifacts/stage' + i + Number(night) + '.png' })
      if (i === 0 ? night : !night) {
        const url = await p.evaluate(() => {
          v.car.root.visible = false
          paint()
          return document.querySelector('canvas').toDataURL('image/webp', 0.92)
        })
        await writeFile('public/assets/map' + i + '.webp', Buffer.from(url.split(',')[1], 'base64'))
      }
    }
  } else {
    for (const [id, night, n, quality, rain = 0] of [
      [1, false, 1, 1],
      [1, true, 12, 1],
      [1, true, 12, 1, 85],
      [0, true, 12, 1],
      [2, true, 12, 1],
      ...(gpu ? [[1, false, 1, 2]] : []),
    ]) {
      console.log(
        id,
        night,
        n,
        quality,
        rain,
        await p.evaluate(
          async ([id, night, n, quality, rain]) => {
            stage(id, night, 110, n, quality, rain)
            await new Promise((r) => setTimeout(r, 600))
            const times = []
            for (let j = 0; j < 150; j++) {
              const now = await new Promise(requestAnimationFrame)
              if (j > 28) times.push(now)
              paint()
            }
            const dt = times
              .slice(1)
              .map((t, i) => t - times[i])
              .sort((a, b) => a - b)
            return {
              fps: Math.round(((times.length - 1) * 1000) / (times.at(-1) - times[0])),
              p95: Math.round(dt[Math.floor(dt.length * 0.95)]),
            }
          },
          [id, night, n, quality, rain],
        ),
      )
    }
  }
  if (errors) throw Error(errors + ' errors')
} finally {
  await b.close()
}
