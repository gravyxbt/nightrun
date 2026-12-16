import test from 'node:test'
import assert from 'node:assert/strict'
import { Controls } from '../src/input.ts'
import { Car, PHYSICS_STEP as step } from '../src/physics.ts'
import { Drift } from '../src/drift.ts'

// Use the real keyboard and pointer listeners with a controllable event clock.
function setup(t, onAction = () => {}) {
  class Pedal extends EventTarget {
    style = {}
    classList = { add() {}, remove() {} }
    constructor(drive) {
      super()
      this.dataset = { drive }
    }
    setPointerCapture() {}
    closest() {
      return this
    }
  }
  const pedals = ['left', 'right', 'throttle'].map((name) => new Pedal(name))
  const dom = {
    HTMLElement: Pedal,
    window: new EventTarget(),
    document: Object.assign(new EventTarget(), {
      querySelectorAll: () => pedals,
      elementFromPoint: (x) => pedals[x],
    }),
    navigator: { getGamepads: () => [] },
  }
  for (const [key, value] of Object.entries(dom)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { value, configurable: true })
    t.after(() => (original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]))
  }
  const send = (target, name, time, props) => {
    const e = Object.assign(new Event(name), props)
    Object.defineProperty(e, 'timeStamp', { value: time })
    target.dispatchEvent(e)
  }
  const key = (time, code, down) => send(window, down ? 'keydown' : 'keyup', time, { code })
  const touch = (time, index, action, pointerId, clientX) =>
    send(pedals[index], 'pointer' + action, time, { button: 0, pointerId, clientX })
  return { controls: new Controls(onAction), key, touch }
}

