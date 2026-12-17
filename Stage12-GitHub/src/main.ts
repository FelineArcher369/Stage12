import { WebGPURenderer } from 'three/webgpu'
import './game.css'
import { Controls, defaultBindings } from './input'
import {
  Course,
  conditions,
  cameras,
  clamp,
  stages,
  clock,
  idle,
  type Input,
  type Setup,
  type Profile,
} from './course'
import { Sim, initial, dt, rejoinTicks, type State, type Driver } from './sim'
import { roomVersion } from './vehicle'
import { View } from './view'
import { paints, trims } from './car'
import { maxDrivers, maxSpectators, unpack, type Room, type Member } from './wire'
import { SpectatorFeed } from './spectator'
import { interpolatePose, renderPose } from './motion'
const el = (id: string) => document.getElementById(id)!
const bind = (id: string, fn: () => void) => (el(id).onclick = fn)
const hide = (id: string, hidden = true) => (el(id).hidden = hidden)
const config = {
  quality: 1,
  adaptive: true,
  voice: true,
  volume: 0.42,
  engineVolume: 0.86,
  ambience: true,
  ambientVolume: 0.65,
  soundTracing: true,
  automatic: false,
  dead: 0.12,
  vibration: true,
  ghost: true,
}
const keys = { ...defaultBindings }
let profile: Profile = { name: 'Driver', no: 12, paint: 1 }
try {
  const saved = JSON.parse(localStorage.getItem('stage12') || '{}')
  Object.assign(profile, saved.profile)
  Object.assign(config, saved.config)
  for (const action of Object.keys(keys)) {
    const key = saved.keys?.[action]
    if (typeof key === 'string' && /^[a-zA-Z0-9]{2,32}$/.test(key)) keys[action] = key
  }
} catch {}
function save() {
  localStorage.setItem('stage12', JSON.stringify({ profile, config, keys }))
}
// WebGL submits crowded grids with less CPU work on Apple Silicon.
// Ultra still starts on WebGPU for its HDR bloom pass.
const view = new View(el('road') as HTMLCanvasElement, config.quality < 2)
let setup: Setup = { ...conditions(), stage: 1, night: false, mode: 'time' },
  course: Course
let sim: Sim | undefined,
  me: Driver | undefined,
  menu = true,
  shop = false,
  lights = true,
  paused = false,
  finished = false,
  stamp = 0,
  acc = 0
let toastTimer = 0
function toast(msg: string) {
  el('toast').textContent = msg
  hide('toast', false)
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => hide('toast'), 4000)
}
function panel(html: string) {
  el('panel').innerHTML = html
  hide('overlay', false)
  el('overlay').classList.toggle('shop', shop)
}
function close() {
  hide('overlay')
  shop = false
  el('overlay').classList.remove('shop')
}
function btn(id: string, name: string, primary = false) {
  return (
    '<button id="' +
    id +
    '" class="' +
    (primary ? 'primary' : 'minor') +
    '">' +
    name +
    (primary ? ' <span>→</span>' : '') +
    '</button>'
  )
}
function actions(...elements: string[]) {
  return '<div class="actions">' + elements.join('') + '</div>'
}
function row(label: string, html: string) {
  return '<label class="row">' + label + html + '</label>'
}
function select(id: string, items: string[], i: number) {
  return (
    '<select id="' +
    id +
    '">' +
    items
      .map((t, j) => '<option value="' + j + '" ' + (j === i ? 'selected' : '') + '>' + t + '</option>')
      .join('') +
    '</select>'
  )
}
function value(id: string) {
  return (el(id) as HTMLInputElement).value
}
const fields = ['rain', 'grip', 'damage'] as const
function weatherControls() {
  const c = conditions(setup)
  const range = (name: (typeof fields)[number], min: number, max: number) =>
    '<span class="slider"><input id="' +
    name +
    '" type="range" min="' +
    min +
    '" max="' +
    max +
    '" step="5" value="' +
    c[name] +
    '"><output>' +
    c[name] +
    '%</output></span>'
  return (
    row('Rain', range('rain', 0, 100)) +
    row('Tyre grip', range('grip', 70, 120)) +
    row('Damage', range('damage', 50, 150))
  )
}
function readConditions() {
  return { rain: +value('rain'), grip: +value('grip'), damage: +value('damage') }
}
function hookRanges() {
  for (const field of fields)
    el(field).oninput = () => {
      el(field).nextElementSibling!.textContent = value(field) + '%'
    }
}
bind('conditions', () => {
  panel(
    '<small>Solo · Stage settings</small><h2>Conditions</h2>' +
      weatherControls() +
      '<p>Rain reduces traction, especially on tarmac. Each combination has separate best times and ghosts.</p>' +
      actions(
        btn('defaultWeather', 'Reset'),
        btn('backWeather', 'Cancel'),
        btn('applyWeather', 'Apply', true),
      ),
  )
  hookRanges()
  bind('backWeather', close)
  bind('defaultWeather', () => {
    const c = conditions()
    for (const field of fields) {
      ;(el(field) as HTMLInputElement).value = String(c[field])
      el(field).dispatchEvent(new Event('input'))
    }
  })
  bind('applyWeather', () => {
    Object.assign(setup, readConditions())
    stage()
    close()
  })
})
function stage() {
  displayBest()
  const i = setup.stage,
    info = stages[i]
  course = new Course(i, setup)
  el('weatherName').textContent = course.rain
    ? setup.rain + '% rain'
    : course.grip !== 1 || course.damage !== 1
      ? 'Custom'
      : 'Conditions'
  el('hud').classList.toggle('rainy', course.rain > 0)
  view.quality = config.quality
  view.stage(course, setup.night, profile)
  lights = setup.night || course.rain > 0.3
  el('hud').classList.toggle('night', setup.night)
  el('sub').textContent = 'Time attack  /  SS 0' + (i + 1) + '  /  ' + info.region
  el('title').innerHTML = info.name.split(' ').join('<br>')
  el('details').innerHTML =
    (info.length / 1000).toFixed(2) +
    ' km <i></i> ' +
    info.surface +
    ' <i></i> ' +
    course.turns.length +
    ' turns'
  el('cards').innerHTML = stages
    .map(
      (s, k) =>
        '<button class="map ' +
        (k === i ? 'active' : '') +
        '" id="map' +
        k +
        '" style="--img:url(/assets/map' +
        k +
        '.webp)"><span>0' +
        (k + 1) +
        '</span><b>' +
        s.name +
        '</b></button>',
    )
    .join('')
  stages.forEach((_, k) =>
    bind('map' + k, () => {
      if (k !== setup.stage) {
        setup.stage = k
        stage()
      }
    }),
  )
  for (const n of ['day', 'night']) {
    el(n).classList.toggle('active', setup.night === (n === 'night'))
    bind(n, () => {
      if (setup.night !== (n === 'night')) {
        setup.night = n === 'night'
        stage()
      }
    })
  }
  el('best').textContent = 'Gold target   /   ' + clock(info.targets[0])
}
function garage() {
  if (!shop) view.rotation = 1.42 - view.elapsed * 0.09
  shop = true
  panel(
    '<small>Service park   /   R4 EVO</small><h2>Garage</h2>' +
      row('Driver name', '<input id="name" maxlength="16">') +
      row('Race number', '<input type="number" min="1" max="99" id="num" value="' + profile.no + '">') +
      '<h3>Livery</h3><div id="swatches">' +
      paints
        .map(
          (p, i) =>
            '<button aria-label="Paint ' +
            (i + 1) +
            '" id="paint' +
            i +
            '" class="' +
            (profile.paint === i ? 'picked' : '') +
            '" style="background:' +
            'linear-gradient(117deg, ' +
            p +
            ' 47%, ' +
            trims[i][0] +
            ' 47% 62%, ' +
            trims[i][1] +
            ' 62% 69%, ' +
            p +
            ' 69%)' +
            '"></button>',
        )
        .join('') +
      '</div><small>Drag outside the panel to rotate</small>' +
      actions(btn('back', 'Done', true)),
  )
  ;(el('name') as HTMLInputElement).value = profile.name
  const change = () => {
    profile.name =
      value('name')
        .replace(/[^\p{L}\p{N} ._-]/gu, '')
        .trim()
        .slice(0, 16) || 'Driver'
    profile.no = clamp(Math.floor(+value('num')), 1, 99)
    save()
    view.setCar(profile)
  }
  paints.forEach((_, i) =>
    bind('paint' + i, () => {
      profile.paint = i
      change()
      garage()
    }),
  )
  bind('back', () => {
    change()
    close()
  })
}
bind('garage', garage)
el('overlay').addEventListener('pointerdown', (e) => {
  if (shop && e.target === el('overlay')) {
    view.drag = true
    view.rotation += view.elapsed * 0.09
    el('overlay').setPointerCapture(e.pointerId)
  }
})
el('overlay').addEventListener('pointermove', (e) => {
  if (view.drag) view.rotation -= e.movementX * 0.012
})
el('overlay').addEventListener('lostpointercapture', () => {
  if (view.drag) {
    view.drag = false
    view.rotation -= view.elapsed * 0.09
  }
})
let last = 0
function loop(t: number) {
  // A transient error in a single frame must not end the race loop.
  requestAnimationFrame(loop)
  const delta = Math.min(0.1, (t - last) / 1000)
  last = t
  view.adapt(delta, config.adaptive && !menu && room?.phase === 'active')
  if (menu) view.draw(initial(), delta, true, setup.night, shop)
  else run(delta, t)
}
async function start() {
  await view.init()
  stage()
  requestAnimationFrame(loop)
  hide('loading')
}
import { ghostAt, record, sample, type RecordRun } from './ghost'
import { Motor } from './sound'
let motor: Motor | undefined
let best: RecordRun | undefined,
  replay: number[][] = []
