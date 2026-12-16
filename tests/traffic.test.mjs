import assert from 'node:assert/strict'
import test from 'node:test'
import { Car } from '../src/physics.ts'
import { Traffic } from '../src/traffic.ts'
import { SPAWN, angleDiff, confine, distance } from '../src/world.ts'

const dt = 1 / 120

test('the opening street has passing traffic and ample room for a launch', () => {
  const traffic = new Traffic()
  assert.ok(traffic.cars.every((c) => distance(c, SPAWN) > 35))
  const ahead = traffic.cars.filter((c) => Math.abs(c.x) < 11 && c.z < SPAWN.z && c.z > SPAWN.z - 315)
  assert.ok(ahead.length >= 2 && ahead.length <= 5)
  assert.ok(ahead.some((c) => c.x < 0 && Math.cos(c.yaw) > 0.8))
  assert.ok(ahead.some((c) => c.x > 0 && Math.cos(c.yaw) < -0.8))
})

test('every closed route stays inside the road and turns smoothly across its seam', () => {
  const lanes = new Set(new Traffic().cars.map((c) => c.lane))
  for (const lane of lanes) {
    let previous = lane.stations.at(-1)
    for (const p of lane.stations) {
      assert.ok(distance(p, previous) <= 1.001)
      assert.ok(Math.abs(angleDiff(p.yaw, previous.yaw)) * p.limit < 1.35)
      const probe = { x: p.x, z: p.z, yaw: p.yaw, collide: () => 1 }
      assert.equal(confine(probe), 0)
      previous = p
    }
  }
})

test('drivers use the free lane to pass a parked player without backing up the city', () => {
  const player = new Car(),
    traffic = new Traffic()
  player.reset(SPAWN.x, SPAWN.z, SPAWN.yaw)
  const incoming = traffic.cars.find(
    (c) => Math.abs(c.x) < 10 && c.z > player.z && c.z < player.z + 300 && Math.cos(c.yaw) > 0.95,
  )
  assert.ok(incoming)
  let passed = false
  for (let tick = 0; tick < 120 * 75; tick++) {
    assert.equal(traffic.step(dt, player), 0)
    if (Math.abs(incoming.z - player.z) < 1 && incoming.x < -6) passed = true
    if (tick % 24) continue
    for (let i = 0; i < traffic.cars.length; i++) {
      const a = traffic.cars[i]
      for (let j = i + 1; j < traffic.cars.length; j++) {
        const b = traffic.cars[j]
        if (Math.abs(a.x - b.x) > 5 || Math.abs(a.z - b.z) > 5) continue
        for (const u of [-1.23, 0, 1.23])
          for (const v of [-1.23, 0, 1.23]) {
            const x = a.x + u * Math.sin(a.yaw) - b.x - v * Math.sin(b.yaw)
            const z = a.z - u * Math.cos(a.yaw) - b.z + v * Math.cos(b.yaw)
            assert.ok(x * x + z * z > 2.08 ** 2)
          }
      }
    }
  }
  assert.ok(passed)
  assert.equal(distance(player, SPAWN), 0)
  assert.ok(traffic.cars.filter((c) => c.speed > 0.5).length > 0.9 * traffic.cars.length)
})

test('a head-on contact stops the AI, sounds one horn and leaves the player free to recover', () => {
  const player = new Car(),
    traffic = new Traffic()
  const other = traffic.cars.find((c) => Math.abs(c.x - 7.45) < 0.05 && c.z < 0 && c.z > -100)
  player.reset(other.x, other.z + 4.49, 0)
  player.vz = -15
  const impact = traffic.step(dt, player)
  assert.ok(impact > 24)
  assert.ok(traffic.honk !== null)
  assert.equal(other.speed, 0)
  assert.ok(other.braking)
  assert.ok(player.vz > 0)
  const afterHit = player.z
  for (let i = 0; i < 60; i++) {
    assert.equal(traffic.step(dt, player), 0)
    assert.equal(traffic.honk, null)
  }
  assert.equal(player.z, afterHit)
})

function openingLane() {
  const traffic = new Traffic()
  const other = traffic.cars.find((c) => Math.abs(c.x + 2.6) < 0.05 && c.z < 0 && c.z > -170)
  assert.ok(other)
  return { player: new Car(), traffic, other }
}

