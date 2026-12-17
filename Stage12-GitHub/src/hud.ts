import { clamp, clock, type Course, type Turn } from './course'
import type { State } from './sim'
const node = (id: string) => document.getElementById(id)!
const tach = document.createElement('canvas')
tach.width = 540
tach.height = 540
const dial = tach.getContext('2d')!
node('instruments').replaceChildren(tach)
node('hud').insertAdjacentHTML(
  'afterbegin',
  '<div id="corners"><i></i><i></i><i></i><i></i></div><div id="splits"></div>',
)
// Keep the layout and dial markings between frames. Only the hands, numbers
// and timer change continuously, even with twelve names on the leaderboard.
const race = node('raceinfo')
race.innerHTML = '<b></b><em>Progress</em><div><span>Time</span> </div>'
const progress = race.querySelector('b')!
const timer = race.querySelector('div')!.lastChild!
const markup = new Map<string, string>()
function update(id: string, html: string) {
  if (markup.get(id) === html) return
  markup.set(id, html)
  node(id).innerHTML = html
}
const a = (n: number) => (0.798 + n * 0.173) * Math.PI
function face(redline: boolean) {
  const canvas = tach.cloneNode() as HTMLCanvasElement
  const g = canvas.getContext('2d')!
  g.translate(265, 271)
  g.scale(2, 2)
  function arc(from: number, to: number, r: number, w: number, c: string) {
    g.beginPath()
    g.arc(0, 0, r, a(from), a(to))
    g.strokeStyle = c
    g.lineWidth = w
    g.stroke()
  }
  g.beginPath()
  const poly = [
    [-117, -69],
    [-102, -109],
    [-29, -103],
    [38, -109],
    [101, -122],
    [112, -92],
    [106, -64],
    [124, 16],
    [113, 54],
    [92, 61],
    [98, 87],
    [42, 99],
    [-53, 116],
    [-76, 87],
    [-105, 74],
    [-101, 48],
    [-119, 12],
  ]
  poly.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
  g.closePath()
  g.fillStyle = 'rgba(18,17,21,.71)'
  g.fill()
  arc(6.7, 8.65, 91, 11, redline ? '#ff4a29' : '#824ef4')
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (let i = 0; i <= 34; i++) {
    const n = i / 4
    g.save()
    g.rotate(a(n))
    g.fillStyle = n > 6.6 ? '#b8afff' : '#fdf9ed'
    g.fillRect(i % 4 ? 87 : 77, -(i % 4 ? 0.65 : 1.8), i % 4 ? 7 : 19, i % 4 ? 1.3 : 3.6)
    g.restore()
    if (i % 4 === 0) {
      g.font = 'italic 700 12px "Barlow Condensed",sans-serif'
      g.fillText(String(n), Math.cos(a(n)) * 65, Math.sin(a(n)) * 65)
    }
  }
  g.fillStyle = '#fff9ed'
  g.font = 'italic 700 13px "Barlow Condensed",sans-serif'
  g.fillText('×1000', 0, -36)
  return canvas
}
const faces: HTMLCanvasElement[] = []
function gauge(v: State) {
  const g = dial
  const redline = v.rpm > 6900 ? 1 : 0
  g.clearRect(0, 0, 540, 540)
  g.drawImage((faces[redline] ??= face(!!redline)), 0, 0)
  g.save()
  g.translate(265, 271)
  g.scale(2, 2)
  g.save()
  g.rotate(a(v.rpm / 1000))
  g.fillStyle = v.rpm > 7100 ? '#ff5528' : '#c1f645'
  g.beginPath()
  g.moveTo(-16, -2.5)
  g.lineTo(99, -1.1)
  g.lineTo(99, 1.1)
  g.lineTo(-16, 2.5)
  g.fill()
  g.restore()
  g.fillStyle = '#fffdf6'
  g.font = 'italic 700 24px "Barlow Condensed",sans-serif'
  g.fillText(v.gear === -1 ? 'R' : String(v.gear), 42, 23)
  g.font = 'italic 700 44px "Barlow Condensed",sans-serif'
  g.fillText(String(Math.round(v.speed * 3.6)), -7, 47)
  g.font = 'italic 700 14px "Barlow Condensed",sans-serif'
  g.fillText('KM/H', -7, 75)
  g.restore()
}
function note(t: Turn, s: number) {
  const c = t.grade <= 2 ? '#ff8453' : t.grade <= 4 ? '#fedd75' : '#bcf687'
  const path =
    t.grade === 1
      ? 'M6 21V10a6 6 0 1 1 12 0v6m-5-5 5 5 5-5'
      : t.grade < 4
        ? 'M5 22V13Q5 8 10 8H21M15 2l6 6-6 6'
        : 'M5 22q0-12 15-18M12 4h8v8'
  return (
    '<div class="note" style="--turn:' +
    c +
    '"><div><svg viewBox="0 0 25 25" style="transform:scaleX(' +
    Math.sign(t.angle) +
    ')"><path d="' +
    path +
    '"/></svg>' +
    t.grade +
    '</div><span>' +
    (s >= t.start ? 'NOW' : Math.ceil((t.start - s) / 5) * 5 + ' M') +
    '</span>' +
    (t.extra ? '<small>' + t.extra + '</small>' : '') +
    '</div>'
  )
}
export function hud(v: State, course: Course, info: string, contact: boolean) {
  const hud = node('hud')
  if (!hud.classList.contains('inside')) gauge(v)
  const turns = course.turns.filter((t) => t.end > v.s).slice(0, 2)
  update('notes', turns.map((t) => note(t, v.s)).join(''))
  const percent = Math.floor(clamp((v.s / course.length) * 100, 0, 100)) + '%'
  if (progress.textContent !== percent) progress.textContent = percent
  timer.nodeValue = ' ' + clock(v.time + v.penalty)
  update('splits', info)
  const warnings = [
    v.scrape > 0.1 ? 'SCRAPE' : v.hit > 0 && v.body < 0.1 ? 'CONTACT' : '',
    v.body > 0.009 ? 'BODY ' + Math.round(Math.min(1, v.body) * 100) + '%' : '',
    v.engine > 0.24 ? 'ENGINE ' + Math.round(v.engine * 100) + '%' : '',
    v.tyre >= 1 ? 'PUNCTURE' : '',
    v.axle > 0.3 ? 'SUSPENSION' : '',
    v.lamps >= 1 ? 'LIGHTS OUT' : '',
    v.heat > 0.5 ? 'OVERHEATING' : '',
    v.penalty ? '+' + v.penalty + ' SEC' : '',
    v.immune > 0 && contact ? 'GHOST ' + Math.ceil(v.immune) + 's' : '',
  ].filter(Boolean)
  update('damageWarning', warnings.length ? '<strong>' + warnings.join(' · ') + '</strong>' : '')
  const intensity = clamp(v.hit * 3.6, 0, 1) * clamp(0.17 + v.impactSpeed * 0.023, 0.17, 0.57)
  hud.style.setProperty(
    '--flash',
    intensity > 0 ? 'rgba(206,50,30,' + intensity.toFixed(2) + ')' : 'transparent',
  )
  hud.style.setProperty('--rush', String(Math.round(clamp((v.speed - 13) / 36, 0, 1) * 32) / 32))
  const next = turns[0]
  return next && next.start > v.s && next.start - v.s < clamp(v.speed * 4.5, 68, 188) ? next : undefined
}
