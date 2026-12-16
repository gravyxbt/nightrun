import assert from 'node:assert/strict'
import test from 'node:test'
import { Car, CarFrame, PHYSICS_STEP as dt } from '../src/physics.ts'

const coast = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }
const gas = { ...coast, throttle: 1 }
function run(car, seconds, input = coast, grip = 1) {
  for (let i = 0; i < Math.round(seconds / dt); i++) car.step(dt, input, grip)
}
function rolling(kmh) {
  const car = new Car()
  car.vz = -kmh / 3.6
  car.gear = [69, 114, 160, 207, 253, 301].findIndex((v) => kmh <= v) + 1
  return car
}

test('six gears, launch time and terminal speed', () => {
  const car = new Car()
  const gears = new Set()
  let sprint = 0
  for (let i = 1; i <= 90 / dt; i++) {
    car.step(dt, gas)
    gears.add(car.gear)
    if (!sprint && car.speed * 3.6 >= 100) sprint = i * dt
    assert.ok(car.rpm >= 920 && car.rpm <= 7950)
  }
  assert.deepEqual([...gears], [1, 2, 3, 4, 5, 6])
  assert.ok(sprint > 3.4 && sprint < 4.1)
  assert.ok(car.speed * 3.6 > 285 && car.speed * 3.6 < 298)
  assert.equal(car.x, 0)
  assert.equal(car.yaw, 0)
  run(car, 4, { ...gas, boost: true })
  assert.ok(car.speed * 3.6 > 305 && car.speed * 3.6 < 322)
})

test('braking to rest, then reverse and forward again', () => {
  const car = rolling(100)
  const stop = { ...coast, brake: 1 }
  run(car, 1.95, stop)
  assert.ok(car.z < -24 && car.z > -28)
  assert.equal(car.speed, 0)
  assert.equal(car.gear, 1)
  // Holding the pedal briefly past the stop should not cause a roll-back.
  run(car, 0.3, stop)
  assert.equal(car.speed, 0)
  assert.equal(car.gear, 1)
  run(car, 3, stop)
  assert.equal(car.gear, -1)
  assert.ok(car.forwardSpeed < -11 && car.forwardSpeed > -14)
  run(car, 2, gas)
  assert.equal(car.gear, 1)
  assert.ok(car.forwardSpeed > 7)
})

test('left and right handling are symmetric and rack travel falls with speed', () => {
  const left = rolling(80),
    right = rolling(80),
    fast = rolling(200)
  run(left, 0.75, { ...gas, steer: -1 })
  run(right, 0.75, { ...gas, steer: 1 })
  run(fast, 0.75, { ...gas, steer: 1 })
  assert.equal(left.x, -right.x)
  assert.equal(left.z, right.z)
  assert.equal(left.yaw, -right.yaw)
  assert.ok(right.x > 1 && right.yaw > 0.33 && right.roll > 0)
  assert.ok(fast.steer < 0.5 * right.steer)
  run(right, 1.5, gas)
  assert.equal(right.steer, 0)
  assert.ok(Math.abs(right.yawRate) < 0.02)
})

test('a powered slide holds a controllable angle and recovers on release', () => {
  const car = rolling(80)
  run(car, 1.4, { ...gas, steer: 1, handbrake: true })
  const beta = car.yaw - Math.atan2(car.vx, -car.vz)
  assert.ok(beta > 0.48 && beta < 0.76)
  assert.ok(car.steer < 0 && car.slip > 0.9)
  assert.ok(car.speed > 15)
  run(car, 1.4, gas)
  assert.ok(Math.abs(car.speed - car.forwardSpeed) < 0.01)
  assert.ok(Math.abs(car.yawRate) < 0.03)
  assert.ok(car.slip < 0.05)
})

test('nitrous drains, disengages with the brake, and recharges', () => {
  const car = new Car(),
    other = new Car()
  run(car, 4.3, { ...gas, boost: true })
  run(other, 4.3, gas)
  assert.ok(car.speed > other.speed + 12)
  assert.equal(car.boost, 0)
  assert.ok(!car.boosting)
  run(car, 6, coast)
  assert.ok(car.boost > 0.15 && car.boost < 0.3)
  run(car, 0.1, { ...gas, boost: true })
  assert.ok(car.boosting)
  run(car, 0.1, { ...gas, boost: true, brake: 1 })
  assert.ok(!car.boosting)
})