const gas = { throttle: 1, brake: 0, steer: 0, boost: false, handbrake: false }

function stalledAtCar(headOn, angle = 0, offset = 0) {
  const { player, traffic, other } = openingLane()
  other.speed = 0
  other.wait = 6
  const yaw = (headOn ? Math.PI : Math.PI / 2) + angle
  player.reset(other.x + (headOn ? offset : -3.45), other.z + (headOn ? -4.7 : offset), yaw)
  player.vx = 16 * Math.sin(yaw)
  player.vz = -16 * Math.cos(yaw)
  for (let i = 0; i < 1.5 / dt; i++) {
    player.step(dt, gas)
    confine(player)
    traffic.step(dt, player)
  }
  if (!angle) assert.ok(player.speed < 0.15 && Math.abs(player.yaw - yaw) < 1e-6)
  return { player, traffic, other, yaw }
}

test('steering under power clears a stopped car after a head-on or door impact', () => {
  for (const headOn of [true, false])
    for (const steer of [-1, 1]) {
      const { player, traffic, other, yaw } = stalledAtCar(headOn)
      const drive = { ...gas, steer }
      for (let i = 0; i < 3 / dt && distance(player, other) < 5; i++) {
        const speed = player.speed
        player.step(dt, drive)
        confine(player)
        const hit = traffic.step(dt, player)
        assert.ok(hit < 0.5 && player.speed - speed < 10 * dt && other.speed < 0.1)
      }
      assert.ok(distance(player, other) >= 5)
      // A tight pass follows a shallower arc. Check that the whole car has
      // moved into the chosen lane and that the wheel still obeys the driver.
      if (headOn && steer === 1) {
        assert.ok(other.x - player.x > 4.5 && player.steer > 0.08)
        assert.ok(player.yaw - yaw > 0.75 && player.forwardSpeed > 3)
      } else assert.ok(steer * (player.yaw - yaw) > 1)
    }
})

test('an off-centre bumper cannot keep turning a stalled car against the steering', () => {
  for (const sign of [-1, 1])
    for (const [headOn, degrees, lock, boost, offset = 0] of [
      [true, 7, 1, false],
      [true, 7, 1, true],
      [true, 7, 0.5, false],
      [false, 7, 1, false],
      [false, 4, 0.5, false],
      [false, 10, 1, true, 1],
      [false, 10, 0.5, false, 1],
    ]) {
      const angle = (-sign * degrees * Math.PI) / 180
      const { player, traffic, other, yaw } = stalledAtCar(headOn, angle, -sign * offset)
      const stalled = player.yaw
      assert.ok(player.speed < 0.5 && (stalled - yaw) * sign < -0.05)
      const drive = { ...gas, steer: sign * lock, boost }
      for (let i = 0; i < (lock === 1 ? 3 : 4) / dt && distance(player, other) < 5; i++) {
        const speed = player.speed
        player.step(dt, drive)
        confine(player)
        assert.ok(traffic.step(dt, player) < 0.5 && other.speed < 0.1)
        assert.ok(player.speed - speed < 15.1 * dt)
        assert.ok((player.yaw - stalled) * sign > -0.05)
      }
      assert.ok(distance(player, other) >= 5 && (player.yaw - stalled) * sign > 1)
      if (!headOn) {
        for (let i = 0; i < 2 / dt; i++) {
          player.step(dt, { ...drive, steer: 0 })
          assert.equal(confine(player), 0)
          assert.ok(traffic.step(dt, player) < 0.5)
        }
        assert.ok(Math.abs(angleDiff(player.yaw, sign < 0 ? 0 : Math.PI)) < 0.12)
      }
    }
})

test('a boosted turn around the end of a door stays clear of oncoming traffic', () => {
  for (const sign of [-1, 1]) {
    const { player, traffic, other } = stalledAtCar(false, (-sign * 7 * Math.PI) / 180, 1.5 * sign)
    const start = player.yaw
    const drive = { ...gas, boost: true }
    // Clearing the end of a door takes less rotation than a square hit.
    for (let i = 0; i < 3 / dt && distance(player, other) < 5; i++) {
      player.step(dt, { ...drive, steer: sign * 0.5 })
      assert.equal(confine(player), 0)
      assert.ok(traffic.step(dt, player) < 0.5)
      assert.ok((player.yaw - start) * sign > -0.05)
    }
    assert.ok(distance(player, other) >= 5)
    for (let i = 0; i < 2 / dt; i++) {
      player.step(dt, drive)
      assert.equal(confine(player), 0)
      assert.ok(traffic.step(dt, player) < 0.5)
      assert.ok(player.x < 0)
    }
    assert.ok(Math.abs(angleDiff(player.yaw, sign < 0 ? 0 : Math.PI)) < 0.12)
  }
})

