import * as T from 'three'
import { clamp, random } from './course'

export class Shower {
  line: T.LineSegments
  private drops: Float32Array
  private previous = new T.Vector3()
  private readonly rand = random(483)
  constructor(
    readonly amount: number,
    night: boolean,
  ) {
    const count = Math.round(amount * 4210)
    this.drops = new Float32Array(count * 6)
    for (let i = 0; i < this.drops.length; i += 6) {
      this.drops[i] = this.rand() * 52 - 26
      this.drops[i + 1] = this.rand() * 19 - 6
      this.drops[i + 2] = this.rand() * 52 - 26
    }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(this.drops, 3).setUsage(T.DynamicDrawUsage))
    this.line = new T.LineSegments(
      geo,
      new T.LineBasicMaterial({
        transparent: true,
        depthWrite: false,
        color: night ? 0x99bcdb : 0xdfeef3,
        opacity: 0.14 + amount * 0.18,
      }),
    )
    this.line.frustumCulled = false
  }
  update(pos: T.Vector3, dt: number, enabled: boolean) {
    const o = this.line
    o.visible = enabled
    o.position.copy(pos)
    const dx = pos.x - this.previous.x,
      dz = pos.z - this.previous.z,
      dy = pos.y - this.previous.y
    this.previous.copy(pos)
    if (!enabled) return
    const a = this.drops
    for (let j = 0; j < a.length; j += 6) {
      let x = a[j] + dt * 2.8 - dx,
        z = a[j + 2] - dz,
        y = a[j + 1] - dt * (15 + (j % 7)) - dy
      if (Math.abs(x) > 26 || Math.abs(z) > 26 || y < -6 || y > 14) {
        x = this.rand() * 52 - 26
        z = this.rand() * 52 - 26
        y = this.rand() * 13 + 1
      }
      const h = (0.18 + (0.23 * (j % 17)) / 17) * clamp((x * x + z * z - 4.8) / 5, 0, 1)
      a[j] = x
      a[j + 1] = y
      a[j + 2] = z
      a[j + 3] = x - h * 0.154
      a[j + 4] = y + h
      a[j + 5] = z + 0.021 * h
    }
    o.geometry.attributes.position.needsUpdate = true
  }
}
// Animated water beads and a paired sweep, drawn in the windshield's own UV space.
export class Windshield {
  private g: CanvasRenderingContext2D
  texture: T.CanvasTexture
  private last = 0
  private elapsed = 0
  private phase = 0
  private rand = random(448)
  private drops: { x: number; y: number; r: number }[] = []
  constructor(private amount: number) {
    const c = document.createElement('canvas')
    c.width = 1024
    c.height = 416
    this.g = c.getContext('2d')!
    this.texture = new T.CanvasTexture(c)
    this.texture.colorSpace = T.SRGBColorSpace
    this.texture.generateMipmaps = false
    this.texture.minFilter = T.LinearFilter
  }
  update(dt: number, falling: boolean) {
    this.elapsed += dt
    if (this.elapsed - this.last < 1 / 32) return
    const delta = Math.min(0.1, this.elapsed - this.last)
    this.last = this.elapsed
    this.phase += delta * (1.9 + 4.3 * this.amount)
    const g = this.g
    g.clearRect(0, 0, 1024, 416)
    const angle = 0.047 + 1.62 * (0.5 - 0.5 * Math.cos(this.phase))
    if (falling) {
      const count = Math.floor(2360 * this.amount * delta)
      for (let j = 0; j < count; j++)
        this.drops.push({ x: this.rand() * 1024, y: this.rand() * 416, r: 0.8 + this.rand() ** 3 * 4.4 })
    }
    const anchors = [437, 905]
    this.drops = this.drops
      .filter((d) => {
        d.y += delta * d.r * 3.75
        if (d.y >= 421) return false
        for (const x of anchors) {
          if (
            Math.abs(Math.atan2(423 - d.y, x - d.x) - angle) < 0.143 &&
            Math.hypot(d.x - x, d.y - 423) < 406
          )
            return false
        }
        return true
      })
      .slice(-1250)
    g.lineWidth = 0.89
    for (const d of this.drops) {
      g.fillStyle = 'rgba(20,35,51,.19)'
      g.beginPath()
      g.ellipse(d.x, d.y, d.r * 0.77, d.r, 0, 0, 2 * Math.PI)
      g.fill()
      g.strokeStyle = 'rgba(228,247,255,.59)'
      g.beginPath()
      g.arc(d.x, d.y, d.r * 0.73, 0.39, 2.26)
      g.stroke()
    }
    g.lineCap = 'round'
    for (const x of anchors) {
      g.save()
      g.translate(x, 423)
      g.rotate(angle)
      g.strokeStyle = '#1b2025'
      g.lineWidth = 6
      g.beginPath()
      g.moveTo(0, 0)
      g.lineTo(-184, 3)
      g.lineTo(-246, 0)
      g.stroke()
      g.lineWidth = 10
      g.beginPath()
      g.moveTo(-91, 0)
      g.lineTo(-403, 0)
      g.stroke()
      g.strokeStyle = '#4f5758'
      g.lineWidth = 2
      g.stroke()
      g.restore()
    }
    this.texture.needsUpdate = true
  }
}
