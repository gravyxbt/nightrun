import assert from 'node:assert/strict'
import test from 'node:test'
import { Car, PHYSICS_STEP as dt } from '../src/physics.ts'
import { confine, direction, distance, heading, lerp, plus, right, rng, roads } from '../src/world.ts'

const gas = { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }

test('a bumper hit turns the nose away, a rear hit yaws the other way and a broadside stays flat', () => {
  for (const arm of [-1.32, 0, 1.32]) {
    const car = new Car()
    car.yaw = 0.25
    car.vx = 8
    car.vz = -28
    assert.equal(car.collide(-1, 0, 0.15, arm), 8)
    assert.equal(Math.sign(car.yawRate) + Math.sign(arm), 0)
    assert.ok(Math.abs(car.yawRate) < 1 && car.vz < -26)
  }
})

test('wall and moving contacts dissipate energy and leave no closing speed', () => {
  const random = rng(731)
  const car = new Car()
  for (let i = 0; i < 3000; i++) {
    const yaw = random() * 2 * Math.PI,
      heading = random() * 2 * Math.PI
    const speed = random() * 89,
      arm = (2 * random() - 1) * 1.32
    car.yaw = yaw
    car.vx = speed * Math.sin(heading)
    car.vz = -speed * Math.cos(heading)
    car.yawRate = (2 * random() - 1) * 1.95
    const axis = random() * 2 * Math.PI
    const body =
      i % 2
        ? {
            normal: Math.sin(axis),
            tangent: Math.cos(axis),
            speed: 30 * random(),
            limit: 30,
          }
        : undefined
    // Twice the kinetic energy per unit mass, including the car's yaw inertia.
    const energy = () => car.speed ** 2 + 1.73 * car.yawRate ** 2 + (body?.speed ?? 0) ** 2
    const before = energy()
    const hit = car.collide(-1, 0, 0.15, arm, body)
    assert.ok(energy() <= before + 1e-8)
    if (!hit) assert.equal(energy(), before)
    if (body) assert.ok(body.speed >= 0 && body.speed <= body.limit)
    assert.ok(car.collide(-1, 0, 0.15, arm, body) < 1e-8)
  }
})

test('a rotating bumper cannot gain energy from a stopped car', () => {
  // The centre is already separating, but the front corner is still closing.
  for (const sign of [-1, 1]) {
    const car = new Car()
    const nx = sign * Math.sin(0.8),
      nz = Math.cos(0.8)
    car.vx = 0.28 * nx
    car.vz = 0.28 * nz
    car.yawRate = -sign * 0.5
    const body = { normal: 1, tangent: 0, speed: 0, limit: 25 }
    const energy = () => car.speed ** 2 + 1.73 * car.yawRate ** 2
    const before = energy()
    assert.ok(car.collide(nx, nz, 0.1, 1.32, body) > 0)
    assert.ok(energy() < before)
    assert.equal(body.speed, 0)
    assert.ok(car.collide(nx, nz, 0.1, 1.32, body) < 1e-8)
  }
})

test('a scrape sheds speed according to the angle and straightens without a second crash', () => {
  for (const side of [-1, 1]) {
    for (const degrees of [20, 45]) {
      const car = new Car()
      car.reset(8 * side, 110, (side * degrees * Math.PI) / 180)
      car.gear = 3
      car.vx = (120 / 3.6) * Math.sin(car.yaw)
      car.vz = -(120 / 3.6) * Math.cos(car.yaw)
      let crashes = 0
      for (let i = 0; i < 180; i++) {
        car.step(dt, gas)
        if (confine(car) > 2) crashes++
        assert.ok(Math.abs(car.x) < 9.57)
      }
      assert.equal(crashes, 1)
      assert.ok(Math.abs(car.yaw) < 0.09)
      const kmh = car.speed * 3.6
      assert.ok(degrees === 20 ? kmh > 108 : kmh > 60 && kmh < 100)
    }
  }
})