let ws: WebSocket | undefined,
  room: Room | undefined,
  myID = '',
  roomCode = '',
  sync = 0
let authority: State | undefined
let displayed: State | undefined
let previousTick: State | undefined
let pendingAck: number | undefined
const rivals = new Map<string, Driver>()
let seq = 0,
  lastSent = 0,
  pendingShift = 0,
  ghostTime = 0,
  noticeUntil = 0,
  hit = 0,
  gate = 0,
  waiting = false
let history: { seq: number; u: Input }[] = []
const network = new Map<string, State>(),
  remote = new Map<string, State>(),
  headlights = new Map<string, boolean>(),
  feed = new SpectatorFeed()
let lastSnapshot = 0,
  retryStarted = 0,
  viewerRetries = 0,
  spectatorAudio = true
let followID = '',
  ridingID = '',
  passenger = true
const control = new Controls(keys, act, () => {
  save()
  settings()
})
function audio() {
  try {
    motor ??= new Motor()
    void motor.ctx.resume()
  } catch {
    toast('Audio unavailable')
  }
}
function settings() {
  const toggles = {
    adaptive: 'Adaptive resolution in multiplayer',
    voice: 'Co-driver calls',
    ambience: 'Ambient sounds',
    soundTracing: 'Sound tracing',
    automatic: 'Automatic gearbox',
    vibration: 'Controller vibration',
    ghost: 'Personal ghost',
  }
  const toggle = (k: keyof typeof toggles) =>
    row(toggles[k], '<input id="' + k + '" type="checkbox" ' + (config[k] ? 'checked' : '') + '>')
  const levels = ['volume', 'engineVolume', 'ambientVolume', 'dead'] as const
  const slider = (k: (typeof levels)[number], name: string, min = 0, max = 1) =>
    row(
      name,
      '<span class="slider"><input type="range" min="' +
        min +
        '" max="' +
        max +
        '" step=".01" id="' +
        k +
        '" value="' +
        config[k] +
        '"><output>' +
        Math.round(100 * config[k]) +
        '%</output></span>',
    )
  panel(
    '<small>Stage 12</small><h2>Settings</h2>' +
      row('Graphics', select('quality', ['Performance', 'Balanced', 'Ultra'], config.quality)) +
      toggle('adaptive') +
      '<h3>Audio</h3>' +
      slider('volume', 'Master volume') +
      slider('engineVolume', 'Engine volume') +
      toggle('ambience') +
      slider('ambientVolume', 'Ambient volume') +
      toggle('soundTracing') +
      toggle('voice') +
      '<h3>Driving</h3>' +
      slider('dead', 'Controller dead zone', 0.02, 0.38) +
      toggle('automatic') +
      toggle('vibration') +
      toggle('ghost') +
      '<h3>Controls</h3><small>WASD or arrow keys &nbsp; / &nbsp; Controller</small>' +
      Object.keys(keys)
        .map((k, i) =>
          row(
            k + ' · ' + ['RT', 'LT', 'LS', 'LS', 'A', 'RB', 'LB', 'Y', 'X', 'D-pad ↑'][i],
            '<button class="key" id="bind' + i + '">' + keys[k].replace(/^Key/, '') + '</button>',
          ),
        )
        .join('') +
      '<p>Hold brake at a stop for reverse. Press throttle to return to first. Esc opens the driving menu.</p>' +
      actions(btn('resetKeys', 'Reset keys') + btn('done', 'Done', true)),
  )
  Object.keys(keys).forEach((k, i) =>
    bind('bind' + i, () => {
      control.capturing = k
      el('bind' + i).textContent = 'Press a key'
    }),
  )
  el('quality').onchange = () => {
    config.quality = Number(value('quality'))
    view.setQuality(config.quality)
    save()
    if (
      config.quality === 2 &&
      navigator.gpu &&
      !(view.renderer instanceof WebGPURenderer) &&
      !new URLSearchParams(location.search).has('webgl')
    )
      toast('Ultra enabled. Reopen the game for WebGPU bloom.')
  }
  const ambientLevel = el('ambientVolume') as HTMLInputElement
  ambientLevel.disabled = !config.ambience
  for (const k of levels)
    el(k).oninput = () => {
      config[k] = Number(value(k))
      el(k).nextElementSibling!.textContent = Math.round(config[k] * 100) + '%'
      save()
    }
  for (const k of Object.keys(toggles) as (keyof typeof toggles)[])
    el(k).onchange = () => {
      config[k] = (el(k) as HTMLInputElement).checked
      if (k === 'ambience') ambientLevel.disabled = !config.ambience
      save()
    }
  bind('resetKeys', () => {
    control.capturing = ''
    control.reset()
    Object.assign(keys, defaultBindings)
    save()
    settings()
  })
  bind('done', () => {
    control.capturing = ''
    if (menu) close()
    else pausePanel()
  })
}
bind('settings', settings)
function displayBest() {
  const s = { ...setup }
  best = undefined
  void record(s)
    .then((r) => {
      if (s.stage !== setup.stage || s.night !== setup.night || fields.some((k) => setup[k] !== s[k]))
        return
      best = r
      if (best) el('best').textContent = 'Personal best  /  ' + clock(best.time)
    })
    .catch(() => toast('Records unavailable in this browser'))
}
function begin() {
  close()
  audio()
  menu = false
  finished = paused = waiting = false
  acc = 0
  hide('menu')
  hide('hud', false)
  el('count').textContent = ''
  sim?.free()
  rivals.clear()
  sim = new Sim(course, !!room && setup.mode === 'race', setup.collisions)
  const entry = room?.players.find((p) => p.id === myID)
  me =
    !room || entry
      ? sim.add(myID || 'local', entry && sim.race ? room!.players.indexOf(entry) : 0)
      : undefined
  if (!me) sim.world.step() // Initialize scenery for sound rays without adding a spectator vehicle.
  stamp = performance.now() + (room ? room.start - Date.now() - sync : 3000)
  passenger = true
  if (entry) {
    lights = setup.night || course.rain > 0.3
    view.setCar(entry.profile)
  }
  view.clearOthers()
  view.free = true
  for (const car of view.trails) car.visible = false
  for (const p of room?.players ?? [])
    if (p.id !== myID) {
      const c = view.opponent(p.id, p.profile, !sim.contact)
      c.root.visible = false
      if (me && sim.contact) rivals.set(p.id, sim.add(p.id, room!.players.indexOf(p)))
    }
  resetRun()
}
function resetRun() {
  acc = buffered = 0
  previousTick = displayed = undefined
  pendingAck = undefined
  seq = lastSent = 0
  history = []
  network.clear()
  remote.clear()
  headlights.clear()
  feed.clear()
  lastSnapshot = performance.now()
  viewerRetries = 0
  spectatorAudio = true
  ridingID = ''
  hide('ride')
  el('proximity').className = ''
  replay = []
  ghostTime = 0
  noticeUntil = 0
  hit = gate = pendingShift = 0
  authority = undefined
  motor?.quiet()
  control.reset()
  finished = waiting = false
  view.free = true
  view.impacts.clear()
  for (const car of [...view.dust, ...view.debris]) car.visible = false
  el('notice').textContent = ''
  el('count').textContent = ''
}
function returnHome() {
  const old = ws
  ws = undefined
  room = undefined
  myID = followID = ridingID = ''
  sync = 0
  old?.close()
  view.clearOthers()
  motor?.quiet()
  sim?.free()
  sim = undefined
  rivals.clear()
  me = undefined
  close()
  menu = true
  paused = false
  finished = false
  setup.mode = 'time'
  control.reset()
  hide('menu', false)
  hide('hud')
  stage()
}
function act(s: string) {
  if (s === 'Pause' && menu) {
    if (!el('overlay').hidden) {
      if (ws) returnHome()
      else close()
    }
    return
  }
  if (menu || !sim || room?.phase === 'results') return
  if (s === 'Blur' && room) return
  if ((s === 'Pause' || s === 'Blur') && (!finished || watching())) {
    if (!el('overlay').hidden && s === 'Pause') {
      resume()
      return
    }
    if (!paused) pausePanel()
    return
  }
  if (paused || !el('overlay').hidden) return
  if (s === 'Camera' && cameraLock() !== 'free') {
    toast('Camera locked by host · ' + cameraLock())
    return
  }
  if (watching()) {
    if (s === 'Camera') {
      passenger = !passenger
      view.free = true
    }
    if (s === 'Left' || s === 'Right') cycleDriver(s === 'Left' ? -1 : 1)
    return
  }
  if (!me) return
  if (s === 'Camera') {
    view.first = !view.first
    view.free = true
  }
  if (s === 'Headlights') lights = !lights
  if (s === 'Recover') {
    if (room && setup.mode === 'time') retry()
    else if (!room) begin()
    else if (!finished && me.v.immune <= 0) {
      history = []
      send({ type: 'recover' })
    }
  }
}
let pauseStart = 0
function pausePanel() {
  if (!paused) pauseStart = performance.now()
  paused = true
  motor?.quiet()
  control.reset()
  panel(
    '<small>' +
      stages[setup.stage].name +
      '</small><h2>' +
      (watching() ? 'Co-driver' : room ? 'Race live' : 'Paused') +
      '</h2>' +
      (watching()
        ? '<p>Use ← / → or the D-pad to switch drivers.' +
          (cameraLock() === 'free'
            ? ' Press ' + keys.Camera.replace(/^Key/, '') + ' or Y to change camera.'
            : '') +
          '</p>'
        : room
          ? '<p>The clock keeps running while you are in this menu.</p>'
          : '') +
      (cameraLock() !== 'free' ? '<p>Camera locked to ' + cameraLock() + ' by host.</p>' : '') +
      actions(btn('resume', 'Resume', true), btn('tune', 'Settings')) +
      actions(
        btn('quit', 'Leave'),
        ...(isViewer() ? [btn('reconnect', 'Reconnect feed')] : []),
        ...(!room || (me && setup.mode === 'time') ? [btn('restart', 'Restart')] : []),
      ),
  )
  bind('resume', resume)
  bind('quit', returnHome)
  bind('tune', settings)
  if (el('reconnect'))
    bind('reconnect', () => {
      resume()
      viewerRetries = 0
      reconnectViewer()
    })
  if (el('restart')) bind('restart', () => (room ? retry() : begin()))
}
function resume() {
  if (!room && stamp > pauseStart) stamp += performance.now() - pauseStart
  paused = false
  close()
  control.reset()
}
function retry() {
  if (waiting) return
  motor?.quiet()
  send({ type: 'retry' })
  waiting = true
  paused = false
  close()
}
function send(packet: unknown) {
  if (ws?.readyState === 1) ws.send(JSON.stringify(packet))
}
function online(code = '', observer = false) {
  panel(
    '<small>Private rooms · Up to ' +
      maxDrivers +
      ' drivers</small><h2>Multiplayer</h2>' +
      row('Driver', '<input id="driver" maxlength="16">') +
      actions(btn('create', 'Create room', true)) +
      '<h3>Join friends</h3>' +
      row('Room code', '<input id="joinCode" maxlength="6" placeholder="6 characters">') +
      row('Join as', select('joinSeat', ['Driver', 'Co-driver · Spectate'], Number(observer))) +
      '<p>Co-drivers can join a stage in progress.</p>' +
      actions(btn('cancel', 'Back'), btn('join', 'Join room', true)),
  )
  ;(el('driver') as HTMLInputElement).value = profile.name
  ;(el('joinCode') as HTMLInputElement).value = code
  bind('cancel', close)
  bind('create', () => connect(true))
  bind('join', () => connect(false))
  el('joinCode').onkeydown = (e) => {
    if (e.key === 'Enter') connect(false)
  }
}
bind('friends', () => online())
bind('solo', close)
function connect(create: boolean) {
  const root =
    import.meta.env.VITE_ROOMS_URL ||
    (location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? 'ws://localhost:8787' : '')
  if (!root) {
    toast('Set VITE_ROOMS_URL on Vercel to enable private rooms.')
    return
  }
  roomCode = create
    ? Array.from(
        crypto.getRandomValues(new Uint8Array(6)),
        (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32],
      ).join('')
    : value('joinCode').trim().toUpperCase()
  if (!/^[A-Z0-9]{6}$/.test(roomCode)) {
    toast('Enter a six-character room code')
    return
  }
  profile.name =
    value('driver')
      .replace(/[^\p{L}\p{N} ._-]/gu, '')
      .trim()
      .slice(0, 16) || 'Driver'
  save()
  const query = new URLSearchParams({
    physics: roomVersion,
    name: profile.name,
    no: String(profile.no),
    paint: String(profile.paint),
    stage: String(setup.stage),
    rain: String(setup.rain ?? 0),
    grip: String(setup.grip ?? 100),
    damage: String(setup.damage ?? 100),
    night: setup.night ? '1' : '0',
    mode: 'race',
  })
  hide('toast')
  if (create) query.set('new', '1')
  else if (+value('joinSeat')) query.set('watch', '1')
  audio()
  const endpoint = root.replace(/^http/, 'ws').replace(/\/$/, '') + '/room/' + roomCode
  if (!URL.canParse(endpoint)) {
    toast('Invalid room server URL')
    return
  }
  openRoom(new URL(endpoint + '?' + query))
}

