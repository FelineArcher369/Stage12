import { chromium } from 'playwright-core'
const b = await chromium.launch({
  headless: true,
  args: ['--enable-gpu', '--use-angle=metal', '--no-first-run'],
})
try {
  const c = await b.newContext({ viewport: { width: 1360, height: 820 } })
  const p = await c.newPage()
  let count = 0
  p.on('console', (m) => {
    if (count++ < 18) console.log(m.type(), m.text().slice(0, 450))
  })
  p.on('pageerror', (e) => console.log(e.stack?.slice(0, 900)))
  await p.goto('http://127.0.0.1:5173/' + (process.env.QUERY || ''))
  await p.waitForTimeout(3500)
  console.log(
    await p.evaluate(() => [
      document.body.innerText.slice(0, 320),
      navigator.gpu?.getPreferredCanvasFormat(),
    ]),
  )
  await p.screenshot({ path: '.artifacts/menu.png', timeout: 30000 })
} finally {
  await b.close()
}