test('partial steering regains authority after rounding the end of a stopped car', () => {
  for (const sign of [-1, 1])
    for (const steer of [-0.345, 0.345]) {
      const { player, traffic, other } = stalledAtCar(false, (-sign * 7 * Math.PI) / 180, 1.5 * sign)
      const step = (turn) => {
        player.step(dt, { ...gas, steer: turn })
        assert.equal(confine(player), 0)
        assert.ok(traffic.step(dt, player) < 0.5)
      }
      for (let i = 0; i < 3 / dt && distance(player, other) < 5; i++) step(sign)
      assert.ok(distance(player, other) >= 5)
      for (let i = 0; i < 1.2 / dt; i++) step(0)
      const start = player.yaw
      assert.ok(player.forwardSpeed > 15 && Math.abs(angleDiff(start, sign < 0 ? 0 : Math.PI)) < 0.1)

      // A half-stick lane correction should turn both ways at normal road speed.
      for (let i = 0; i < 0.8 / dt; i++) step(steer)
      assert.ok(Math.sign(steer) * (player.yaw - start) > 0.16)
      assert.ok(Math.sign(steer) * player.steer > 0.04)
    }
})

test('a release or correction after passing a stopped car unwinds along the street', () => {
  for (const boost of [false, true])
    for (const [headOn, steer] of [
      [true, -1],
      [true, 1],
      [false, -1],
      [false, 1],
    ]) {
      const { player, traffic, other } = stalledAtCar(headOn)
      const drive = { ...gas, steer, boost, throttle: boost ? 0 : 1 }
      // There is a single free lane on the left. Start straightening as the
      // nose clears the car on that side, and test a later release elsewhere.
      const narrow = headOn && steer === 1
      const clear = () => (narrow ? other.x - player.x >= 4.1 : distance(player, other) >= 5)
      for (let i = 0; i < 3 / dt && !clear(); i++) {
        player.step(dt, drive)
        assert.equal(confine(player), 0)
        traffic.step(dt, player)
      }
      assert.ok(clear())
      for (let i = 0; i < 2 / dt; i++) {
        const correction = narrow && i < 0.25 / dt ? -0.75 : 0
        player.step(dt, { ...drive, steer: correction })
        assert.equal(confine(player), 0)
        assert.ok(traffic.step(dt, player) < 0.5)
      }
      const direction = headOn || steer === 1 ? Math.PI : 0
      assert.ok(player.forwardSpeed > 10 && Math.abs(angleDiff(player.yaw, direction)) < 0.12)
    }
})

function passBesideCurb(steer, drive, degrees = 0, delay = 0) {
  const { player, traffic, other } = stalledAtCar(true, (degrees * Math.PI) / 180)
  const step = (turn) => {
    player.step(dt, { ...drive, steer: turn })
    assert.equal(confine(player), 0)
    assert.ok(traffic.step(dt, player) < 0.5)
  }
  const timeout = drive.boost || drive.throttle === 1 ? 3.5 : 4.5
  for (let i = 0; i < timeout / dt && distance(player, other) < 5; i++) step(steer)
  assert.ok(distance(player, other) >= 5 && other.x - player.x > 4.5)
  for (let i = 0; i < delay / dt; i++) step(steer)
  for (let i = 0; i < 2 / dt; i++) step(0)
  assert.ok(Math.abs(angleDiff(player.yaw, Math.PI)) < 0.12)
  return player.forwardSpeed
}

test('centering the wheel after a tight pass avoids a second impact with the curb', () => {
  for (const boost of [false, true])
    for (const steer of [0.5, 1]) {
      const drive = { ...gas, boost, throttle: boost ? 0 : 1 }
      assert.ok(passBesideCurb(steer, drive) > 12)
    }
})

