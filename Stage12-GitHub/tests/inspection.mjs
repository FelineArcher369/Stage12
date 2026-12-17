import { chromium } from 'playwright-core'
import { mkdir } from 'node:fs/promises'
await mkdir('.artifacts', { recursive: true })
const b = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
const gpu = process.argv.includes('--gpu'),
  bench = process.argv.includes('--bench')
try {
  const c = await b.newContext({ viewport: { width: bench ? 1920 : 1280, height: bench ? 1080 : 720 } }),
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
      const [{ View }, { Course, offset }, { initial, settle, Sim }] = await Promise.all([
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
        window.crash = () => {
          const sim = new Sim(course, true)
          const driver = sim.add('driver'),
            other = sim.add('rival')
          // Offset collision with an oncoming car on the forest straight.
          for (const [car, speed, where, side, heading] of [
            [driver, 26, 106, 0, 0],
            [other, 23, 124, -0.59, Math.PI],
          ]) {
            const t = offset(course.at(where), side)
            sim.restore(
              car,
              settle(
                course,
                {
                  ...initial(),
                  ...t,
                  a: t.a + heading,
                  speed,
                  vz: -speed * Math.cos(heading),
                  side,
                  gear: 3,
                },
                true,
              ),
            )
          }
          for (let i = 0; i < 55 && !driver.v.respawnTicks; i++) sim.tick()
          Object.assign(data[0], driver.v)
          sim.free()
          if (!data[0].respawnTicks || data[0].dentFL + data[0].dentFR < 0.7)
            throw Error('Expected a severe frontal impact')
        }
        window.state = data[0]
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

  for (const [i, night, where, name, rain, quality] of [
    [1, false, 1550, 'high', 0, 2],
    [1, true, 112, 'inside', 55, 2],
    [2, false, 90, 'dash', 0, 1],
    [2, false, 230, 'storm', 100, 2],
    [1, false, 116, 'wrecked', 0, 1],
    [1, false, 116, 'impact', 0, 2],
    [0, true, 152, 'wetstreet', 80, 2],
  ]) {
    await p.evaluate(
      ([i, night, s, name, rain, quality]) => {
        v.first = ['inside', 'dash'].includes(name)
        stage(i, night, s, 1, quality, rain)
        if (name === 'impact') crash()
        if (name === 'wrecked')
          Object.assign(state, {
            dentFL: 1.07,
            dentFR: 0.46,
            doorL: 0.24,
            engine: 1.1,
            axle: 0.93,
            tyre: 1.06,
            body: 1.27,
            bentWheel: 0,
            impactSide: -0.77,
            impactLong: 1,
            respawnTicks: 80,
          })
      },
      [i, night, where, name, rain, quality],
    )
    await p.waitForTimeout(660)
    await p.evaluate(async (impact) => {
      for (let i = 0; i < (impact ? 8 : 14); i++) {
        await new Promise(requestAnimationFrame)
        paint()
      }
      if (impact && !v.impacts.chips.mesh.count) throw Error('Impact fragments missing')
    }, name === 'impact')
    await p.screenshot({ path: '.artifacts/' + name + '.png' })
  }
  if (errors) throw Error(errors + ' errors')
} finally {
  await b.close()
}
