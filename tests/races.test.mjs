import test from 'node:test'
import assert from 'node:assert/strict'
import { Race, races } from '../src/races.ts'
import { Car } from '../src/physics.ts'
import {
  Path,
  angleDiff,
  clamp,
  confine,
  direction,
  distance,
  forward,
  heading,
  plus,
  right,
} from '../src/world.ts'

test('each event has a continuous line with ordered gates and a marked finish', () => {
  assert.deepEqual(races[0].start, { x: -2.6, z: -75, yaw: 0 })
  assert.equal(new Set(races.map((r) => r.name)).size, 3)
  for (const route of races) {
    const path = new Path(route.points)
    assert.equal(distance(route.start, path.at(0)), 0)
    let last = 0
    for (const gate of route.gates) {
      assert.ok(gate.at - last >= 100 && gate.at - last <= 200)
      assert.ok(distance(gate, path.at(gate.at)) < 0.01)
      assert.ok(Math.abs(angleDiff(gate.yaw, path.at(gate.at).yaw)) < 0.1)
      last = gate.at
    }
    assert.ok(Math.abs(route.length - last) < 0.01)
  }
})

test('the countdown holds the grid and a missed or reversed gate does not count', () => {
  const race = new Race(races[0])
  const start = race.resetPoint()
  const grid = race.rivals.map((v) => ({ x: v.x, z: v.z }))
  const car = new Car()
  car.reset(start.x, start.z, start.yaw)
  for (let i = 0; i < 360; i++) race.step(1 / 120, car)
  assert.equal(race.time, 0)
  assert.equal(race.next, 0)
  assert.ok(race.rivals.every((v, i) => !v.speed && !distance(v, grid[i])))
  race.step(5, car)
  assert.equal(race.place, 3)

  const gate = race.route.gates[0],
    dir = forward(gate.yaw)
  function cross(offset, s) {
    Object.assign(car, plus(plus(gate, right(dir), offset), dir, s))
    race.step(1 / 30, car)
  }
  cross(18, -1)
  cross(18, 1)
  cross(0, 1)
  cross(0, -1)
  assert.equal(race.next, 0)
  assert.deepEqual(race.resetPoint(), start)
  cross(0, 1)
  assert.equal(race.next, 1)
  assert.ok(distance(race.resetPoint(), gate) <= 3.01)
})

test('both rivals stay between barriers and their timing is independent of frame rate', () => {
  const probe = new Car()
  for (const route of races) {
    const race = new Race(route),
      fastForward = new Race(route)
    const parked = route.start
    race.step(3, parked)
    const seconds = Math.ceil(Math.max(...race.rivals.map((v) => v.finishTime))) + 3
    for (let i = 0; i < seconds * 30; i++) {
      race.step(1 / 30, parked)
      for (const v of race.rivals) {
        probe.reset(v.x, v.z, v.yaw)
        confine(probe)
        assert.ok(distance(probe, v) < 0.001)
        assert.ok(v.speed >= 0 && v.speed < 90)
      }
    }
    fastForward.step(3 + seconds, parked)
    race.rivals.forEach((v, i) => {
      assert.ok(distance(v, fastForward.rivals[i]) < 1e-5)
      assert.ok(Math.abs(v.progress - route.length) < 0.01)
    })
    assert.equal(race.place, 3)
    assert.equal(race.finished, false)
    for (const gate of route.gates) {
      const dir = forward(gate.yaw)
      race.step(0.05, plus(gate, dir, -1))
      race.step(0.05, plus(gate, dir, 1))
    }
    assert.equal(race.finished, true)
    assert.equal(race.place, 3)
    const result = race.time
    race.step(30, parked)
    assert.equal(race.time, result)
  }
})

// A pursuit controller exercises the actual car, track and barrier geometry.
// Its speed plan targets modest lateral acceleration and leaves braking room.
function drive(route) {
  const path = new Path(route.points)
  const limits = []
  for (let s = 0; s < path.length + 4; s += 3) {
    const a = path.at(s - 8),
      b = path.at(s),
      c = path.at(s + 8)
    const turn = angleDiff(heading(direction(a, b)), heading(direction(b, c)))
    limits.push(Math.min(77, Math.sqrt((10 * 8) / Math.max(0.0001, Math.abs(turn)))))
  }
  for (let i = limits.length - 2; i >= 0; i--) {
    limits[i] = Math.min(limits[i], Math.sqrt(limits[i + 1] ** 2 + 2 * 9 * 3))
  }

  const car = new Car(),
    race = new Race(route)
  car.reset(route.start.x, route.start.z, route.start.yaw)
  race.step(3, car)
  const dt = 1 / 120
  let progress = 0
  while (!race.finished && race.time < 200) {
    let best = distance(car, path.at(progress)),
      nearest = progress
    for (let d = -1; d <= 1; d += 0.2) {
      const err = distance(car, path.at(progress + d))
      if (err < best) {
        best = err
        nearest = progress + d
      }
    }
    progress = clamp(nearest, 0, path.length)
    const look = progress + 6 + car.speed * 0.45
    const target = path.at(look)
    const aim = plus(target, forward(target.yaw), Math.max(0, look - path.length))
    const angle = angleDiff(heading(direction(car, aim)), car.yaw)
    const error = (limits[Math.floor((progress + 3) / 3)] ?? 72) - car.speed
    car.step(dt, {
      throttle: clamp(error * 3 + 0.2),
      brake: clamp(-error * 1.2),
      steer: clamp(angle * 4.8 - car.yawRate * 0.15, -1, 1),
      handbrake: false,
      boost: false,
    })
    assert.equal(confine(car), 0)
    race.step(dt, car)
  }
  return race
}

for (const route of races) {
  test(route.name + ' is winnable with the player physics and no nitrous', () => {
    const race = drive(route)
    assert.ok(race.finished)
    assert.equal(race.next, route.gates.length)
    assert.equal(race.place, 1)
    assert.ok(race.rivals[0].finishTime < race.time * 1.25)
  })
}
