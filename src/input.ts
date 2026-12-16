import type { DriveInput } from './physics.ts'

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
const driveKeys = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowLeft',
  'ArrowDown',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
  'Space',
])

const deadzone = (value: number, margin: number) =>
  Math.sign(value) * Math.max(0, Math.min(1, (Math.abs(value) - margin) / (1 - margin)))

export class Controls {
  private keys = new Set<string>()
  private touches = new Map<number, HTMLElement>()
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
      if (!event.repeat) this.keys.add(event.code)
    })
    window.addEventListener('keyup', (event) => this.keys.delete(event.code))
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
        this.touch(event.pointerId, button)
      })
      button.addEventListener('pointermove', (event) => {
        if (!this.touches.has(event.pointerId)) return
        // Slide a thumb between controls without lifting the other one.
        const over = document.elementFromPoint(event.clientX, event.clientY)
        const next = over?.closest<HTMLElement>('[data-drive]')
        if (next) this.touch(event.pointerId, next)
      })
      const release = (event: PointerEvent) => this.touch(event.pointerId)
      button.addEventListener('pointerup', release)
      button.addEventListener('pointercancel', release)
      button.addEventListener('lostpointercapture', release)
    }
  }

  private touch(id: number, button?: HTMLElement) {
    const last = this.touches.get(id)
    if (button === last) return
    if (button) {
      this.touches.set(id, button)
      button.classList.add('held')
    } else this.touches.delete(id)
    if (last && ![...this.touches.values()].includes(last)) last.classList.remove('held')
  }

  clear() {
    this.keys.clear()
    this.blocked = this.previous & 3
    for (const button of this.touches.values()) button.classList.remove('held')
    this.touches.clear()
    // Preserve gamepad edges. The Start press that paused a game must not
    // immediately resume it on the next poll.
  }

  /** Poll even in menus for edge-triggered controller actions, including resume. */
  read(): DriveInput {
    const keys = this.keys
    let left = keys.has('KeyA') || keys.has('ArrowLeft')
    let right = keys.has('KeyD') || keys.has('ArrowRight')
    let throttle = +(keys.has('KeyW') || keys.has('ArrowUp'))
    let brake = +(keys.has('KeyS') || keys.has('ArrowDown'))
    let handbrake = keys.has('Space')
    let boost = keys.has('ShiftLeft') || keys.has('ShiftRight')
    for (const button of this.touches.values()) {
      switch (button.dataset.drive) {
        case 'left':
          left = true
          break
        case 'right':
          right = true
          break
        case 'throttle':
          throttle = 1
          break
        case 'brake':
          brake = 1
          break
        case 'handbrake':
          handbrake = true
          break
        case 'boost':
          boost = true
          break
      }
    }

    let stick = 0,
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
      boost ||= !!buttons[0]?.pressed
      handbrake ||= !!buttons[1]?.pressed
      left ||= !!buttons[14]?.pressed
      right ||= !!buttons[15]?.pressed
      for (const [index] of actions) if (buttons[index]?.pressed) pressed |= 1 << index
    }
    this.blocked &= pressed
    const down = pressed & ~this.previous
    this.previous = pressed
    for (const [index, action] of actions) if (down & (1 << index)) this.onAction(action)
    if (this.blocked & 1) boost = false
    if (this.blocked & 2) handbrake = false
    return { throttle, brake, steer: left || right ? +right - +left : stick, handbrake, boost }
  }
}