test('a tight pass leaves reaction time after a square or angled hit', () => {
  for (const degrees of [-7, 0, 7])
    for (const steer of [0.5, 0.75, 1])
      for (const drive of [gas, { ...gas, throttle: 0.65 }, { ...gas, throttle: 0, boost: true }]) {
        // Allow a quarter second to react, plus one frame on a 20 Hz display.
        for (const delay of [0.1, 0.25, 0.3]) assert.ok(passBesideCurb(steer, drive, degrees, delay) > 10)
      }
})

test('a small change in bumper overlap cannot turn a tight pass into a curb strike', () => {
  for (const offset of [-0.22, -0.21, -0.209, -0.208, -0.2]) {
    const { player, traffic, other } = stalledAtCar(true, (7 * Math.PI) / 180, offset)
    assert.ok(player.speed < 1)
    // The normal rolls around the end of the stopped bumper as we pull away.
    const turn = { ...gas, steer: 1 }
    for (let i = 0; i < 2.5 / dt && distance(player, other) < 5; i++) {
      player.step(dt, turn)
      assert.equal(confine(player), 0)
      assert.ok(traffic.step(dt, player) < 0.5)
    }
    assert.ok(other.x - player.x > 4.5)
    for (let i = 0; i < 2 / dt; i++) {
      player.step(dt, gas)
      assert.equal(confine(player), 0)
      assert.ok(traffic.step(dt, player) < 0.5)
    }
    assert.ok(player.forwardSpeed > 12 && Math.abs(angleDiff(player.yaw, Math.PI)) < 0.12)
  }
})

test('brake taps after clearing stopped traffic keep the car on the street', () => {
  for (const headOn of [false, true])
    for (const [brake, seconds] of [
      [0.051, 0.05],
      [1, 0.4],
    ]) {
      const { player, traffic, other } = stalledAtCar(headOn)
      const drive = { ...gas, steer: -1, brake: 0.051 }
      for (let i = 0; i < 3 / dt && distance(player, other) < 5; i++) {
        player.step(dt, drive)
        assert.equal(confine(player), 0)
        assert.ok(traffic.step(dt, player) < 0.5)
      }
      assert.ok(distance(player, other) >= 5)
      const slow = { ...gas, throttle: 0, brake }
      for (let i = 0; i < 3 / dt; i++) {
        player.step(dt, i < seconds / dt ? slow : gas)
        assert.equal(confine(player), 0)
        assert.ok(traffic.step(dt, player) < 0.5)
      }
      assert.ok(player.forwardSpeed > 10 && Math.abs(angleDiff(player.yaw, headOn ? Math.PI : 0)) < 0.12)
    }
})

test('holding the wheel into a curb after passing stopped traffic keeps the car rolling', () => {
  for (const [headOn, steer] of [
    [false, -1],
    [false, 1],
    [true, 1],
  ]) {
    const { player, traffic, other } = stalledAtCar(headOn)
    // Keep the exit lane clear for the countersteer seven seconds later.
    traffic.cars.splice(0, traffic.cars.length, other)
    const drive = { ...gas, steer }
    let curb = false,
      slow = 0
    for (let i = 0; i < 7 / dt; i++) {
      player.step(dt, drive)
      if (confine(player) > 0) curb = true
      traffic.step(dt, player)
      if (!curb) continue
      slow = player.speed < 2 ? slow + dt : 0
      assert.ok(slow < 1.8)
      if (i * dt >= 5) {
        assert.ok(player.speed > 3)
        assert.ok(Math.abs(player.yawRate) < 0.6)
      }
    }
    assert.ok(curb)
    const turnAway = { ...gas, steer: -steer }
    for (let i = 0; i < 1.25 / dt; i++) {
      player.step(dt, turnAway)
      confine(player)
      traffic.step(dt, player)
    }
    assert.ok(player.x > -7 && player.speed > 5)
  }
})

test('a rear-end collision transfers momentum and both cars keep rolling', () => {
  const { player, traffic, other: lead } = openingLane()
  const speed = lead.speed
  player.reset(lead.x, lead.z + 4.4, 0)
  player.vz = -28
  const impact = traffic.step(dt, player)
  assert.ok(Math.abs(impact - (28 - speed)) < 1e-6)
  assert.ok(player.forwardSpeed > speed + 4 && lead.speed > player.forwardSpeed)
  assert.ok(Math.abs(player.forwardSpeed + lead.speed - 28 - speed) < 1e-6)
  assert.equal(player.yawRate, 0)
})