test('overlapping the triggers progressively reduces nitro thrust, feedback and fuel use', () => {
  const burn = (brake) => {
    const car = rolling(65)
    run(car, 1, { ...gas, brake, boost: true })
    return car
  }
  const full = burn(0),
    light = burn(0.049),
    blended = burn(0.051),
    moderate = burn(0.12),
    cutoff = burn(0.2)
  assert.ok(Math.abs(light.speed - blended.speed) < 0.15)
  assert.ok(full.speed > light.speed && blended.speed > moderate.speed && moderate.speed > cutoff.speed)
  assert.ok(full.boostFlow > 0.99 && blended.boostFlow > 0.9 && moderate.boostFlow < 0.5)
  assert.ok(full.boost < light.boost && blended.boost < moderate.boost && moderate.boost < cutoff.boost)
  assert.equal(cutoff.boostFlow, 0)
  assert.equal(cutoff.boost, 1)
})

test('nitro adds usable drive on a bend and meters the charge spent at the grip limit', () => {
  const straight = rolling(100)
  run(straight, 2.35, { ...gas, boost: true })
  for (const handbrake of [false, true]) {
    const normal = rolling(100),
      boosted = rolling(100)
    const turn = { ...gas, steer: 1 }
    for (const car of [normal, boosted]) run(car, 0.15, { ...turn, handbrake })
    run(normal, 2.35, turn)
    run(boosted, 2.35, { ...turn, boost: true })
    assert.ok(boosted.speed > normal.speed + 4)
    assert.ok(boosted.boost > straight.boost + 0.04 && boosted.boost < 0.8)
    assert.ok(boosted.yaw < normal.yaw && boosted.yaw > normal.yaw * 0.65)
  }
})

test('tire scrub builds under hard braking and cornering before genuine rear slip', () => {
  for (const kmh of [80, 160, 200]) {
    for (const input of [gas, { ...coast, brake: 1 }, { ...gas, steer: 1 }]) {
      const car = rolling(kmh)
      run(car, 0.7, input)
      assert.ok(input === gas ? car.slip < 0.01 : car.slip > 0.12 && car.slip < 0.45)
      assert.ok(car.rearSlip < 0.26 && !car.driftAngle)
    }
  }
})

test('loose surfaces reduce traction and increase stopping distance', () => {
  const road = new Car(),
    loose = new Car()
  run(road, 4, gas)
  run(loose, 4, gas, 0.6)
  assert.ok(loose.speed < road.speed * 0.8)
  road.reset(0, 0, 0)
  loose.reset(0, 0, 0)
  road.vz = loose.vz = -20
  run(road, 1.5, { ...coast, brake: 1 })
  run(loose, 1.5, { ...coast, brake: 1 }, 0.6)
  assert.ok(loose.z < road.z - 2)
})

test('a contact removes incoming momentum without sticking to the barrier', () => {
  const car = rolling(72)
  car.vx = 6
  assert.equal(car.collide(-1, 0), 6)
  assert.ok(car.vx < 0 && car.vz < -17)
  assert.equal(car.collide(-1, 0), 0)
  car.reset(1, 2, Math.PI / 2)
  assert.deepEqual([car.x, car.z, car.speed, car.slip, car.gear, car.boost], [1, 2, 0, 0, 1, 1])
  run(car, 1, gas)
  assert.ok(car.x > 5 && Math.abs(car.z - 2) < 1e-5)
})

test('braking and steering share traction, retaining enough steering to avoid an obstacle', () => {
  function stop(kmh, steer) {
    const car = rolling(kmh)
    let metres = 0
    for (let i = 0; car.speed > 0 && i < 5 / dt; i++) {
      const { vx, vz } = car
      car.step(dt, { ...coast, steer, brake: 1 })
      metres += car.speed * dt
      // Includes air and engine drag as well as the tires.
      assert.ok(Math.hypot(car.vx - vx, car.vz - vz) / dt < 17)
      assert.ok(Math.abs(car.roll) + Math.abs(car.pitch) * 1.39 <= 0.033001)
    }
    assert.equal(car.speed, 0)
    if (steer) assert.ok(car.x > 4 && car.pitch < 0)
    return metres
  }
  for (const kmh of [100, 160]) {
    const straight = stop(kmh, 0)
    const turning = stop(kmh, 1)
    assert.ok(turning >= straight && turning < straight * 1.15)
  }
})

