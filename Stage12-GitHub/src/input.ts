import { clamp, idle } from './course'
export const defaultBindings: Record<string, string> = {
  Throttle: 'KeyW',
  Brake: 'KeyS',
  Left: 'KeyA',
  Right: 'KeyD',
  Handbrake: 'Space',
  'Shift up': 'KeyE',
  'Shift down': 'KeyQ',
  Camera: 'KeyC',
  Recover: 'KeyR',
  Headlights: 'KeyL',
}

const movement: Record<string, string> = {
  KeyW: 'Throttle',
  KeyA: 'Left',
  KeyS: 'Brake',
  KeyD: 'Right',
}
function letter(e: KeyboardEvent) {
  return /^[a-z]$/i.test(e.key) ? 'Key' + e.key.toUpperCase() : ''
}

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
      if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
      const labeled = letter(e)
      const code = e.code && e.code !== 'Unidentified' ? e.code : labeled || e.key
      if (this.capturing) {
        if (code && code !== 'Escape') {
          const other = Object.keys(keys).find((k) => keys[k] === code)
          if (other) keys[other] = keys[this.capturing]
          keys[this.capturing] = code
        }
        this.capturing = ''
        this.remap()
        e.preventDefault()
        return
      }
      if (code === 'Escape') return this.action('Pause')
      if (
        (e.target instanceof HTMLElement &&
          (e.target.matches('input,select,textarea') || e.target.isContentEditable)) ||
        !document.getElementById('overlay')?.hidden
      )
        return
      // e.code follows physical positions. Also accept the labelled WASD
      // letters on layouts like AZERTY, even when an arrow binding is saved.
      const bound = Object.keys(keys).find((k) => keys[k] === code)
      const custom = bound && defaultBindings[bound] !== code
      const key = custom ? bound : (movement[labeled] ?? bound ?? movement[code] ?? this.aliases[code])
      if (!key) return
      e.preventDefault()
      this.down.set(code, key)
      this.held.add(key)
      this.press(key)
    })
    window.addEventListener('keyup', (e) => {
      const code = e.code && e.code !== 'Unidentified' ? e.code : letter(e) || e.key
      const action = this.down.get(code)
      this.down.delete(code)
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
