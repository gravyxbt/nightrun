import assert from 'node:assert/strict'
import test from 'node:test'
import { Drift } from '../src/drift.ts'
import { Car, PHYSICS_STEP as dt } from '../src/physics.ts'
import { Race, races } from '../src/races.ts'
import { angleDiff, confine, direction, forward, heading, HW, Path, plus, SPAWN } from '../src/world.ts'

const coast = { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }
const gas = { ...coast, throttle: 1 }
const brake = { ...coast, brake: 1 }

// Hold one set of digital controls for a duration or until a visible driving cue.
// The only corrections are the explicit key changes in each scenario.
function controls(car, afterStep) {
  return (input, goal) => {
    const done = typeof goal === 'number' ? (i) => i >= Math.round(goal / dt) : goal
    for (let i = 0; i < 30 / dt; i++) {
      if (done(i)) return
      car.step(dt, input)
      afterStep?.()
    }
    assert.fail(`Driving cue never reached: ${goal}`)
  }
}

test('opposite steering taps change one lane at city and expressway speeds', () => {
  // Open asphalt so a wall cannot mask excessive steering or straighten the car.
  for (const kmh of [80, 180, 240]) {
    for (const tap of [0.35, 0.4]) {
      const car = new Car()
      const hold = controls(car)
      hold(gas, () => car.speed * 3.6 >= kmh)
      hold({ ...gas, steer: 1 }, tap)
      hold(gas, 0.32)
      hold({ ...gas, steer: -1 }, tap)
      hold(gas, 1.2)
      const lane = HW / 2
      assert.ok(Math.abs(car.x - lane) < lane / 2, `${kmh} km/h, ${tap}s taps moved ${car.x} m`)
      assert.ok(Math.abs(car.yaw) < 0.06 && Math.abs(car.yawRate) < 0.05)
    }
  }
})

test('a two-thumb handbrake tap banks a drift through the opening junction', () => {
  for (const steer of [-1, 1]) {
    for (const tap of [0, 0.12, 0.2]) {
      const car = new Car()
      car.reset(SPAWN.x, SPAWN.z, SPAWN.yaw)
      const drift = new Drift()
      let bank = 0
      const hold = controls(car, () => {
        const hit = confine(car)
        assert.equal(hit, 0)
        bank += drift.step(car, dt, hit)
      })
      hold(gas, () => car.speed * 3.6 >= 80)
      hold(brake, () => car.speed * 3.6 <= 65)
      hold(coast, () => car.z <= 20)
      // Move the right thumb from handbrake to gas while the left holds the turn.
      hold({ ...coast, steer, handbrake: true }, tap)
      hold({ ...coast, steer }, 0.3 - tap)
      hold({ ...gas, steer }, () => steer * car.yaw >= Math.PI / 2 - 0.14)
      hold(gas, 1.5)
      assert.equal(bank > 0, tap > 0, `Steer ${steer}, ${tap}s handbrake banked ${bank}`)
      assert.ok(steer * car.x > 2 * HW && Math.abs(car.z) < HW)
      assert.ok(Math.abs(angleDiff(car.yaw, (steer * Math.PI) / 2)) < 0.16)
      assert.ok(car.forwardSpeed > 15 && Math.abs(car.yawRate) < 0.05)
    }
  }
})

test('moving one thumb from gas to nitro gives the same acceleration as holding both', () => {
  const thumb = new Car(),
    keys = new Car(),
    gasOnly = new Car()
  const slide = controls(thumb),
    hold = controls(keys),
    baseline = controls(gasOnly)
  for (const car of [thumb, keys]) controls(car)(gas, 2.8)
  slide({ ...coast, boost: true }, 3)
  hold({ ...gas, boost: true }, 3)
  baseline(gas, 5.8)
  assert.deepEqual(thumb, keys)
  assert.ok(thumb.speed > gasOnly.speed + 10)
  // Even with the tank empty, a held nitro button should keep feeding gas.
  slide({ ...coast, boost: true }, 1.5)
  assert.ok(!thumb.boosting && thumb.throttle > 0.99)
  slide({ ...brake, boost: true }, 0.1)
  assert.ok(thumb.braking && !thumb.boosting && !thumb.throttle)
})