test('a stalled bumper rolls along the curb under inward lock and turns away on command', () => {
  for (const steer of [-1, -0.5, 0.5, 1]) {
    const side = Math.sign(steer)
    const car = new Car()
    car.reset(side * 8, 145, (side * Math.PI) / 3)
    car.vx = 8 * Math.sin(car.yaw)
    car.vz = -8 * Math.cos(car.yaw)
    let impacts = 0
    for (let i = 0; i < 4 / dt; i++) {
      car.step(dt, { ...gas, steer })
      if (confine(car) > 1) impacts++
      if (i >= 2 / dt) assert.ok(car.forwardSpeed > 3 && Math.abs(car.yawRate) < 0.6)
    }
    assert.ok(impacts === 1 && Math.abs(car.yaw) < 0.25)
    for (let i = 0; i < 1.25 / dt; i++) {
      car.step(dt, { ...gas, steer: -side })
      assert.ok(confine(car) < 0.5)
    }
    assert.ok(Math.abs(car.x) < 7 && car.forwardSpeed > 5)
  }
})

test('a square high-speed hit has a short rebound and the driver can back away', () => {
  const car = new Car()
  car.reset(8.3, 80, Math.PI / 2)
  car.vx = 89
  assert.ok(confine(car) > 88)
  assert.ok(car.vx < 0 && car.vx > -3)
  const reverse = { ...gas, throttle: 0, brake: 1 }
  for (let i = 0; i < 210; i++) {
    car.step(dt, reverse)
    assert.equal(confine(car), 0)
  }
  assert.equal(car.gear, -1)
  assert.ok(car.x < 4 && car.forwardSpeed < -5)
})

function stalledAtRail() {
  const car = new Car()
  car.reset(8, 145, Math.PI / 2)
  car.vx = 16
  for (let i = 0; i < 1.5 / dt; i++) {
    car.step(dt, gas)
    confine(car)
  }
  assert.ok(car.speed < 0.15 && Math.abs(car.yaw - Math.PI / 2) < 1e-6)
  return car
}

test('steering under power pulls a stalled front bumper away from a wall without a launch', () => {
  for (const steer of [-1, 1])
    for (const boost of [false, true]) {
      const car = stalledAtRail()
      const drive = { ...gas, steer, boost, throttle: boost ? 0 : 1 }
      for (let i = 1; i <= 3.5 / dt && car.x >= 7; i++) {
        const speed = car.speed
        car.step(dt, drive)
        assert.ok(confine(car) < 0.5)
        assert.ok(car.speed - speed < 15.1 * dt)
        if (i === 1 / dt) assert.ok(car.speed < 2.5 && steer * (car.yaw - Math.PI / 2) > 0.15)
      }
      assert.ok(car.x < 7 && car.forwardSpeed > 5)
    }
})

test('a driver pinned slightly askew can choose either direction along the rail', () => {
  for (const steer of [-1, 1]) {
    // Even though the first impact turned the nose away from our intended
    // direction, full lock should pull it around without a reverse manoeuvre.
    const car = new Car()
    const yaw = Math.PI / 2 - steer * (Math.PI / 18)
    car.reset(8, 145, yaw)
    car.vx = 16 * Math.sin(yaw)
    car.vz = -16 * Math.cos(yaw)
    for (let i = 0; i < 1.5 / dt; i++) {
      car.step(dt, gas)
      confine(car)
    }
    const stalled = car.yaw
    assert.ok(car.speed < 0.3 && steer * (stalled - yaw) < -0.05)
    const target = steer < 0 ? 0 : Math.PI
    for (let i = 0; i < 3 / dt && steer * (car.yaw - target) < 0; i++) {
      car.step(dt, { ...gas, steer })
      assert.ok(confine(car) < 0.5)
      assert.ok(steer * (car.yaw - stalled) > -0.05)
    }
    for (let i = 0; i < 2 / dt; i++) {
      car.step(dt, gas)
      assert.equal(confine(car), 0)
    }
    assert.ok(Math.abs(car.yaw - target) < 0.1 && car.forwardSpeed > 15)
  }
})