// Only rejoin an existing spectator seat. A driver must never get a second
// car, lose control of their first car or re-enter a race after finishing.
function isViewer() {
  return !me && !menu && (room?.phase === 'active' || room?.phase === 'countdown')
}
function reconnectViewer() {
  if (!ws || !isViewer()) return
  if (viewerRetries >= 2) {
    const code = roomCode
    returnHome()
    online(code, true)
    toast('Live feed unavailable. Join again to retry.')
    return
  }
  const previous = ws
  const url = new URL(previous.url)
  url.searchParams.delete('new')
  url.searchParams.set('watch', '1')
  ws = undefined
  previous.close()
  viewerRetries++
  retryStarted = lastSnapshot = performance.now()
  feed.clear()
  view.free = true
  toast('Reconnecting co-driver…')
  openRoom(url, true)
}
function openRoom(url: URL, reconnecting = false) {
  const query = url.searchParams
  const create = query.has('new')
  let socket: WebSocket
  try {
    socket = new WebSocket(url)
  } catch {
    toast('Invalid room server URL')
    return
  }
  ws = socket
  if (!reconnecting) {
    panel('<small>Connecting</small><h2>' + roomCode + '</h2>' + actions(btn('cancel', 'Cancel')))
    bind('cancel', returnHome)
  }
  let fail = 'Connection lost. Check the room server and rejoin.'
  let offerWatch = false,
    rejected = false,
    feedStarted = false
  const ping = () => send({ type: 'ping', client: Date.now() })
  const timer = setInterval(() => {
    if (socket === ws) ping()
  }, 5000)
  const timeout = setTimeout(() => {
    if (socket === ws && (!room || reconnecting)) {
      returnHome()
      toast('Room server did not respond. Please try again.')
    }
  }, 12000)
  socket.onopen = ping
  socket.onclose = () => {
    clearTimeout(timeout)
    clearInterval(timer)
    if (ws === socket) {
      if (!rejected && isViewer()) return reconnectViewer()
      if (!room && !create) {
        ws = undefined
        myID = ''
        online(roomCode, offerWatch || query.has('watch'))
      } else returnHome()
      toast(fail)
    }
  }
  socket.onmessage = (e) => {
    if (ws !== socket || rejected) return
    const m = JSON.parse(e.data)
    if (m.type === 'error') {
      rejected = true
      fail = m.reason
      offerWatch = m.offerWatch === true
    }
    if (m.type === 'notice') toast(m.text)
    if (m.type === 'welcome') {
      clearTimeout(timeout)
      if (m.physics !== roomVersion) {
        rejected = true
        fail = 'Room server needs the matching physics update. Solo play is available.'
        socket.close()
        return
      }
      myID = m.id
    }
    if (m.type === 'pong') sync = m.now - (m.client + Date.now()) * 0.5
    if (m.type === 'room') {
      if (!room) sync = m.now - Date.now()
      if (room?.phase !== 'active' && m.room.phase === 'active') lastSnapshot = performance.now()
      room = m.room as Room
      const change =
        setup.stage !== room.setup.stage ||
        setup.night !== room.setup.night ||
        fields.some((k) => setup[k] !== room!.setup[k])
      setup = { ...room.setup }
      if (change) stage()
      if (room.phase === 'lobby') lobby()
      if ((room.phase === 'countdown' || room.phase === 'active') && menu) begin()
      if (room.phase === 'results') results()
    }
    if (m.type === 'reset' && sim && me) {
      const old = seq
      resetRun()
      seq = old
      sim.place(me)
      close()
    }
    if (m.type === 'frame' && sim) {
      lastSnapshot = performance.now()
      if (viewerRetries && lastSnapshot - retryStarted > 8000) viewerRetries = 0
      if (reconnecting && !feedStarted) {
        view.free = true
        feedStarted = true
        hide('toast')
      }
      const present = new Set<string>()
      for (const [id, ack, packed, lamps] of m.cars) {
        const v = unpack(packed)
        present.add(id)
        network.set(id, v)
        headlights.set(id, lamps ?? setup.night)
        if (id === myID) {
          authority = v
          pendingAck = ack
        }
      }
      for (const id of network.keys()) {
        if (present.has(id)) continue
        const d = rivals.get(id)
        if (d) {
          d.body.setEnabled(false)
          sim.drivers.delete(id)
          rivals.delete(id)
        }
        remote.delete(id)
        network.delete(id)
        headlights.delete(id)
        const car = view.others.get(id)
        if (car) car.root.visible = false
      }
      if (!me || finished || authority?.status === 'finished') feed.push(m.now, network, lastSnapshot)
    }
  }
}

