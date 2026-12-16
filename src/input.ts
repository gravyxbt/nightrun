import { PHYSICS_STEP, type DriveInput } from './physics.ts'

export type PadAction =
  'pause' | 'camera' | 'reset' | 'up' | 'down' | 'left' | 'right' | 'accept' | 'back' | 'join'
const actions: [number, PadAction][] = [
  [9, 'pause'],
  [3, 'camera'],
  [2, 'reset'],
  [12, 'up'],
  [13, 'down'],
  [14, 'left'],
  [15, 'right'],
  [0, 'accept'],
  [1, 'back'],
  [4, 'join'],
]
const drive = { left: 1, right: 2, throttle: 4, brake: 8, handbrake: 16, boost: 32 }
const driveKeys = new Map([
  ['KeyW', drive.throttle],
  ['ArrowUp', drive.throttle],
  ['KeyA', drive.left],
  ['ArrowLeft', drive.left],
  ['KeyS', drive.brake],
  ['ArrowDown', drive.brake],
  ['KeyD', drive.right],
  ['ArrowRight', drive.right],
  ['ShiftLeft', drive.boost],
  ['ShiftRight', drive.boost],
  ['Space', drive.handbrake],
])

const deadzone = (value: number, margin: number) =>
  Math.sign(value) * Math.max(0, Math.min(1, (Math.abs(value) - margin) / (1 - margin)))

export class Controls {
  private keys = new Set<string>()
  private touches = new Map<number, HTMLElement>()
  private changes: { time: number; held: number }[] = []
  private held = 0
  private simulated = 0
  private pad = { stick: 0, throttle: 0, brake: 0, buttons: 0 }
  private previous = 0
  private blocked = 0
  private onAction: (action: PadAction) => void

  constructor(onAction: (action: PadAction) => void) {
    this.onAction = onAction
    window.addEventListener('keydown', (event) => {
      if (!driveKeys.has(event.code) || event.ctrlKey || event.altKey || event.metaKey) return
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input, textarea, select, [role=dialog]'))
      )
        return
      event.preventDefault()
      if (!event.repeat) {
        this.keys.add(event.code)
        this.capture(event.timeStamp)
      }
    })
    window.addEventListener('keyup', (event) => {
      if (this.keys.delete(event.code)) this.capture(event.timeStamp)
    })
    window.addEventListener('blur', () => this.clear())
    window.addEventListener('pagehide', () => this.clear())
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clear()
    })

    for (const button of document.querySelectorAll<HTMLElement>('[data-drive]')) {
      button.style.touchAction = 'none'
      button.addEventListener('contextmenu', (event) => event.preventDefault())
      button.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return
        event.preventDefault()
        button.setPointerCapture(event.pointerId)
        this.touch(event, button)
      })
      button.addEventListener('pointermove', (event) => {
        if (!this.touches.has(event.pointerId)) return
        // Slide a thumb between controls without lifting the other one.
        const over = document.elementFromPoint(event.clientX, event.clientY)
        const next = over?.closest<HTMLElement>('[data-drive]')
        if (next) this.touch(event, next)
      })
      const release = (event: PointerEvent) => this.touch(event)
      button.addEventListener('pointerup', release)
      button.addEventListener('pointercancel', release)
      button.addEventListener('lostpointercapture', release)
    }
  }

  private touch(event: PointerEvent, button?: HTMLElement) {
    const id = event.pointerId
    const last = this.touches.get(id)
    if (button === last) return
    if (button) {
      this.touches.set(id, button)
      button.classList.add('held')
    } else this.touches.delete(id)
    if (last && ![...this.touches.values()].includes(last)) last.classList.remove('held')
    this.capture(event.timeStamp)
  }

  private capture(time: number) {
    let held = 0
    for (const key of this.keys) held |= driveKeys.get(key)!
    for (const button of this.touches.values()) held |= drive[button.dataset.drive as keyof typeof drive]
    if (held === this.held) return
    this.held = held
    // Normalize epoch-based event times to requestAnimationFrame's time origin.
    this.changes.push({ time: time > 1e12 ? time - performance.timeOrigin : time, held })
  }

  /** A road reset keeps held pedals and discards taps from before the reset. */
  syncHeld() {
    this.changes.length = 0
    this.simulated = this.held
  }

  clear() {
    this.keys.clear()
    this.held = 0
    this.syncHeld()
    this.blocked = this.previous & 3
    for (const button of this.touches.values()) button.classList.remove('held')
    this.touches.clear()
    // Preserve gamepad edges. The Start press that paused a game must not
    // immediately resume it on the next poll.
  }

  private merge(held: number): DriveInput {
    held |= this.pad.buttons
    const left = !!(held & drive.left),
      right = !!(held & drive.right)
    return {
      throttle: held & drive.throttle ? 1 : this.pad.throttle,
      brake: held & drive.brake ? 1 : this.pad.brake,
      steer: left || right ? +right - +left : this.pad.stick,
      handbrake: !!(held & drive.handbrake),
      boost: !!(held & drive.boost),
    }
  }

  /** Sample keyboard and touch changes at the end of this fixed physics tick.
   * Keep taps shorter than one tick, but discard pulses in skipped wall time. */
  sample(endMs: number, frame: DriveInput): DriveInput {
    if (!this.changes.length) return frame
    // An event exactly on a tick boundary belongs to that tick even after
    // floating-point subtraction of several frames' worth of accumulated time.
    const through = endMs + 1e-7
    let tapped = 0
    while (this.changes.length && this.changes[0].time <= through) {
      const { time, held } = this.changes.shift()!
      if (time > through - PHYSICS_STEP * 1000) tapped |= held & ~this.simulated
      this.simulated = held
    }
    return this.merge(this.simulated | tapped)
  }

  /** Poll once per render, even in menus for edge-triggered controller actions. */
  read(): DriveInput {
    let throttle = 0,
      brake = 0,
      stick = 0,
      pressed = 0
    let pads: (Gamepad | null)[]
    try {
      pads = navigator.getGamepads?.() ?? []
    } catch {
      // An embedded browser can disallow gamepads via Permissions Policy.
      pads = []
    }
    for (const pad of pads) {
      if (!pad?.connected || pad.mapping !== 'standard') continue
      const buttons = pad.buttons
      const x = deadzone(pad.axes[0] ?? 0, 0.13)
      if (Math.abs(x) > Math.abs(stick)) stick = x * (0.67 + 0.33 * Math.abs(x))
      throttle = Math.max(throttle, deadzone(buttons[7]?.value ?? 0, 0.04))
      brake = Math.max(brake, deadzone(buttons[6]?.value ?? 0, 0.04))
      for (const [index] of actions) if (buttons[index]?.pressed) pressed |= 1 << index
    }
    this.blocked &= pressed
    const down = pressed & ~this.previous
    this.previous = pressed
    for (const [index, action] of actions) if (down & (1 << index)) this.onAction(action)
    const active = pressed & ~this.blocked
    let buttons = 0
    if (active & 1) buttons |= drive.boost
    if (active & 2) buttons |= drive.handbrake
    if (active & (1 << 14)) buttons |= drive.left
    if (active & (1 << 15)) buttons |= drive.right
    this.pad = { throttle, brake, stick, buttons }
    return this.merge(this.held)
  }
}