test('early and late releases after a stalled turn clear both rails on gas or nitro', () => {
  for (const steer of [-1, -0.5, 0.5, 1])
    for (const boost of [false, true])
      for (const release of [60, 70, 90, 105, 'clear']) {
        const car = stalledAtRail()
        const straight = { ...gas, boost, throttle: boost ? 0 : 1 }
        const turn = { ...straight, steer }
        const angle = () => Math.sign(steer) * (car.yaw - Math.PI / 2)
        const ready = () => (release === 'clear' ? car.x < 7 : angle() >= (release * Math.PI) / 180)
        for (let i = 0; i < 5 / dt && !ready(); i++) {
          car.step(dt, turn)
          confine(car)
        }
        assert.ok(ready())
        // Keep driving for two seconds after letting go. An early release
        // used to ride the rail, and a late one crossed the entire street.
        for (let i = 0; i < 2 / dt; i++) {
          car.step(dt, straight)
          const hit = confine(car)
          if (i > 0.3 / dt) assert.equal(hit, 0)
          assert.ok(car.x > 0)
        }
        assert.ok(car.x < 8.4 && car.forwardSpeed > 12)
        assert.ok(Math.abs(angle() - Math.PI / 2) < 0.12 && Math.abs(car.yawRate) < 0.05)
      }
})

test('small corrections and brief countersteer cooperate with the return to straight after a late release', () => {
  for (const boost of [false, true])
    for (const release of ['past parallel', 'clear']) {
      function recover(steer, ticks, delay = 0) {
        const car = stalledAtRail()
        const turn = { ...gas, boost, steer: -1 }
        const ready = () => (release === 'clear' ? car.x < 7 : car.yaw <= -Math.PI / 12)
        for (let i = 0; i < 3.5 / dt && !ready(); i++) {
          car.step(dt, turn)
          confine(car)
        }
        assert.ok(ready())
        for (let i = 0; i < 2.5 / dt; i++) {
          const correction = i >= delay && i < delay + ticks
          car.step(dt, { ...gas, boost, steer: correction ? steer : 0 })
          assert.equal(confine(car), 0)
        }
        assert.ok(car.forwardSpeed > 15 && Math.abs(car.yaw) < 0.12)
        return car.x
      }

      // A tiny change either side of 5% steering used to cancel the assist
      // instantly, turning an otherwise clean exit into a second impact.
      assert.ok(Math.abs(recover(0.049, 18, 18) - recover(0.051, 18, 18)) < 0.1)
      recover(0.15, 2)
      // Reapplying three-quarter stick briefly should still leave room to recover.
      if (release === 'clear') {
        for (const delay of [0, 12, 25, 42]) recover(-0.645, 30, delay)
      }
      for (const ticks of [6, 12, 18, 24, 36, 48]) recover(1, ticks)
    }
})

test('a small correction just before parallel changes the exit line smoothly', () => {
  function exitLine(steer) {
    const car = stalledAtRail()
    const drive = { ...gas, boost: true }
    for (let i = 0; i < 3.5 / dt && car.yaw > Math.PI / 9; i++) {
      car.step(dt, { ...drive, steer: -1 })
      confine(car)
    }
    assert.ok(car.yaw <= Math.PI / 9)
    for (let i = 0; i < 1.95 / dt; i++) {
      car.step(dt, i >= 18 && i < 78 ? { ...drive, steer } : drive)
      assert.equal(confine(car), 0)
    }
    return car.x
  }
  // One of these corrections crosses the road heading a tick before turning back.
  assert.ok(Math.abs(exitLine(0.092) - exitLine(0.0935)) < 0.1)
})