test('trail braking keeps light stick inputs proportional and short avoidance taps effective', () => {
  const brake = { ...coast, brake: 1 }
  for (const sign of [-1, 1]) {
    for (const turn of [0.1, 0.2, 0.35]) {
      const car = rolling(140)
      run(car, 0.6, { ...brake, steer: sign * turn })
      const response = (sign * car.yaw) / turn
      assert.ok(response > 0.23 && response < 0.36)
      assert.equal(car.driftAngle, 0)
    }
    for (const kmh of [140, 200, 280]) {
      const car = rolling(kmh)
      run(car, 0.25, { ...brake, steer: sign })
      run(car, 0.3, brake)
      assert.ok(sign * car.yaw > 0.045 && sign * car.yaw < 0.105)
      run(car, 0.95, brake)
      // Clear an obstacle without continuing to rotate after release.
      assert.ok(sign * car.x > 1.1 && sign * car.x < 2)
      assert.ok(Math.abs(car.yawRate) < 0.05 && car.driftAngle === 0)
    }
  }
})

test('light triggers permit a crawl, and slight brake overlap blends smoothly', () => {
  const car = new Car()
  run(car, 2, { ...coast, throttle: 0.1 })
  assert.ok(car.forwardSpeed > 0.5 && car.forwardSpeed < 2)
  car.reset(0, 0, 0)
  run(car, 2, { ...coast, brake: 0.1 })
  assert.ok(car.forwardSpeed < -0.3 && car.forwardSpeed > -2)
  const speed = (brake) => {
    const c = rolling(80)
    run(c, 1, { ...gas, brake })
    return c.speed
  }
  assert.ok(Math.abs(speed(0.049) - speed(0.051)) < 0.1)
  assert.ok(speed(0.05) > speed(0.2) && speed(0.2) > speed(0.4))
})

test('full reverse lock stays speed-limited with a consistent turning direction', () => {
  const car = new Car()
  const reverse = { ...coast, brake: 1 }
  run(car, 3, reverse)
  for (let i = 0; i < 8 / dt; i++) {
    car.step(dt, { ...reverse, steer: 1 })
    assert.equal(car.gear, -1)
    assert.ok(car.speed < 14 && car.forwardSpeed < -9 && car.yawRate < 0)
    assert.equal(car.driftAngle, 0)
  }
})

test('a sideways skid loses momentum progressively and cannot engage reverse', () => {
  const car = new Car()
  car.vx = 33
  run(car, 0.3, { ...coast, brake: 1 })
  assert.ok(car.speed > 27 && car.speed < 33)
  assert.equal(car.gear, 1)
})

test('angled skids give the same time to release the brake as a straight stop', () => {
  const brake = { ...coast, brake: 1 }
  for (const yaw of [-0.1, -0.035, 0, 0.035, 0.1]) {
    const car = new Car()
    car.vx = 28
    car.yaw = yaw
    for (let i = 0; i < 3 / dt && car.speed >= 0.18; i++) car.step(dt, brake)
    run(car, 0.4, brake)
    assert.equal(car.gear, 1)
    assert.equal(car.speed, 0)
    run(car, 0.1, brake)
    assert.equal(car.gear, -1)
    assert.ok(car.forwardSpeed < 0)
  }
  const parked = new Car()
  run(parked, 0.25, brake)
  assert.equal(parked.gear, -1)
})

test('braking across a broadside slide preserves lateral grip without toggling direction', () => {
  for (const u of [-0.02, 0, 0.02]) {
    const car = new Car(),
      free = new Car()
    car.vx = free.vx = 33
    car.vz = free.vz = -u
    for (let i = 0; i < 1 / dt; i++) {
      const speed = car.speed
      car.step(dt, { ...coast, brake: 1 })
      free.step(dt, coast)
      assert.ok(car.speed < speed && Math.abs(car.forwardSpeed) < 0.03)
      assert.equal(car.gear, 1)
    }
    assert.ok(car.speed <= free.speed + 0.01)
  }
})