// Consume only the newest snapshot per animation frame. The room is still
// authoritative for the entire grid, including every collision and split.
function reconcile() {
  if (pendingAck === undefined || !me || !sim || !authority) return
  const accepted = pendingAck
  pendingAck = undefined
  sim.restore(me, authority)
  for (const [id, driver] of rivals) {
    const v = network.get(id)
    if (!v) continue
    // Even a head-on closing speed of 130 m/s covers just 26 m in the
    // 12-tick prediction window. Hysteresis prevents churning bodies.
    const active = sim.drivers.has(id)
    if (Math.hypot(v.x - authority.x, v.z - authority.z) > (active ? 38 : 32)) {
      if (active) {
        driver.body.setEnabled(false)
        sim.drivers.delete(id)
      }
      continue
    }
    if (!active) sim.drivers.set(id, driver)
    sim.restore(driver, v)
  }
  history = history.filter((k) => k.seq > accepted)
  if (finished || authority.status !== 'running') return
  for (const item of history.slice(-12)) {
    me.input = { ...item.u }
    sim.tick()
  }
}
function lobby() {
  const r = room!,
    host = r.host === myID
  const observer = r.spectators.some((p) => p.id === myID)
  const canStart = r.players.length > 0 && r.players.length + r.spectators.length >= 2
  const ghostMode = setup.mode === 'time'
  const contact = !ghostMode && setup.collisions !== false
  const roster = (list: Member[], driving: boolean) =>
    list
      .map((p) =>
        row(
          (driving ? '#' + p.profile.no + '  ' : '') + p.profile.name,
          '<small>' +
            [p.id === myID ? 'You' : '', p.id === r.host ? 'Host' : ''].filter(Boolean).join(' · ') +
            '</small>',
        ),
      )
      .join('')
  if (!menu) {
    motor?.quiet()
    view.clearOthers()
    sim?.free()
    sim = undefined
    rivals.clear()
    me = undefined
    menu = true
    view.setCar(profile)
    hide('hud')
    hide('menu', false)
  }
  panel(
    '<div class="roomTop"><div><small>Private room &nbsp; / &nbsp; ' +
      r.players.length +
      ' / ' +
      maxDrivers +
      ' drivers · ' +
      r.spectators.length +
      ' / ' +
      maxSpectators +
      ' co-drivers</small><h2>' +
      roomCode +
      '</h2></div>' +
      '<div class="invites">' +
      btn('copy', 'Driver link') +
      btn('copyRide', 'Co-driver link') +
      '</div>' +
      '</div><div class="lobby"><div>' +
      row('Mode', select('mode', ['Live race', 'Time attack'], Number(setup.mode === 'time'))) +
      row(
        'Stage',
        select(
          'course',
          stages.map((s) => s.name),
          setup.stage,
        ),
      ) +
      row('Lighting', select('light', ['Day', 'Night'], Number(setup.night))) +
      row(
        'Camera lock',
        select(
          'cameraLock',
          ['Free choice', 'Cockpit only', 'Chase only'],
          cameras.indexOf(setup.camera ?? 'free'),
        ),
      ) +
      weatherControls() +
      row(
        'Player collisions',
        '<span class="contact"><span>' +
          (ghostMode ? 'Ghosts' : contact ? 'On' : 'Off') +
          '</span><input type="checkbox" role="switch" id="collisions" aria-label="Player collisions" ' +
          (contact ? 'checked' : '') +
          '></span>',
      ) +
      '</div><section>' +
      row('Your seat', select('seat', ['Driver', 'Co-driver'], +observer)) +
      (observer && r.players.length
        ? row(
            'Ride with',
            select(
              'rideWith',
              r.players.map((p) => '#' + p.profile.no + '  ' + p.profile.name),
              Math.max(
                0,
                r.players.findIndex((p) => p.id === followID),
              ),
            ),
          )
        : '') +
      '<div class="drivers"><h3>Drivers</h3>' +
      (roster(r.players, true) || '<small>Waiting for a driver</small>') +
      (r.spectators.length ? '<h3>Co-drivers</h3>' + roster(r.spectators, false) : '') +
      '</div></section></div>' +
      actions(
        btn('exit', 'Leave'),
        ...(host
          ? [
              btn(
                'startRoom',
                canStart
                  ? ghostMode
                    ? 'Start session'
                    : 'Start race'
                  : r.players.length
                    ? 'Waiting for friends'
                    : 'Waiting for driver',
                true,
              ),
            ]
          : []),
      ),
  )
  hookRanges()
  el('seat').onchange = () => send({ type: 'seat', watch: !!+value('seat') })
  if (el('rideWith')) {
    const choose = () => {
      followID = r.players[+value('rideWith')].id
    }
    el('rideWith').onchange = choose
    choose()
  }
  for (const id of ['mode', 'course', 'light', 'cameraLock', 'collisions', ...fields]) {
    const o = el(id) as HTMLInputElement | HTMLSelectElement
    o.disabled = !host || (id === 'collisions' && ghostMode)
    o.onchange = () =>
      send({
        type: 'config',
        setup: {
          ...readConditions(),
          stage: +value('course'),
          night: !!+value('light'),
          mode: +value('mode') ? 'time' : 'race',
          camera: cameras[+value('cameraLock')],
          collisions: ghostMode
            ? setup.collisions !== false
            : (el('collisions') as HTMLInputElement).checked,
        },
      })
  }
  bind('exit', returnHome)
  const invite = async (watch: boolean) => {
    const link = new URL(location.href)
    link.searchParams.set('room', roomCode)
    link.searchParams.delete('watch')
    link.searchParams.delete('follow')
    if (watch) {
      link.searchParams.set('watch', '1')
      link.searchParams.set('follow', observer ? followID : myID)
    }
    try {
      await navigator.clipboard.writeText(link.href)
      toast(watch ? 'Co-driver link copied' : 'Driver link copied')
    } catch {
      toast('Room code   ' + roomCode)
    }
  }
  bind('copy', () => void invite(false))
  bind('copyRide', () => void invite(true))
  if (host) {
    ;(el('startRoom') as HTMLButtonElement).disabled = !canStart
    bind('startRoom', () => send({ type: 'start' }))
  }
}
function leaderboard() {
  return [...room!.players].sort((a, b) => {
    const first = network.get(a.id),
      second = network.get(b.id)
    const result = (a.best ?? Infinity) - (b.best ?? Infinity)
    if (result) return result
    if (setup.mode === 'race' && first?.status !== second?.status)
      return Number(first?.status === 'dnf') - Number(second?.status === 'dnf')
    return (second?.s ?? 0) - (first?.s ?? 0)
  })
}
function results() {
  hide('ride')
  const r = room!,
    host = r.host === myID
  motor?.quiet()
  finished = true
  panel(
    '<small>' +
      stages[setup.stage].name +
      '  /  ' +
      (setup.night ? 'Night' : 'Day') +
      '</small><h2>Standings</h2>' +
      leaderboard()
        .map((p, i) =>
          row(
            i + 1 + '. ' + p.profile.name + (p.id === myID ? ' · You' : ''),
            p.best === null ? 'DNF' : clock(p.best),
          ),
        )
        .join('') +
      actions(btn('leave', 'Leave'), ...(host ? [btn('again', 'Rematch lobby', true)] : [])) +
      (host ? '' : '<p>Waiting for the host to return to the lobby.</p>'),
  )
  bind('leave', returnHome)
  if (host) bind('again', () => send({ type: 'return' }))
}
let spectateAfter = 0
function complete(v: State) {
  finished = true
  motor?.quiet()
  control.reset()
  const valid = v.status === 'finished',
    info = stages[setup.stage],
    time = v.time + v.penalty
  const pb = valid && time < (best?.time ?? Infinity)
  if (pb && setup.mode === 'time') {
    const run = { time, frames: replay.slice() }
    best = run
    void record({ ...setup }, run).catch(() => toast('Could not save this replay.'))
  }
  if (room && setup.mode === 'race') {
    spectateAfter = performance.now() + 650
    close()
    paused = false
    return
  }
  const medal = ['Gold', 'Silver', 'Bronze'][info.targets.findIndex((n) => time <= n)]
  panel(
    '<small>' +
      info.name +
      ' · ' +
      (setup.night ? 'Night' : 'Day') +
      '</small><h2>' +
      (valid ? clock(time) : 'Time up') +
      '</h2>' +
      (valid
        ? '<p>' + (medal ? medal + ' medal' : 'Stage complete') + (pb ? ' · Personal best' : '') + '</p>'
        : '<p>The session ended before the finish.</p>') +
      ['Gold', 'Silver', 'Bronze'].map((s, i) => row(s, clock(info.targets[i]))).join('') +
      actions(btn('exit', 'Leave'), btn('retry', room ? 'Retry' : 'Run again', true)),
  )
  bind('exit', returnHome)
  bind('retry', () => (room ? retry() : begin()))
}
import { hud } from './hud'
bind('play', begin)
function askMotor() {
  if (menu) audio()
}
el('play').addEventListener('pointerdown', askMotor)
function inform(text: string, t: number, duration: number) {
  el('notice').textContent = text
  noticeUntil = t + duration
}
function standings(focusID: string) {
  let details = ''
  if (room) {
    const board = leaderboard()
    const position = board.findIndex((p) => p.id === focusID) + 1
    details =
      (setup.mode === 'race'
        ? 'P' + position + ' / ' + board.length
        : 'Session &nbsp; ' + clock(Math.max(0, (room.deadline - Date.now() - sync) / 1000), false)) +
      '<br>'
    details += board
      .slice(0, 4)
      .map(
        (p, i) =>
          (p.id === focusID ? '<span>' : '') +
          (i + 1) +
          '  ' +
          p.profile.name +
          ' &nbsp; ' +
          (p.best !== null ? clock(p.best) : network.get(p.id)?.status === 'dnf' ? 'DNF' : '') +
          (p.id === focusID ? '</span>' : ''),
      )
      .join('<br>')
  } else if (best) details = 'PB &nbsp; ' + clock(best.time)
  return details
}
function cameraLock() {
  return room?.setup.camera ?? 'free'
}
function perspective(observer: boolean) {
  const camera = cameraLock()
  const first = camera === 'free' ? (observer ? passenger : view.first) : camera === 'cockpit'
  return { first, passenger: observer && first, locked: camera !== 'free' }
}
function watching() {
  return !!room && !menu && room.phase !== 'results' && (!me || (finished && setup.mode === 'race'))
}
function choices() {
  return room!.players.filter((p) => {
    const car = network.get(p.id)
    return p.id !== myID && car && (setup.mode === 'time' || car.status === 'running')
  })
}
function cycleDriver(change: number) {
  const players = choices()
  if (players.length < 2) return
  const index = players.findIndex((p) => p.id === followID)
  followID = players[(index + change + players.length) % players.length].id
}
bind('prevDriver', () => act('Left'))
bind('nextDriver', () => act('Right'))
bind('rideCamera', () => act('Camera'))