test('steering, pedals and handbrake taps have the same duration across render rates', (t) => {
  const { controls, key } = setup(t)
  function replay(intervals) {
    controls.clear()
    const events = [
      [2, 'KeyW', true],
      [12, 'KeyD', true],
      [18, 'Space', true],
      [21, 'Space', false],
      [25, 'KeyD', false],
      [41, 'KeyW', false],
      [51, 'KeyS', true],
      [72, 'KeyS', false],
    ]
    const trace = []
    let now = 0,
      accumulator = 0
    for (let i = 0; now < 100; i++) {
      const dt = Math.min(100 - now, intervals[i % intervals.length])
      now += dt
      while (events.length && events[0][0] <= now) key(...events.shift())
      const frame = controls.read()
      accumulator += dt / 1000
      while (accumulator + 1e-10 >= step) {
        accumulator = Math.max(0, accumulator - step)
        trace.push(controls.sample(now - accumulator * 1000, frame))
      }
    }
    return trace
  }
  const trace = replay([1000 / 120])
  assert.equal(trace.length, 12)
  assert.deepEqual(
    trace.map((input) => input.steer),
    [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  )
  assert.equal(trace.filter((input) => input.handbrake).length, 1)
  assert.equal(trace.filter((input) => input.throttle).length, 4)
  assert.equal(trace.filter((input) => input.brake).length, 2)
  for (const intervals of [[1000 / 30], [1000 / 60], [1000 / 144], [5, 44, 9, 42], [100]])
    assert.deepEqual(replay(intervals), trace)
})

test('thumb slides and pointer cancellation preserve the other held pedal', (t) => {
  const { controls, touch } = setup(t)
  touch(1, 2, 'down', 10)
  touch(2, 0, 'down', 11)
  touch(12, 0, 'move', 11, 1)
  touch(20, 0, 'cancel', 11)
  const frame = controls.read()
  const trace = [8, 16, 25].map((end) => controls.sample(end, frame))
  assert.deepEqual(
    trace.map((input) => input.steer),
    [-1, 1, 0],
  )
  assert.ok(trace.every((input) => input.throttle === 1))
  controls.clear()
  assert.equal(controls.read().throttle, 0)
})

test('alias keys share a pedal, and pause or skipped time cannot replay old taps', (t) => {
  const { controls, key } = setup(t)
  key(1, 'KeyW', true)
  key(3, 'ArrowUp', true)
  key(7, 'KeyW', false)
  assert.equal(controls.sample(8, controls.read()).throttle, 1)
  key(9, 'Space', true)
  controls.clear()
  assert.equal(controls.sample(16, controls.read()).handbrake, false)
  key(20, 'ShiftLeft', true)
  key(22, 'ShiftLeft', false)
  assert.equal(controls.sample(1000, controls.read()).boost, false)
})

test('road reset keeps held keys and touches, drops stale taps, and still accepts releases', (t) => {
  const { controls, key, touch } = setup(t)
  key(3, 'KeyW', true)
  touch(4, 1, 'down', 12)
  key(5, 'Space', true)
  key(6, 'Space', false)
  controls.syncHeld()
  const start = controls.sample(8, controls.read())
  assert.equal(start.throttle, 1)
  assert.equal(start.steer, 1)
  assert.equal(start.handbrake, false)
  key(10, 'KeyW', false)
  touch(15, 1, 'up', 12)
  const released = controls.sample(16, controls.read())
  assert.equal(released.throttle, 0)
  assert.equal(released.steer, 0)
})

test('a brief gamepad flick tolerates different polling phases and still rewards a longer pull', (t) => {
  const { controls } = setup(t)
  const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false }))
  buttons[7].value = 1
  const pad = { mapping: 'standard', connected: true, buttons, axes: [1] }
  navigator.getGamepads = () => [pad]
  const replay = (hz, phase, duration = 0.08, ramp = 0, lock = 1) => {
    controls.clear()
    const car = new Car(),
      drift = new Drift()
    car.vz = -65 / 3.6
    let peak = 0,
      bank = 0,
      accumulator = 0
    for (let i = 0; i < 3 * hz; i++) {
      // First poll occurs from zero to nearly one frame after the button goes down.
      const time = (i + phase) / hz
      buttons[1].pressed = time < duration
      const stick = ramp ? Math.min(1, time / ramp) : 1
      pad.axes[0] = time < 1.4 ? lock * stick : 0
      const frame = controls.read()
      accumulator += 1 / hz
      while (accumulator + 1e-10 >= step) {
        accumulator -= step
        car.step(step, controls.sample(((i + 1) / hz - accumulator) * 1000, frame))
        peak = Math.max(peak, car.driftAngle)
        bank += drift.step(car, step, 0)
      }
    }
    return { peak, bank }
  }
  const rates = [20, 24, 30, 60, 120, 144]
  const taps = rates.flatMap((hz) => [0, 0.5, 0.99].map((phase) => replay(hz, phase)))
  const peaks = taps.map((sample) => sample.peak),
    scores = taps.map((sample) => sample.bank)
  assert.ok(Math.max(...peaks) - Math.min(...peaks) < 0.01)
  assert.ok(Math.min(...scores) > 0 && Math.max(...scores) - Math.min(...scores) < 10)
  assert.ok(replay(60, 0, 0.2).bank > 1.2 * Math.max(...scores))
  assert.equal(replay(120, 0, 0.015).bank, 0)

  // At 20 Hz the handbrake may release a poll before the stick clears its dead zone.
  const ramped = rates.flatMap((hz) =>
    [0, 0.25, 0.5, 0.6, 0.75, 0.99].map((phase) => replay(hz, phase, 0.08, 0.2).bank),
  )
  assert.ok(Math.min(...ramped) > 0 && Math.max(...ramped) - Math.min(...ramped) < 20)
  assert.ok(replay(120, 0, 0.2, 0.2).bank > Math.max(...ramped))
  const partial = replay(120, 0, 0.08, 0.2, 0.8).bank
  assert.ok(partial > 0 && partial < Math.min(...ramped))
  assert.equal(replay(120, 0, 0.025, 0.2).bank, 0)
  assert.equal(replay(20, 0.6, 0.08, 0.2, 0).bank, 0)
})

test('gamepad remains analog between digital inputs and menu confirmation cannot trigger boost', (t) => {
  const actions = []
  const { controls, key } = setup(t, (action) => {
    actions.push(action)
    if (action === 'accept' && actions.length === 1) controls.clear()
  })
  const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false }))
  buttons[7].value = 0.52
  buttons[0].pressed = true
  navigator.getGamepads = () => [{ mapping: 'standard', connected: true, buttons, axes: [-0.65] }]
  assert.equal(controls.read().boost, false)
  key(10, 'ArrowRight', true)
  key(19, 'ArrowRight', false)
  const frame = controls.read()
  assert.equal(frame.boost, false)
  assert.ok(Math.abs(frame.throttle - 0.5) < 1e-12)
  assert.ok(frame.steer < -0.3 && frame.steer > -0.7)
  assert.equal(controls.sample(8, frame).steer, frame.steer)
  assert.equal(controls.sample(16, frame).steer, 1)
  assert.equal(controls.sample(25, frame).steer, frame.steer)
  assert.deepEqual(actions, ['accept'])
  buttons[0].pressed = false
  controls.read()
  buttons[0].pressed = true
  assert.equal(controls.read().boost, true)
  assert.deepEqual(actions, ['accept', 'accept'])
})
