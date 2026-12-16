import { Course, conditions, clamp, idle, type Setup, type Profile } from '../src/course'
import { handlingVersion } from '../src/vehicle'
import { Sim } from '../src/sim'
import { maxDrivers, maxSpectators, pack, type Room } from '../src/wire'
type Env = { ROOMS: DurableObjectNamespace; ALLOWED_ORIGIN?: string }
export default {
  fetch(req: Request, env: Env) {
    const path = new URL(req.url).pathname
    if (path === '/health')
      return new Response('Stage 12 rooms online', { headers: { 'X-Stage12-Physics': handlingVersion } })
    if (!/^\/room\/[A-Z0-9]{6}$/.test(path) || req.headers.get('Upgrade') !== 'websocket')
      return new Response('Room not found', { status: 404 })
    if (env.ALLOWED_ORIGIN && env.ALLOWED_ORIGIN !== req.headers.get('Origin'))
      return new Response('Wrong origin', { status: 403 })
    return env.ROOMS.get(env.ROOMS.idFromName(path)).fetch(req)
  },
}
type Client = {
  ws: WebSocket
  id: string
  profile: Profile
  ack: number
  best: number | null
  last: number
  spectator?: boolean
  lights?: boolean
}
function setup(raw: any): Setup {
  return {
    ...conditions(raw),
    stage: [0, 1, 2].includes(raw?.stage) ? raw.stage : 1,
    night: raw?.night === true,
    mode: raw?.mode === 'time' ? 'time' : 'race',
    collisions: raw?.collisions !== false,
    camera: raw?.camera === 'cockpit' || raw?.camera === 'chase' ? raw.camera : 'free',
  }
}
function value(x: any, min = 0, max = 1) {
  return typeof x === 'number' && Number.isFinite(x) ? clamp(x, min, max) : 0
}
export class RaceRoom {
  peers = new Map<string, Client>()
  sim?: Sim
  serial = 0
  lastTick = 0
  timer?: ReturnType<typeof setInterval>
  state: Room = {
    phase: 'lobby',
    host: '',
    players: [],
    spectators: [],
    deadline: 0,
    start: 0,
    setup: setup(null),
  }
  private drivers() {
    return [...this.peers.values()].filter((c) => !c.spectator)
  }
  private seatFull(spectator: boolean) {
    const drivers = this.drivers().length
    return spectator ? this.peers.size - drivers >= maxSpectators : drivers >= maxDrivers
  }
  private assignNumber(c: Client) {
    const others = this.drivers().filter((other) => other.id !== c.id)
    const profile = c.profile,
      original = profile.no
    while (others.some((p) => p.profile.no === profile.no)) profile.no = (profile.no % 99) + 1
    if (original !== profile.no) profile.paint = (profile.paint + others.length) % 6
  }
  fetch(req: Request) {
    const url = new URL(req.url),
      creating = url.searchParams.has('new'),
      spectator = url.searchParams.get('watch') === '1'
    const [client, ws] = Object.values(new WebSocketPair())
    ws.accept()
    const fail = (reason: string, offerWatch = false) => {
      ws.send(JSON.stringify({ type: 'error', reason, offerWatch }))
      ws.close(1000, reason)
    }
    if (url.searchParams.get('physics') !== handlingVersion)
      fail('Physics update required. Refresh the game and rejoin.')
    else if (creating && this.peers.size) fail('Code already in use. Try creating again.')
    else if (!creating && !this.peers.size) fail('No room with that code.')
    else if (this.state.phase === 'results')
      fail('Round finished. Join when the host returns to the lobby.')
    else if (!spectator && this.state.phase !== 'lobby')
      fail('Race in progress. Join as a co-driver to watch.', !this.seatFull(true))
    else if (this.seatFull(spectator))
      fail(
        spectator ? 'Co-driver seats are full.' : 'Grid is full. Join as a co-driver to watch.',
        !spectator && !this.seatFull(true),
      )
    else {
      const id = String(++this.serial)
      const name =
        (url.searchParams.get('name') || 'Driver')
          .replace(/[^\p{L}\p{N} ._-]/gu, '')
          .trim()
          .slice(0, 16) || 'Driver'
      const profile = {
        name,
        no: Math.floor(value(Number(url.searchParams.get('no')), 1, 99)),
        paint: Math.floor(value(Number(url.searchParams.get('paint')), 0, 5)),
      }
      const c: Client = { ws, id, profile, ack: 0, best: null, last: 0, spectator }
      if (!spectator) this.assignNumber(c)
      if ([...this.peers.values()].some((p) => p.profile.name === profile.name)) profile.name += ' ' + id
      if (creating) {
        this.state.host = id
        this.state.setup = setup({
          stage: Number(url.searchParams.get('stage')),
          rain: Number(url.searchParams.get('rain') ?? 0),
          grip: Number(url.searchParams.get('grip') ?? 100),
          damage: Number(url.searchParams.get('damage') ?? 100),
          mode: url.searchParams.get('mode'),
          collisions: url.searchParams.get('collisions') !== '0',
          night: url.searchParams.get('night') === '1',
        })
      }
      this.peers.set(id, c)
      ws.send(JSON.stringify({ type: 'welcome', id, physics: handlingVersion }))
      ws.addEventListener('message', (e) => {
        if (typeof e.data !== 'string' || e.data.length > 1024) return
        try {
          this.receive(c, JSON.parse(e.data))
        } catch {
          ws.close(1008, 'Invalid message')
        }
      })
      ws.addEventListener('close', () => this.disconnect(id))
      ws.addEventListener('error', () => this.disconnect(id))
      this.board()
      if (spectator && this.sim) this.snap(c)
    }
    return new Response(null, { status: 101, webSocket: client })
  }
  disconnect(id: string) {
    if (!this.peers.delete(id)) return
    if (id === this.state.host) this.state.host = this.peers.keys().next().value || ''
    const d = this.sim?.drivers.get(id)
    if (d) {
      d.v.status = 'dnf'
      d.body.setEnabled(false)
    }
    if (!this.peers.size || (this.sim && !this.drivers().length)) this.reset()
    if (this.peers.size) this.board()
  }
  broadcast(packet: unknown) {
    const text = JSON.stringify(packet)
    for (const c of this.peers.values())
      try {
        c.ws.send(text)
      } catch {
        this.disconnect(c.id)
      }
  }
  board() {
    this.state.players = []
    this.state.spectators = []
    for (const { id, profile, best, spectator } of this.peers.values()) {
      const roster = spectator ? this.state.spectators : this.state.players
      roster.push({ id, profile, best })
    }
    this.broadcast({ type: 'room', room: this.state, now: Date.now() })
  }
  reset() {
    clearInterval(this.timer)
    this.sim?.free()
    this.sim = undefined
    this.state.phase = 'lobby'
    for (const c of this.peers.values()) {
      c.best = null
      c.ack = 0
    }
  }
  receive(c: Client, m: any) {
    const host = c.id === this.state.host,
      now = Date.now()
    if (m.type === 'ping') {
      c.ws.send(JSON.stringify({ type: 'pong', client: m.client, now }))
      return
    }
    if (
      m.type === 'seat' &&
      this.state.phase === 'lobby' &&
      typeof m.watch === 'boolean' &&
      !!c.spectator !== m.watch
    ) {
      if (this.seatFull(m.watch)) {
        c.ws.send(
          JSON.stringify({
            type: 'notice',
            text: m.watch ? 'Co-driver seats are full.' : 'The grid is full.',
          }),
        )
      } else {
        c.spectator = m.watch
        if (!c.spectator) this.assignNumber(c)
      }
      this.board()
      return
    }
    if (host && m.type === 'config' && this.state.phase === 'lobby') {
      this.state.setup = setup(m.setup)
      this.board()
    }
    if (host && m.type === 'return' && this.state.phase === 'results') {
      this.reset()
      this.board()
    }
    if (
      host &&
      m.type === 'start' &&
      this.state.phase === 'lobby' &&
      this.peers.size >= 2 &&
      this.drivers().length
    ) {
      const race = this.state.setup.mode === 'race'
      this.sim = new Sim(
        new Course(this.state.setup.stage, this.state.setup),
        race,
        this.state.setup.collisions,
      )
      let i = 0
      for (const p of this.drivers()) {
        p.lights = this.state.setup.night || (this.state.setup.rain ?? 0) > 30
        this.sim.add(p.id, race ? i++ : 0)
      }
      this.state.phase = 'countdown'
      this.lastTick = this.state.start = now + 5000
      this.state.deadline = this.lastTick + (race ? 360000 : 720000)
      this.board()
      this.snap()
      this.timer = setInterval(() => this.tick(), 50)
      return
    }
    if (c.spectator) return
    const d = this.sim?.drivers.get(c.id)
    if (!d || this.state.phase !== 'active') return
    if (m.type === 'input' && Number.isSafeInteger(m.seq) && m.seq > c.ack) {
      c.ack = m.seq
      if (typeof m.lights === 'boolean') c.lights = m.lights
      c.last = now
      d.input = {
        throttle: value(m.throttle),
        brake: value(m.brake),
        steer: value(m.steer, -1),
        hand: m.hand === true,
        auto: m.auto === true,
        shift: d.input.shift || Math.sign(value(m.shift, -1, 1)),
      }
    }
    if (m.type === 'recover' && this.sim!.race && d.v.immune <= 0) this.sim!.place(d, 0, true)
    if (m.type === 'retry' && !this.sim!.race) {
      this.sim!.place(d)
      c.ws.send(JSON.stringify({ type: 'reset' }))
    }
  }
  snap(recipient?: Client) {
    const cars = this.drivers().map((c) => [c.id, c.ack, pack(this.sim!.drivers.get(c.id)!.v), c.lights])
    const frame = { type: 'frame', now: Date.now(), cars }
    if (recipient) recipient.ws.send(JSON.stringify(frame))
    else this.broadcast(frame)
  }
  tick() {
    const now = Date.now(),
      sim = this.sim!
    if (now < this.state.start) return
    if (this.state.phase === 'countdown') {
      this.state.phase = 'active'
      this.board()
    }
    const drivers = this.drivers()
    for (const c of drivers) if (now - c.last > 550) sim.drivers.get(c.id)!.input = idle()
    let steps = 0
    while (this.lastTick + 1000 / 60 <= now && ++steps <= 12) {
      sim.tick()
      this.lastTick += 1000 / 60
    }
    if (steps > 12) this.lastTick = now
    let done = true,
      change = false
    for (const c of drivers) {
      const v = sim.drivers.get(c.id)!.v
      if (v.status === 'running') done = false
      if (v.status === 'finished' && (c.best === null || c.best > v.time + v.penalty)) {
        c.best = v.time + v.penalty
        change = true
        if (sim.race) this.state.deadline = Math.min(this.state.deadline, now + 90000)
      }
    }
    if (now >= this.state.deadline || (sim.race && done)) {
      clearInterval(this.timer)
      for (const d of sim.drivers.values()) if (d.v.status === 'running') d.v.status = 'dnf'
      this.state.phase = 'results'
      change = true
    }
    this.snap()
    if (change) this.board()
  }
}