test('cross traffic pushes the side it struck and slows down to let the player recover', () => {
  const { player, traffic, other } = openingLane()
  player.reset(other.x - 1, other.z - 3.1, Math.PI / 2)
  const speed = other.speed
  assert.ok(traffic.step(dt, player) > 10)
  assert.ok(player.vz < -4 && player.yawRate < 0 && player.yawRate > -1)
  assert.ok(other.speed < speed && other.wait > 0 && other.braking)
})

test('a door brush stays smooth at different offsets and separating traffic is left alone', () => {
  const { player, traffic, other } = openingLane()
  for (const offset of [-2, -0.61, 0, 0.5, 1.7]) {
    player.reset(other.x + 2.06, other.z + offset, 0)
    player.vx = -1.2
    player.vz = -28
    const impact = traffic.step(dt, player)
    assert.ok(Math.abs(impact - 1.2) < 1e-6)
    assert.ok(player.x - other.x > 2.08 && player.vx >= 0 && player.vz < -27.5)
    assert.ok(other.speed > 12 && !other.wait)
    assert.equal(traffic.honk, null)
  }
  player.reset(other.x + 2.06, other.z, 0)
  player.vx = 1
  assert.equal(traffic.step(dt, player), 0)
  assert.equal(player.vx, 1)
  assert.equal(other.wait, 0)
})

test('resetting into occupied pavement separates both cars without launching either one', () => {
  const { player, traffic, other } = openingLane()
  player.reset(other.x, other.z, Math.PI / 2)
  assert.equal(traffic.step(dt, player), 0)
  assert.equal(player.speed, 0)
  assert.ok(Math.abs(other.x - player.x) > 3.4 && other.speed <= other.cruise)
  assert.equal(confine(player), 0)
})

test('traffic leaves room for a coupe against the rail and eases back into its lane', () => {
  const player = new Car(),
    traffic = new Traffic()
  const other = traffic.cars.find((c) => Math.abs(c.x - 7.45) < 0.05 && c.z < 0 && c.z > -100)
  assert.ok(other)
  const lane = other.x
  player.reset(9.3, other.z, 0.13)
  player.vz = -16
  traffic.step(dt, player)
  const reach = 1.32 * Math.sin(player.yaw)
  assert.ok(player.x + reach <= 9.56 && player.x - reach - other.x >= 2.08)
  assert.ok(other.x < lane - 0.2 && other.x > lane - 0.71)
  player.reset(SPAWN.x, SPAWN.z, SPAWN.yaw)
  for (let i = 0; i < 120; i++) traffic.step(dt, player)
  assert.ok(Math.abs(other.x - lane) < 0.05)
})

test('turn signals anticipate both turn directions and cancel on straights', () => {
  const fleet = new Traffic().cars
  const samples = new Set()
  for (const car of fleet) {
    const { stations, scale } = car.lane
    for (let j = 0; j < stations.length; j += 9) {
      car.s = (j + 0.2) / scale
      car.yaw = stations[j].yaw
      const turn = car.indicator
      const before = stations[Math.floor((car.s + 26) * scale) % stations.length]
      const bend = angleDiff(before.yaw, car.yaw)
      if (Math.abs(bend) < 0.12) assert.equal(turn, 0)
      if (Math.abs(bend) > 0.6) assert.equal(turn, Math.sign(bend))
      samples.add(turn)
    }
  }
  assert.deepEqual(samples, new Set([-1, 0, 1]))
})

test('a direct hit from cross traffic pushes a stationary car sideways without launching it', () => {
  const coast = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }
  for (const offset of [-0.1, 0, 0.1]) {
    const { player, traffic, other } = openingLane()
    player.reset(other.x + offset, other.z - 3.1, Math.PI / 2)
    const start = { x: player.x, z: player.z }
    assert.ok(traffic.step(dt, player) > 10)
    assert.ok(player.vz < -4)
    for (let i = 0; i < 1.5 / dt; i++) {
      player.step(dt, coast)
      traffic.step(dt, player)
    }
    assert.ok(player.z < start.z - 1 && player.z > start.z - 3)
    assert.ok(Math.abs(player.x - start.x) < 0.3)
    assert.ok(player.speed < 0.1)
  }
})