test('Tower Rush permits a short reaction delay before braking for the first right', () => {
  for (const delay of [0.15, 0.25, 0.35]) {
    const race = new Race(races[0])
    const car = new Car()
    const { start, gates } = race.route
    car.reset(start.x, start.z, start.yaw)
    race.step(3, car)
    const hold = controls(car, () => {
      assert.equal(confine(car), 0)
      race.step(dt, car)
    })
    hold(gas, () => race.brakeForTurn)
    hold(gas, delay)
    hold(brake, () => !race.brakeForTurn)
    assert.ok(car.speed * 3.6 >= 55 && car.speed * 3.6 <= 65)
    hold(coast, () => {
      assert.equal(race.brakeForTurn, false)
      return race.bend && race.bend.at - race.travelled < 10 // HUD says “Now”
    })
    hold({ ...coast, steer: 1 }, 0.25)
    hold({ ...gas, steer: 1 }, () => car.yaw >= gates[1].yaw - 0.15)
    hold(gas, () => race.next === 2)
    assert.ok(!race.wrongWay && car.forwardSpeed > 15)
    assert.ok(Math.abs(angleDiff(car.yaw, gates[1].yaw)) < 0.16)
  }
})

test('a digital driver following the brake cues can win every race without wall contact', () => {
  // Steer towards the visible line every 150 ms. Pedals respond only to
  // the HUD, with 250 ms to start braking and 150 ms to lift off.
  for (const route of races) {
    const line = new Path(route.points)
    const race = new Race(route)
    const car = new Car()
    const { start } = route
    car.reset(start.x, start.z, start.yaw)
    race.step(3, car)
    let steer = 0,
      pedal = gas,
      react = Infinity
    for (let tick = 0; tick < 200 / dt && !race.finished; tick++) {
      if (tick % 18 === 0) {
        const ahead = race.travelled + 4 + 0.55 * car.speed
        const target = line.at(ahead)
        const aim = plus(target, forward(target.yaw), Math.max(0, ahead - line.length))
        const offset = angleDiff(heading(direction(car, aim)), car.yaw) - 0.12 * car.yawRate
        steer = Math.abs(offset) > 0.019 ? Math.sign(offset) : 0
      }
      if (tick === react) pedal = race.brakeForTurn ? brake : coast
      if (pedal === coast && (!race.bend || race.bend.at - race.travelled < 10)) pedal = gas
      car.step(dt, { ...pedal, steer })
      assert.equal(confine(car), 0, route.name)
      const warning = race.brakeForTurn
      race.step(dt, car)
      if (race.brakeForTurn !== warning) react = tick + (race.brakeForTurn ? 30 : 18)
    }
    assert.ok(race.finished, route.name)
    assert.equal(race.place, 1, route.name)
  }
})

test('waterfront guidance warns at high speed and stays quiet on a cruise', () => {
  const route = races[2]
  const line = new Path(route.points)
  // The fastest approach also needs the broad left and right before the tighter pair.
  for (const [speed, expected] of [
    [28, ''],
    [65, 'LR'],
    [75, 'LRLR'],
  ]) {
    const car = new Car()
    const race = new Race(route)
    const warnings = []
    race.step(3, route.start)
    for (let s = 0; s < 1500; s += 2) {
      const pose = line.at(s)
      car.reset(pose.x, pose.z, pose.yaw)
      car.vx = speed * Math.sin(pose.yaw)
      car.vz = -speed * Math.cos(pose.yaw)
      const wasRed = race.brakeForTurn
      race.step(2 / speed, car)
      if (race.brakeForTurn && (!wasRed || race.bend !== warnings.at(-1))) {
        assert.ok(race.bend.at - s > 65)
        warnings.push(race.bend)
      }
    }
    assert.equal(warnings.map((bend) => (bend.right ? 'R' : 'L')).join(''), expected)
  }
})

test('an early nitro braking warning stays visible beyond the usual look-ahead', () => {
  const route = races[0]
  const bend = route.bends.at(-1)
  const race = new Race(route)
  const line = new Path(route.points)
  const car = new Car()
  race.step(3, route.start)
  // Follow the racing line exactly, using the real car to accelerate and brake.
  let s = 0
  const hold = controls(car, () => {
    s += car.speed * dt
    race.step(dt, { ...line.at(s), speed: car.speed })
  })
  hold(gas, () => s >= 320)
  hold({ ...gas, boost: true }, () => race.bend === bend && race.brakeForTurn)
  assert.ok(car.speed * 3.6 > 280 && bend.at - race.travelled > 190)
  hold(gas, 0.2)
  hold(brake, () => !race.brakeForTurn)
  assert.equal(race.bend, bend)
  assert.ok(car.speed <= bend.speed && race.travelled < bend.at)
})

function followLine(route) {
  const race = new Race(route)
  const line = new Path(route.points)
  race.step(3, route.start)
  let s = 0
  function advance(to, speed) {
    while (s < to) {
      const distance = Math.min(2, to - s)
      s += distance
      race.step(distance / speed, { ...line.at(s), speed })
    }
  }

  return { race, advance }
}