test('a forward rebound or a traffic push in reverse restores the normal pedals', () => {
  for (const body of [undefined, { normal: 1, tangent: 0, speed: 14, limit: 24 }]) {
    const car = new Car()
    car.gear = -1
    car.vz = 10
    car.collide(0, -1, 0.13, 0, body)
    const speed = car.forwardSpeed
    assert.ok(speed > 1)
    car.step(dt, coast)
    assert.equal(car.gear, 1)
    run(car, 0.3, gas)
    assert.ok(car.forwardSpeed > speed + 1.5 && !car.braking)
  }
})

test('a crash during an upshift selects the correct lower gear in one change', () => {
  for (const lead of [undefined, { normal: -1, tangent: 0, speed: 12, limit: 20 }]) {
    const car = rolling(255)
    car.gear = 5
    car.step(dt, gas)
    assert.equal(car.gear, 6)
    car.collide(0, 1, 0, 0, lead)
    const speed = car.forwardSpeed
    car.step(dt, gas)
    assert.equal(car.gear, lead ? 2 : 1)
    run(car, 0.5, gas)
    assert.ok(car.forwardSpeed > speed + 3)
  }
})

test('the handbrake holds a launch and locks the rears without farming drift nitro', () => {
  const car = new Car()
  run(car, 1, { ...gas, handbrake: true })
  assert.equal(car.speed, 0)
  assert.equal(car.z, 0)
  const moving = rolling(80)
  moving.boost = 0.2
  run(moving, 0.4, { ...coast, handbrake: true })
  assert.ok(moving.frontWheelSpeed > 15 && moving.rearWheelSpeed < 0.1)
  assert.ok(moving.rearSlip > 0.8)
  assert.equal(moving.driftAngle, 0)
  assert.ok(Math.abs(moving.boost - (0.2 + 0.045 * 0.4)) < 1e-6)
})

test('small heading and lateral errors stay bounded throughout a straight stop', () => {
  const stops = [
    { ...coast, handbrake: true },
    { ...gas, handbrake: true },
    { ...coast, brake: 1 },
  ]
  for (const kmh of [40, 80, 160, 250])
    for (const input of stops) {
      for (const error of [
        { yaw: Math.PI / 180 },
        { yaw: -Math.PI / 180 },
        { vx: -0.05 },
        { yawRate: 0.05 },
      ]) {
        const car = Object.assign(rolling(kmh), error)
        for (let i = 0; car.speed && i < 20 / dt; i++) {
          car.step(dt, input)
          assert.ok(Math.abs(car.yaw) < 0.025 && Math.abs(car.x) < 1)
          assert.equal(car.driftAngle, 0)
        }
        assert.equal(car.speed, 0)
        assert.equal(car.steer, 0)
      }
    }
})

test('a small correction under handbrake turns the car and settles when the wheel centres', () => {
  for (const pedal of [gas, coast]) {
    const stop = { ...pedal, handbrake: true }
    const left = rolling(80),
      right = rolling(80)
    run(left, 0.1, { ...stop, steer: -0.15 })
    run(right, 0.1, { ...stop, steer: 0.15 })
    run(left, 1.4, stop)
    run(right, 1.4, stop)
    assert.equal(left.x, -right.x)
    assert.equal(left.yaw, -right.yaw)
    assert.ok(right.x > 0.06 && right.x < 0.5)
    assert.ok(Math.abs(right.yawRate) < 0.01 && Math.abs(right.steer) < 0.001)
    assert.ok(right.frontWheelSpeed > 5 && right.rearWheelSpeed < 0.1)
  }
})

test('holding the handbrake against full power still drags the rear axle at any steering angle', () => {
  for (const steer of [0, 0.25, 0.5, 0.75, 1]) {
    const car = rolling(80)
    run(car, 1, { ...gas, steer, handbrake: true })
    assert.ok(car.braking && car.speed * 3.6 < 78)
    assert.ok(car.rearWheelSpeed < car.forwardSpeed * 0.65)
  }
})

