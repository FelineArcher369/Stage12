import { clamp, random, clock, type Course } from './course'
import type { State } from './sim'

type Ctx = CanvasRenderingContext2D
export function walnut(g: Ctx) {
  const rnd = random(125)
  const color = g.createLinearGradient(0, 0, 0, 256)
  color.addColorStop(0, '#542d23')
  color.addColorStop(0.4, '#a3623b')
  color.addColorStop(0.78, '#844424')
  color.addColorStop(1, '#4e2819')
  g.fillStyle = color
  g.fillRect(0, 0, 1024, 256)
  for (let i = 0; i < 1700; i++) {
    const y = rnd() * 310 - 32,
      x = rnd() * 1800 - 810
    g.strokeStyle = i % 2 ? '#160c051c' : '#ffd28012'
    g.lineWidth = 0.5 + rnd() * 1.9
    g.beginPath()
    for (let j = 0; j < 58; j++) {
      const u = x + 16 * j
      g.lineTo(
        u,
        y +
          7 * Math.sin(u * 0.012 + y * 0.031) +
          4 * Math.sin(u * 0.004 - y * 0.06) +
          Math.sin(u * 0.054 + y * 0.11),
      )
    }
    g.stroke()
  }
}
function dial(
  g: Ctx,
  x: number,
  y: number,
  max: number,
  count: number,
  reading: number,
  label: string,
  red = 1.01,
) {
  g.save()
  g.translate(x, y)
  const radial = g.createRadialGradient(0, 0, 32, 0, 0, 196)
  radial.addColorStop(0, '#212226')
  radial.addColorStop(0.87, '#0c0e13')
  radial.addColorStop(1, '#030406')
  g.fillStyle = radial
  g.beginPath()
  g.arc(0, 0, 195, 0, Math.PI * 2)
  g.fill()
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const a = (i: number) => Math.PI * (0.782 + 1.438 * i)
  for (let i = 0; i <= count * 4; i++) {
    const t = i / (count * 4),
      cs = Math.cos(a(t)),
      sn = Math.sin(a(t))
    g.lineWidth = i % 4 ? 2 : 5
    g.strokeStyle = g.fillStyle = t >= red ? '#ff5636' : '#ffe1b0'
    g.beginPath()
    g.moveTo(cs * 174, sn * 174)
    g.lineTo(cs * (i % 4 ? 161 : 149), sn * (i % 4 ? 161 : 149))
    g.stroke()
    if (!(i % 4)) {
      g.font = 'bold 26px Arial'
      g.fillText(String(Math.round(t * max)), cs * 121, sn * 121)
    }
  }
  g.fillStyle = '#f5c799'
  g.font = 'bold 18px monospace'
  g.fillText(label, 0, 62)
  g.rotate(a(clamp(reading / max, 0, 1)))
  g.shadowColor = '#ff520e'
  g.shadowBlur = 12
  g.fillStyle = '#ff6731'
  g.beginPath()
  g.moveTo(-32, -6)
  g.lineTo(165, -1.8)
  g.lineTo(165, 1.8)
  g.lineTo(-32, 6)
  g.fill()
  g.shadowBlur = 0
  g.fillStyle = '#3b3934'
  g.beginPath()
  g.arc(0, 0, 18, 0, Math.PI * 2)
  g.fill()
  g.restore()
}
export function cluster(g: Ctx, v: State) {
  g.fillStyle = '#0d1015'
  g.fillRect(0, 0, 1024, 400)
  dial(g, 202, 200, 240, 12, v.speed * 3.6, 'KM/H')
  dial(g, 822, 200, 9, 9, v.rpm / 1000, 'x1000', 0.76)
  g.fillStyle = '#000'
  g.fillRect(412, 67, 200, 285)
  g.fillStyle = '#f9c16b'
  g.textAlign = 'center'
  g.font = 'bold 110px monospace'
  g.fillText(v.gear > 0 ? String(v.gear) : 'R', 512, 190)
  g.fillStyle = '#f4d6ae'
  g.font = 'bold 64px monospace'
  g.fillText(
    Math.round(v.speed * 3.6)
      .toString()
      .padStart(3, '0'),
    512,
    283,
  )
  for (let i = 0; i < 5; i++) {
    g.fillStyle = v.rpm > 4100 + i * 720 ? (i > 2 ? '#ff4122' : '#ffc83a') : '#332720'
    g.fillRect(417 + 39 * i, 315, 32, 15)
  }
}
export function trip(g: Ctx, v: State, c: Course) {
  g.fillStyle = '#141715'
  g.fillRect(0, 0, 512, 208)
  g.textAlign = 'left'
  g.fillStyle = '#c9d599'
  g.font = 'bold 35px monospace'
  g.fillText(
    'SS 0' + (c.id + 1) + '    ' + (Math.max(0, c.length - v.s) / 1000).toFixed(2) + ' KM',
    16,
    53,
  )
  g.fillStyle = '#f8bb78'
  g.font = 'bold 63px monospace'
  g.fillText(clock(v.time + v.penalty), 13, 136)
  g.fillStyle = '#777d61'
  g.fillRect(18, 165, 475, 10)
  g.fillStyle = '#fad082'
  g.fillRect(18, 165, 475 * clamp(v.s / c.length, 0, 1), 10)
}

// The passenger's route card follows the same turn list as the dashboard HUD.
export function paceNotes(g: Ctx, v: State, c: Course) {
  g.fillStyle = '#fff2d1'
  g.fillRect(0, 0, 512, 396)
  g.fillStyle = '#213047'
  g.font = 'bold italic 32px Arial'
  g.textAlign = 'left'
  g.fillText('SS 0' + (c.id + 1) + '     /     PACE NOTES', 22, 56)
  const upcoming = c.turns.filter((t) => t.end > v.s).slice(0, 3)
  for (let i = 0; i < 3; i++) {
    const y = 82 + 100 * i,
      turn = upcoming[i]
    g.fillStyle = i ? '#c3b697' : '#ffc265'
    g.fillRect(12, y, 488, i ? 3 : 96)
    if (i > upcoming.length) continue
    g.fillStyle = '#19243b'
    g.textAlign = 'left'
    g.font = 'bold italic 60px Arial'
    g.fillText(turn ? (turn.angle < 0 ? 'L' : 'R') + turn.grade : 'FINISH', 24, y + 68)
    if (turn?.extra) {
      g.font = 'bold 29px Arial'
      g.fillText(turn.extra.toUpperCase(), 122, y + 60, 150)
    }
    const dist = (turn ? turn.start : c.length) - v.s
    g.textAlign = 'right'
    g.font = 'bold 47px Arial'
    g.fillText(dist <= 0 ? 'NOW' : Math.ceil(dist / 5) * 5 + ' M', 484, y + 64)
  }
}