test('an active braking warning keeps priority while two braking zones overlap', () => {
  const { race, advance } = followLine(races[2])
  advance(900, 75)
  assert.ok(race.brakeForTurn && race.bend.right)
  // The right is still too fast. As soon as it is safe, the left is already due.
  advance(928, 66)
  assert.ok(race.brakeForTurn && race.bend.right)
  advance(932, 63)
  assert.ok(race.brakeForTurn && !race.bend.right)
})

test('a white sweeper arrow yields to the next brake cue before the sweeper ends', () => {
  // Approach at speed, slow down, then accelerate again on the broad arc.
  // Include both a change of direction and consecutive turns of the same hand.
  for (const [route, entry, speed, warnBy] of [
    [races[2], 800, 70, 890],
    [races[1], 430, 59, 525],
    [races[1], 1760, 64, 1826],
    [races[1], 2880, 58, 2960],
    [races[1], 3230, 61, 3268],
  ]) {
    const [arc, next] = route.bends.filter((bend) => bend.at >= entry)
    const { race, advance } = followLine(route)
    advance(entry - 100, 28)
    advance(entry - 15, arc.speed + 8)
    assert.equal(race.bend, arc)
    assert.ok(race.brakeForTurn)
    advance(entry + 4, arc.speed - 1)
    advance(warnBy - 8, speed)
    assert.equal(race.bend, arc)
    assert.ok(!race.brakeForTurn)
    advance(warnBy, speed)
    assert.equal(race.bend, next, `${route.name} at ${warnBy} m`)
    assert.ok(race.brakeForTurn)

    // Firm braking must neither drop the warning early nor restore the old arrow.
    advance(warnBy + 1, next.speed + 1)
    assert.ok(race.brakeForTurn)
    advance(warnBy + 2, next.speed - 1)
    assert.equal(race.bend, next)
    assert.ok(!race.brakeForTurn)
  }
})

test('Bayshore keeps turn direction through a sweeper independently of braking', () => {
  const route = races[2]
  const [first, arc] = route.bends.filter((bend) => bend.speed < 50)
  const { race, advance } = followLine(route)

  // Braking for the short left, don't ask for a second tap at turn-in.
  advance(first.at - 75, 65)
  assert.ok(race.brakeForTurn)
  advance(first.at - 15, first.speed - 1)
  advance(first.at - 8, first.speed + 3.5)
  assert.ok(!race.brakeForTurn)

  // Cruise through the left, then see the right while it is still ahead.
  advance(first.end - 1, 28)
  assert.equal(race.bend, first)
  advance(first.end + 8, 28)
  assert.equal(race.bend, arc)
  advance(arc.at, 60)
  assert.ok(race.brakeForTurn)
  advance(arc.at + 15, arc.speed - 1)
  assert.equal(race.bend, arc)
  assert.ok(!race.brakeForTurn)

  // A small speed increase is fine. A larger one still needs a useful warning.
  advance(arc.at + 40, arc.speed + 3.5)
  assert.ok(!race.brakeForTurn)
  advance(arc.at + 70, arc.speed + 8)
  assert.ok(race.brakeForTurn)
  advance(arc.end - 30, arc.speed - 1)
  assert.ok(!race.brakeForTurn)
  advance(arc.end - 5, arc.speed + 8)
  assert.equal(race.bend, arc)
  assert.ok(!race.brakeForTurn)
  advance(arc.end + 8, arc.speed + 8)
  assert.notEqual(race.bend, arc)
})

test('a clean drift banks precisely the score shown, including at the eligibility boundary', () => {
  const car = new Car()
  car.vz = -18
  for (const ticks of [30, 31, 32, 33, 100]) {
    const drift = new Drift()
    car.vx = 6
    for (let i = 0; i < ticks; i++) drift.step(car, dt, 0)
    const shown = drift.score
    assert.equal(shown > 0, ticks >= 32)
    car.vx = 0
    drift.step(car, 0.8, 0)
    assert.equal(drift.score, shown)
    assert.equal(drift.step(car, 0.1, 0), shown)
    assert.equal(drift.score, 0)
  }
})

test('a wall rebound cannot score or recharge like a drift, then normal scoring resumes', () => {
  const car = new Car()
  car.reset(SPAWN.x, SPAWN.z, SPAWN.yaw)
  car.boost = 0.1
  const drift = new Drift()
  let impact = 0,
    points = 0
  const hold = controls(car, () => {
    const hit = confine(car)
    impact = Math.max(impact, hit)
    points += drift.step(car, dt, hit)
  })
  hold(gas, 1)
  hold({ ...gas, steer: 1 }, 0.625)
  hold(gas, 2.875)
  assert.ok(impact > 10)
  assert.equal(points + drift.points, 0)
  assert.ok(Math.abs(car.boost - (0.1 + 4.5 * 0.045)) < 1e-6)
  hold({ ...gas, steer: -1, handbrake: true }, 0.5)
  assert.ok(drift.points > 0)
})