// The driver sees the same local prediction used for contact. Passengers
// instead see the complete grid on a single buffered timeline.
function showRemote(delta: number, focusID: string, focus: State) {
  const mirror = perspective(focusID !== myID).first
  const sin = Math.sin(focus.a),
    cos = Math.cos(focus.a)
  for (const [id, c] of view.others) {
    if (id === 'pb') continue
    const v = remote.get(id)
    if (!v || id === focusID || !network.has(id) || v.status !== 'running') {
      c.root.visible = false
      continue
    }
    const dx = v.x - focus.x,
      dz = v.z - focus.z
    const distance = Math.hypot(dx, dz)
    // Keep the cockpit mirror, crash camera and nearby cast shadows intact.
    const inView = distance < 380 && (mirror || focus.respawnTicks || dx * sin - dz * cos > -18)
    const solid = sim!.contact && !v.respawnTicks && v.immune <= 0 && focus.immune <= 0
    c.root.visible = !!inView && (solid || distance > (sim!.contact ? 4.6 : 2.6))
    if (c.root.visible) {
      c.update(v, delta, false, headlights.get(id) ?? setup.night)
      if (sim!.contact && distance < 55) view.impacts.emit(c, v, delta)
    }
  }
}
function stepRemote(delta: number, focus: State) {
  // Non-contact and distant cars only have server samples. Advance those
  // by the same amount as the driver's prediction, even during a pass.
  const lead = authority ? clamp(focus.time - authority.time, 0, 0.2) : 0
  for (const [id, v] of network) {
    if (id === myID) continue
    const predicted = sim?.drivers.get(id)?.v
    const pose = renderPose(course, remote.get(id), predicted ?? v, delta, predicted ? acc : lead)
    remote.set(id, pose)
  }
  showRemote(delta, myID, focus)
}
function spectate(delta: number, t: number) {
  if (!paused) control.read(config.dead, config.automatic, delta)
  if (!room || !sim) return
  // The room deliberately sends just one snapshot during countdown.
  // A socket can remain OPEN even if the next updates never arrive.
  const stalled = isViewer() && t - Math.max(lastSnapshot, stamp) > 2200
  if (stalled && !document.hidden && ws?.readyState === WebSocket.OPEN) {
    reconnectViewer()
    return
  }
  const candidates = choices()
  const driver = candidates.find((p) => p.id === followID) ?? candidates[0]
  if (!driver) {
    motor?.quiet()
    el('notice').textContent = 'Waiting for live driver data…'
    return
  }
  feed.read(t, remote)
  followID = driver.id
  const v = remote.get(driver.id) ?? network.get(driver.id)!
  if (ridingID !== driver.id) {
    motor?.quiet()
    view.setCar(driver.profile)
    view.free = true
    for (const o of [...view.dust, ...view.debris, ...view.trails]) o.visible = false
    ridingID = driver.id
    el('rideName').textContent = '#' + driver.profile.no + ' · ' + driver.profile.name
    hide('ride', false)
    el('proximity').className = ''
  }
  const camera = perspective(true)
  const seat = camera.first ? 'Passenger' : 'Chase'
  const caption = 'Co-driver  /  ' + seat
  if (el('rideSeat').textContent !== caption) el('rideSeat').textContent = caption
  const toggle = el('rideCamera') as HTMLButtonElement
  toggle.disabled = camera.locked
  const toggleLabel = camera.locked
    ? 'Locked'
    : keys.Camera.replace(/^Key/, '') + '  /  ' + (camera.first ? 'Chase' : 'Passenger')
  if (toggle.textContent !== toggleLabel) toggle.textContent = toggleLabel
  for (const id of ['prevDriver', 'nextDriver'])
    (el(id) as HTMLButtonElement).disabled = candidates.length < 2
  showRemote(delta, driver.id, v)
  const elapsed = (t - stamp) / 1000
  el('count').textContent = elapsed < 0 ? String(Math.ceil(-elapsed)) : elapsed < 0.7 ? 'GO' : ''
  el('notice').textContent =
    v.status === 'finished'
      ? 'Finished · Waiting for retry'
      : v.respawnTicks
        ? 'Critical damage · Returning in ' + Math.ceil(v.respawnTicks * dt) + 's'
        : v.offTicks
          ? 'Off course · Recovery in ' + Math.ceil((rejoinTicks - v.offTicks) * dt) + 's'
          : ''
  const next = hud(v, course, standings(driver.id), sim.contact)
  view.draw(v, delta, false, headlights.get(driver.id) ?? setup.night, false, camera, sim)
  if (!paused && spectatorAudio) {
    try {
      if (v.status === 'running') {
        if (room.phase === 'active' && config.voice && next && !v.respawnTicks)
          motor?.say(next, config.volume)
        motor?.update(v, sim, config, camera.first, remote, view.scenery, driver.id)
      } else motor?.quiet()
    } catch (error) {
      spectatorAudio = false
      motor?.quiet()
      console.warn('Co-driver audio unavailable', error)
    }
  }
}
let buffered = 0
function run(delta: number, t: number) {
  if (!sim || room?.phase === 'results') return
  if (watching() && (!me || t >= spectateAfter)) return spectate(delta, t)
  if (!me) return
  if (room) reconcile()
  const elapsed = (t - stamp) / 1000
  const active = room ? room.phase === 'active' : elapsed >= 0
  if (paused && !room) return
  const u = paused || finished ? idle() : control.read(config.dead, config.automatic, delta)
  if (!me || !sim || menu) return
  if (!finished && active && !paused && !waiting) {
    pendingShift = u.shift || pendingShift
    buffered = u.shift || buffered
    if (room && t - lastSent >= 49) {
      send({ type: 'input', ...u, lights, shift: pendingShift, seq: ++seq })
      pendingShift = 0
      lastSent = t
    }
    acc += delta
    while (acc >= dt) {
      const input = { ...u, shift: buffered }
      buffered = 0
      if (room) history.push({ seq: seq + (t > lastSent ? 1 : 0), u: { ...input } })
      if (history.length > 24) history.shift()
      me.input = input
      if (!room && acc < 2 * dt)
        previousTick = {
          ...me.v,
          wheels: [...me.v.wheels],
          omega: [...me.v.omega],
          load: [...me.v.load],
        }
      sim.tick()
      acc -= dt
      if (!room && me.v.status !== 'running') break
    }
  }
  const own = authority ?? me.v
  if (!finished && own.status !== 'running') complete(own)
  let v = me.v
  if (room) {
    displayed =
      active && !finished && !paused && !waiting
        ? renderPose(course, displayed, v, delta, acc)
        : undefined
    v = displayed ?? v
  } else if (
    previousTick &&
    !finished &&
    !v.respawnTicks &&
    !previousTick.respawnTicks &&
    v.penalty === previousTick.penalty &&
    v.hit <= previousTick.hit
  ) {
    v = interpolatePose(previousTick, v, acc / dt)
  }
  if (room) stepRemote(delta, v)
  const proximity = el('proximity')
  if (sim.contact && !finished && v.immune <= 0 && !v.respawnTicks) {
    const closeCars = [...remote.values()].filter(
      (c) =>
        c.status === 'running' &&
        !c.respawnTicks &&
        c.immune <= 0 &&
        Math.abs(c.s - v.s) < 4.1 &&
        Math.abs(c.side - v.side) < 3.85,
    )
    proximity.classList.toggle(
      'left',
      closeCars.some((c) => c.side < v.side - 0.65),
    )
    proximity.classList.toggle(
      'right',
      closeCars.some((c) => c.side > v.side + 0.65),
    )
  } else proximity.className = ''
  const progress = own.time
  if (!finished && setup.mode === 'time' && progress > ghostTime) {
    replay.push(sample(own))
    ghostTime = progress + 0.049
  }
  if (config.ghost && best && setup.mode === 'time' && !finished) {
    const g = ghostAt(best, progress)
    const c = view.others.get('pb') ?? view.opponent('pb', { ...profile, paint: 1 }, true)
    c.root.visible = !!g && Math.abs(g.s - v.s) > 0.85
    if (g && c.root.visible) c.update(g, delta)
  } else if (view.others.has('pb')) view.others.get('pb')!.root.visible = false
  const next = hud(v, course, standings(myID), sim.contact)
  const camera = perspective(false)
  if (!finished && !paused && !waiting) {
    if (active && config.voice && next && !v.respawnTicks) motor?.say(next, config.volume)
    if (config.vibration && v.hit > hit) control.rumble()
    hit = v.hit
    motor?.update(
      v,
      sim,
      config,
      camera.first,
      remote,
      view.scenery,
      undefined,
      active ? (v.gear < 0 ? u.brake : u.throttle) : 0,
    )
  }
  if (own.gate > gate) {
    gate = own.gate
    inform('Split ' + gate + '   /   ' + clock(own.time + own.penalty), t, 1650)
  }
  if (finished && room && setup.mode === 'race')
    inform(own.status === 'dnf' ? 'Retired' : 'Finished', t, 500)
  else if (elapsed < 0.7)
    inform(
      (config.automatic
        ? 'Auto'
        : 'Manual  ·  ' +
          keys['Shift up'].replace('Key', '') +
          ' ↑  ' +
          keys['Shift down'].replace('Key', '') +
          ' ↓') +
        '   /   ' +
        (camera.locked ? cameraLock() + ' locked' : keys.Camera.replace('Key', '') + ' Camera'),
      t,
      700,
    )
  else if (v.respawnTicks > 0)
    inform(
      'Critical damage  ·  ' +
        (v.gate ? 'Checkpoint ' + v.gate : 'Start') +
        ' in ' +
        Math.ceil(v.respawnTicks * dt) +
        's',
      t,
      100,
    )
  else if (v.offTicks > 0)
    inform(
      (v.s > course.gates[v.gate] + 2 ? 'Missed split' : 'Off course') +
        '  ·  Recovery in ' +
        Math.ceil((rejoinTicks - v.offTicks) * dt) +
        's',
      t,
      100,
    )
  else if (Math.cos(v.a - course.at(v.s).a) < -0.3 && v.speed > 2) inform('Wrong way', t, 280)
  else if (v.rpm > 7300 && !config.automatic && v.gear < 6 && v.gear > 0)
    inform('Shift up   ·   ' + keys['Shift up'].replace('Key', '') + ' / RB', t, 360)
  else if (t >= noticeUntil) el('notice').textContent = ''
  el('count').textContent = elapsed < 0 ? String(Math.ceil(-elapsed)) : elapsed < 0.7 ? 'GO' : ''
  view.draw(v, delta, false, lights, false, camera, sim)
}
async function launch() {
  const url = new URL(location.href)
  if (view.renderer instanceof WebGPURenderer)
    view.renderer.onDeviceLost = () => {
      if (!url.searchParams.has('webgl')) {
        url.searchParams.set('webgl', '1')
        location.replace(url)
      }
    }
  await start()
  const code = url.searchParams.get('room')
  if (code && /^[A-Z0-9]{6}$/.test(code)) {
    const watch = url.searchParams.get('watch') === '1'
    if (watch) followID = url.searchParams.get('follow') ?? ''
    online(code, watch)
  }
}
launch().catch((e) => {
  console.error(e)
  el('loading').querySelector('span')!.textContent = e.message
})
