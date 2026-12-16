// Photograph each stage in six directions. Reproject those faces to a small
// equirectangular map for clear coat, glass and polished trim.
import { chromium } from 'playwright-core'
import { writeFile } from 'node:fs/promises'
const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--use-angle=metal'] })
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 320 } })
  await page.route('**/probe*?webgl', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<canvas></canvas>' }),
  )
  await page.goto('http://127.0.0.1:5173/probe?webgl')
  await page.evaluate(async () => {
    const [{ View }, { Course }] = await Promise.all([import('/src/view.ts'), import('/src/course.ts')])
    const canvas = document.querySelector('canvas')
    const view = new View(canvas)
    await view.init()
    window.capture = (id, night) => {
      const course = new Course(id)
      view.stage(course, night, { name: 'R4', no: 12, paint: 1 })
      view.car.root.visible = false
      const camera = view.camera
      const origin = course.at([148, 114, 82][id])
      camera.fov = 90
      camera.position.set(origin.x, origin.y + 1.5, origin.z)
      camera.updateProjectionMatrix()
      view.scenery.update(camera.position, origin.s, origin.a, false, 1, 1 / 60)
      const n = canvas.width
      const image = document.createElement('canvas')
      image.width = n
      image.height = n
      const g = image.getContext('2d', { willReadFrequently: true })
      const faces = []
      for (const [x, y, z] of [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ]) {
        camera.up.set(0, y ? 0 : 1, y)
        camera.lookAt(camera.position.x + x, camera.position.y + y, camera.position.z + z)
        view.renderer.render(view.scene, camera)
        g.drawImage(canvas, 0, 0)
        faces.push({ m: camera.matrixWorld.elements.slice(), color: g.getImageData(0, 0, n, n).data })
      }
      const width = (image.width = 1024),
        height = (image.height = 512)
      const out = g.createImageData(width, height)
      for (let py = 0; py < height; py++) {
        const latitude = (0.5 - (py + 0.5) / height) * Math.PI
        const y = Math.sin(latitude),
          radius = Math.cos(latitude)
        for (let px = 0; px < width; px++) {
          const angle = ((px + 0.5) / width - 0.5) * 2 * Math.PI
          const x = radius * Math.cos(angle),
            z = radius * Math.sin(angle)
          const a = Math.abs(x),
            b = Math.abs(y),
            c = Math.abs(z)
          const { m, color } =
            faces[a > b && a > c ? Number(x < 0) : b > c ? 2 + Number(y < 0) : 4 + Number(z < 0)]
          const d = Math.max(a, b, c)
          const tx = Math.min(n - 1, Math.floor(0.5 * n * (1 + (m[0] * x + m[1] * y + m[2] * z) / d)))
          const ty = Math.min(n - 1, Math.floor(0.5 * n * (1 - (m[4] * x + m[5] * y + m[6] * z) / d)))
          const p = (py * width + px) * 4,
            i = (ty * n + tx) * 4
          for (let k = 0; k < 3; k++) out.data[p + k] = color[i + k]
          out.data[p + 3] = 255
        }
      }
      g.putImageData(out, 0, 0)
      return image.toDataURL('image/webp', 0.9)
    }
  })
  for (const id of [0, 1, 2])
    for (const night of [false, true]) {
      const data = await page.evaluate(([i, n]) => capture(i, n), [id, night])
      const name = 'public/assets/reflection' + id + Number(night) + '.webp'
      await writeFile(name, Buffer.from(data.split(',')[1], 'base64'))
      console.log(name)
    }
} finally {
  await browser.close()
}