test('light trigger overlap and brief brake taps keep a stalled exit controllable', () => {
  for (const boost of [false, true])
    for (const pedal of [0, 0.049, 0.051]) {
      const car = stalledAtRail()
      const drive = { ...gas, boost }
      for (let i = 0; i < 3.5 / dt && car.x >= 7; i++) {
        car.step(dt, { ...drive, brake: pedal, steer: -1 })
        assert.ok(confine(car) < 0.5)
      }
      assert.ok(car.x < 7)
      // Keep both triggers down, or brush the brake after a clean release.
      const pulse = { ...drive, brake: pedal || 0.051 }
      for (let i = 0; i < 2.5 / dt; i++) {
        car.step(dt, i >= 18 && i < 24 ? pulse : drive)
        assert.equal(confine(car), 0)
      }
      assert.ok(car.forwardSpeed > 15 && Math.abs(car.yaw) < 0.1)
    }
})

test('centred handbrake taps after a stalled exit do not start a drift or cancel steering recovery', () => {
  const car = stalledAtRail()
  for (let i = 0; i < 3.5 / dt && car.x >= 7; i++) {
    car.step(dt, { ...gas, steer: -1 })
    confine(car)
  }
  assert.ok(car.x < 7)
  for (let i = 0; i < 2.5 / dt; i++) {
    car.step(dt, { ...gas, handbrake: i >= 18 && i < 36 })
    assert.equal(confine(car), 0)
    assert.equal(car.driftAngle, 0)
  }
  assert.ok(car.forwardSpeed > 15 && Math.abs(car.yaw) < 0.1)
})

test('releasing the wheel near a rounded waterfront rail clears the next block', () => {
  // One winding approach in each direction, including an initial change of mind.
  for (const [from, to, turn] of [
    ['o2-3', 'o2-4', -1],
    ['o1-2', 'o1-3', 1],
  ]) {
    const { path } = roads.find((r) => r.from === from && r.to === to)
    const i = turn < 0 ? path.length - 1 : 1
    const normal = right(direction(path[i - 1], path[i]))
    const start = plus(lerp(path[i - 1], path[i], 0.5), normal, 7.85)
    const yaw = heading(normal)
    for (const initial of [0, 0.4]) {
      const car = new Car()
      car.reset(start.x, start.z, yaw)
      car.vx = 16 * normal.x
      car.vz = 16 * normal.z
      for (let i = 0; i < 1.5 / dt; i++) {
        car.step(dt, gas)
        confine(car)
      }
      assert.ok(car.speed < 0.3)
      const drive = { ...gas, boost: true }
      const clear = () => turn * (car.yaw - yaw) >= Math.PI / 2
      for (let i = 0; i < 4.5 / dt && !clear(); i++) {
        car.step(dt, { ...drive, steer: i * dt < initial ? -turn : turn })
        assert.ok(confine(car) < 0.5)
      }
      assert.ok(clear())
      const release = { x: car.x, z: car.z }
      for (let i = 0; i < 2 / dt && distance(car, release) < 30; i++) {
        car.step(dt, drive)
        assert.ok(confine(car) < 0.5)
      }
      assert.ok(distance(car, release) >= 30 && car.forwardSpeed > 20)
    }
  }
})

test('a stalled turn respects partial lock and a one-tick steering gap', () => {
  function turn(steer, gap) {
    const car = stalledAtRail()
    const input = { ...gas, steer }
    for (let i = 0; i < 5.5 / dt && car.yaw > 0; i++) {
      car.step(dt, input)
      confine(car)
      if (steer === -0.3 && car.yaw < Math.PI / 6) assert.ok(Math.abs(car.steer) < 0.18)
    }
    assert.ok(car.yaw <= 0)
    for (let i = 0; i < 0.5 / dt; i++) {
      car.step(dt, gap && i === 0 ? gas : input)
      confine(car)
    }
    return car.yaw
  }
  const held = turn(-1, false)
  assert.ok(held < -0.25 && turn(-0.3, false) > held)
  assert.ok(Math.abs(held - turn(-1, true)) < 0.06)
})