test('a flick then steady power sustains a slide until the driver lets go', () => {
  for (const kmh of [65, 80, 120]) {
    for (const throttle of [0, 1]) {
      const car = rolling(kmh)
      // The gas may be held throughout or applied after moving a thumb.
      run(car, 0.15, { ...coast, throttle, steer: 1, handbrake: true })
      run(car, 0.15, { ...coast, throttle, steer: 1 })
      run(car, 2, { ...gas, steer: 1 })
      const angle = car.driftAngle
      assert.ok(angle > 0.21 && angle < 0.36)
      run(car, 2, { ...gas, steer: 1 })
      assert.ok(Math.abs(car.driftAngle - angle) < 0.03 && !car.braking)
      run(car, 1.25, gas)
      assert.equal(car.driftAngle, 0)
      assert.ok(Math.abs(car.yawRate) < 0.05 && car.rearSlip < 0.05)
    }
  }
})

test('a handbrake flick can lead steering by one slow frame, but braking or waiting cancels it', () => {
  const slide = (delay, brake = 0) => {
    const car = rolling(65)
    run(car, 0.08, { ...gas, handbrake: true })
    run(car, delay, { ...gas, brake })
    run(car, 0.8, { ...gas, steer: 1 })
    return car.driftAngle
  }
  assert.ok(slide(0.05) > 0.2)
  assert.equal(slide(0.05, 1), 0)
  assert.equal(slide(0.15), 0)
})

test('a partial trigger can sustain a shallower slide and lifting still ends it', () => {
  const slide = (throttle) => {
    const car = rolling(80)
    const turn = { ...coast, steer: 0.85, throttle }
    run(car, 0.15, { ...turn, handbrake: true })
    run(car, 3, turn)
    const angle = car.driftAngle
    run(car, 1, { ...turn, throttle: 0 })
    assert.equal(car.driftAngle, 0)
    return angle
  }
  const gentle = slide(0.75)
  assert.ok(gentle > 0.17 && gentle < slide(1) - 0.02)
  assert.equal(slide(0.45), 0)
})

test('throttle sustains a tapped slide, lifting tightens the line, and countersteer links slides', () => {
  function slide(throttle, steer = 1) {
    const car = rolling(80)
    car.boost = 0.1
    run(car, 0.15, { ...gas, steer: 1, handbrake: true })
    run(car, 0.45, { ...gas, steer: 1 })
    assert.ok(car.driftAngle > 0.3 && car.driftAngle < 0.55)
    run(car, 0.15, { ...coast, throttle, steer, handbrake: steer < 0 })
    run(car, 0.6, { ...coast, throttle, steer })
    return car
  }
  const lift = slide(0),
    hold = slide(1),
    linked = slide(1, -1)
  assert.equal(lift.driftAngle, 0)
  assert.ok(hold.driftAngle > 0.24 && hold.boost > lift.boost + 0.015)
  assert.ok(hold.speed > lift.speed && hold.yawRate < lift.yawRate)
  assert.ok(linked.driftAngle > 0.2 && linked.yawRate < 0)
  run(linked, 1.4, gas)
  assert.ok(Math.abs(linked.yawRate) < 0.03 && linked.rearSlip < 0.05)
})

test('render poses advance smoothly at 144 Hz without changing simulation or blending across a reset', () => {
  const frame = new CarFrame(),
    car = rolling(180)
  frame.capture(car)
  let remainder = 0,
    last = 0
  for (let i = 0; i < 144; i++) {
    remainder += 1 / 144
    while (remainder >= dt) {
      frame.capture(car)
      car.step(dt, gas)
      remainder -= dt
    }
    const z = car.z
    const sample = frame.sample(car, remainder)
    if (i > 1) assert.ok(last - sample.z > 0.33 && last - sample.z < 0.4)
    assert.equal(car.z, z)
    last = sample.z
  }
  car.reset(20, 300, 2)
  frame.capture(car)
  assert.deepEqual(frame.sample(car, dt / 2), car)
})

test('parking-speed side slip dissipates without choosing a direction at near-zero forward speed', () => {
  for (const lateral of [-7, -6, -3, 3, 6, 7]) {
    for (const longitudinal of [-0.02, 0, 0.02]) {
      const car = new Car()
      car.vx = lateral
      car.vz = -longitudinal
      for (let i = 0; i < 1 / dt; i++) {
        const speed = car.speed
        car.step(dt, coast)
        assert.ok(car.speed <= speed + 1e-8)
        assert.ok(Math.abs(car.forwardSpeed) < 0.04)
      }
      assert.ok(Math.abs(car.z) < 0.02)
      assert.ok(car.x * lateral > 0 && Math.abs(car.x) < 2)
      assert.equal(car.speed, 0)
    }
  }
})
