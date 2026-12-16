import { clamp, idle } from './course'
export class Controls {
  held = new Set<string>()
  down = new Map<string, string>()
  aliases: Record<string, string> = {
    ArrowUp: 'Throttle',
    ArrowDown: 'Brake',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
  }
  pads = new Set<number>()
  shift = 0
  capturing = ''
  axis = 0
  constructor(
    public keys: Record<string, string>,
    public action: (s: string) => void,
    public remap: () => void,
  ) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return
      if (this.capturing) {
        if (e.code !== 'Escape') {
          const other = Object.keys(keys).find((k) => keys[k] === e.code)
          if (other) keys[other] = keys[this.capturing]
          keys[this.capturing] = e.code
        }
        this.capturing = ''
        this.remap()
        e.preventDefault()
        return
      }
      if (e.code === 'Escape') return this.action('Pause')
      if (
        (e.target as HTMLElement).matches('input,select') ||
        !document.getElementById('overlay')!.hidden
      )
        return
      const key = Object.keys(keys).find((k) => keys[k] === e.code) ?? this.aliases[e.code]
      if (!key) return
      e.preventDefault()
      this.down.set(e.code, key)
      this.held.add(key)
      this.press(key)
    })
    window.addEventListener('keyup', (e) => {
      const action = this.down.get(e.code)
      this.down.delete(e.code)
      if (action && ![...this.down.values()].includes(action)) this.held.delete(action)
    })
    window.addEventListener('blur', () => {
      this.reset()
      this.action('Blur')
    })
  }
  reset() {
    this.held.clear()
    this.down.clear()
    this.shift = 0
    this.axis = 0
  }
  press(action: string) {
    if (action === 'Shift up' || action === 'Shift down') this.shift = action === 'Shift up' ? 1 : -1
    else this.action(action)
  }
  gamepad() {
    return navigator.getGamepads?.().find((p) => p?.mapping === 'standard')
  }
  read(dead: number, auto: boolean, delta: number) {
    const p = this.gamepad()
    const pressed = (i: number) => p?.buttons[i]?.pressed ?? false
    const map: Record<number, string> = {
      2: 'Recover',
      3: 'Camera',
      4: 'Shift down',
      5: 'Shift up',
      9: 'Pause',
      12: 'Headlights',
      14: 'Left',
      15: 'Right',
    }
    for (const s in map) {
      const i = Number(s)
      if (!pressed(i)) this.pads.delete(i)
      else if (!this.pads.has(i)) {
        this.pads.add(i)
        this.press(map[i])
      }
    }
    const axis = p?.axes[0] ?? 0
    const wanted = Number(this.held.has('Right')) - Number(this.held.has('Left'))
    const max = delta * (wanted ? 3.35 : 6)
    this.axis += clamp(wanted - this.axis, -max, max)
    const u = idle()
    u.throttle = this.held.has('Throttle') ? 1 : (p?.buttons[7]?.value ?? 0)
    u.brake = this.held.has('Brake') ? 1 : (p?.buttons[6]?.value ?? 0)
    u.steer =
      Math.abs(axis) > dead
        ? Math.sign(axis) * ((Math.abs(axis) - dead) / (1 - dead)) ** 1.36
        : this.axis
    u.hand = this.held.has('Handbrake') || pressed(0)
    u.shift = this.shift
    this.shift = 0
    u.auto = auto
    return u
  }
  rumble() {
    this.gamepad()
      ?.vibrationActuator?.playEffect('dual-rumble', {
        duration: 184,
        strongMagnitude: 0.7,
        weakMagnitude: 0.44,
      })
      .catch(() => {})
  }
}