test('a fresh analog turn regains fine steering after the original hold unwinds', () => {
  for (const sign of [-1, 1]) {
    // Stick positions of 20% and 50% after the dead zone and response curve.
    for (const steer of [0.056, 0.345]) {
      const car = stalledAtRail()
      const parallel = sign < 0 ? 0 : Math.PI
      for (let i = 0; i < 3.5 / dt && sign * (car.yaw - parallel) < 0; i++) {
        car.step(dt, { ...gas, steer: sign })
        confine(car)
      }
      assert.ok(sign * (car.yaw - parallel) >= 0)
      for (let i = 0; i < 0.7 / dt; i++) {
        car.step(dt, gas)
        assert.equal(confine(car), 0)
      }
      const start = car.yaw
      for (let i = 0; i < 1 / dt; i++) {
        car.step(dt, { ...gas, steer: sign * steer })
        assert.equal(confine(car), 0)
      }
      assert.ok(sign * (car.yaw - start) > (steer < 0.1 ? 0.02 : 0.24))
      assert.ok(sign * car.yawRate > 0.7 * steer)
      if (steer < 0.1) continue

      // Centring after a new turn should leave the driver on the chosen line.
      for (let i = 0; i < 0.5 / dt; i++) {
        car.step(dt, gas)
        assert.equal(confine(car), 0)
      }
      assert.ok(sign * (car.yaw - start) > 0.24)
    }
  }
})

test('a fresh turn after a late rail release takes control before the car lines up', () => {
  for (const sign of [-1, 1])
    for (const boost of [false, true])
      for (const bounce of [-0.06, 0, 0.06]) {
        const car = stalledAtRail()
        const drive = { ...gas, boost, throttle: boost ? 0 : 1 }
        for (let i = 0; i < 3.5 / dt && car.x >= 7; i++) {
          car.step(dt, { ...drive, steer: sign })
          assert.ok(confine(car) < 0.5)
        }
        assert.ok(car.x < 7)
        // Include slight stick bounce on either side of centre.
        for (let i = 0; i < (bounce ? 0.15 : 0.25) / dt; i++) {
          car.step(dt, { ...drive, steer: bounce })
          assert.equal(confine(car), 0)
        }

        // The car is still straightening. A deliberate 65% stick input must
        // be able to turn across the street without waiting for the assist.
        const start = car.yaw
        const turn = { ...drive, steer: sign * 0.518 }
        for (let i = 0; i < 1 / dt; i++) {
          car.step(dt, turn)
          assert.equal(confine(car), 0)
          if (i > 0.15 / dt) assert.ok(sign * car.steer > 0)
        }
        assert.ok(sign * (car.yaw - start) > (boost ? 0.13 : 0.28))
        // There must still be enough grip and room for the driver to
        // straighten with opposite lock. Once parallel, release the wheel.
        const parallel = sign < 0 ? 0 : Math.PI
        let correcting = true
        for (let i = 0; i < 2 / dt; i++) {
          if (sign * (car.yaw - parallel) <= 0) correcting = false
          car.step(dt, { ...drive, steer: correcting ? -sign : 0 })
          assert.equal(confine(car), 0)
        }
        assert.ok(!correcting && Math.abs(car.yaw - parallel) < 0.12)
        assert.ok(car.forwardSpeed > 14)
      }
})

test('a light stick hold after leaving a wall still leaves room to straighten', () => {
  // 18%, 20% and 30% stick travel after the controller dead zone and curve.
  for (const sign of [-1, 1])
    for (const boost of [false, true])
      for (const [steer, ticks] of [
        [0.0396, 120],
        [0.056, 120],
        [0.1435, 90],
      ]) {
        const car = stalledAtRail()
        const drive = { ...gas, boost, throttle: boost ? 0 : 1 }
        const parallel = sign < 0 ? 0 : Math.PI
        for (let i = 0; i < 3.5 / dt && car.x >= 7; i++) {
          car.step(dt, { ...drive, steer: sign })
          confine(car)
        }
        assert.ok(car.x < 7)
        // Wait a quarter second, make a small correction, then centre again.
        for (let i = 0; i < 30 + ticks + 2 / dt; i++) {
          car.step(dt, { ...drive, steer: i >= 30 && i < 30 + ticks ? sign * steer : 0 })
          assert.equal(confine(car), 0)
        }
        assert.ok(car.forwardSpeed > 15 && Math.abs(car.yaw - parallel) < 0.1)
      }
})

test('small increases in stick travel after a late release change the exit line progressively', () => {
  for (const sign of [-1, 1])
    for (const boost of [false, true]) {
      const drive = { ...gas, boost, throttle: boost ? 0 : 1 }
      let previous
      for (let percent = 16; percent <= 50; percent += 2) {
        const car = stalledAtRail()
        for (let i = 0; i < 3.5 / dt && car.x >= 7; i++) {
          car.step(dt, { ...drive, steer: sign })
          confine(car)
        }
        assert.ok(car.x < 7)
        // Repeat a one-second turn after a short pause. Use the gamepad
        // dead zone and response curve to space the samples evenly by feel.
        const stick = (percent - 13) / 87
        const steer = sign * stick * (0.67 + 0.33 * stick)
        for (let i = 0; i < 1.25 / dt; i++) {
          car.step(dt, { ...drive, steer: i < 0.25 / dt ? 0 : steer })
          assert.equal(confine(car), 0)
        }
        if (previous) {
          const turn = sign * (car.yaw - previous.yaw)
          assert.ok(turn > -0.01 && turn < 0.07)
          assert.ok(Math.abs(car.speed - previous.speed) < 2.5)
        }
        previous = { yaw: car.yaw, speed: car.speed }
        for (let i = 0; i < 1.8 / dt; i++) {
          car.step(dt, drive)
          assert.equal(confine(car), 0)
        }
        assert.ok(Math.abs(car.yaw - (sign < 0 ? 0 : Math.PI)) < 0.1)
      }
    }
})

test('a new turn after a bumper recovery immediately regains steering authority', () => {
  for (const steer of [-1, 1]) {
    const car = stalledAtRail()
    for (let i = 0; i < 3 / dt && car.yaw > 0.2; i++) {
      car.step(dt, { ...gas, steer: -1 })
      confine(car)
    }
    assert.ok(car.yaw <= 0.2)
    for (let i = 0; i < 0.4 / dt; i++) {
      car.step(dt, i < 0.15 / dt ? gas : { ...gas, steer })
      assert.equal(confine(car), 0)
    }
    assert.ok(car.steer * steer > 0.35 && car.yawRate * steer > 0.3)
  }
})

test('steering with no drive or with the handbrake set cannot pivot a parked car', () => {
  for (const input of [
    { ...gas, throttle: 0, steer: 1 },
    { ...gas, handbrake: true, steer: -1 },
  ]) {
    const car = new Car()
    car.reset(8.25, 145, Math.PI / 2)
    car.vx = 0.1
    assert.ok(confine(car) > 0)
    const { x, z, yaw } = car
    for (let i = 0; i < 1 / dt; i++) {
      car.step(dt, input)
      confine(car)
    }
    assert.deepEqual([car.x, car.z, car.yaw, car.speed], [x, z, yaw, 0])
  }
})

test('nitro alone and gas plus nitro pull out of a rebound identically', () => {
  for (const speed of [60, 100, 280]) {
    const thumb = new Car(),
      keys = new Car()
    for (const car of [thumb, keys]) {
      car.vz = -speed / 3.6
      car.gear = speed > 250 ? 6 : 2
      car.collide(0, 1)
      assert.ok(car.forwardSpeed < -0.5)
    }
    const boost = { ...gas, boost: true }
    for (let i = 0; i < 0.6 / dt; i++) {
      thumb.step(dt, { ...boost, throttle: 0 })
      keys.step(dt, boost)
      assert.equal(thumb.forwardSpeed, keys.forwardSpeed)
      assert.equal(thumb.boost, keys.boost)
      assert.ok(thumb.z < 0.9)
      if (thumb.forwardSpeed < -0.5) assert.ok(!thumb.boosting && thumb.boost === 1)
    }
    assert.ok(thumb.forwardSpeed > 2.5 && thumb.boosting)
  }
})
