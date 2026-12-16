import assert from 'node:assert/strict'
import test from 'node:test'
import { Car } from '../src/physics.ts'

const dt = 1 / 120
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
})

test('braking to rest, then reverse and forward again', () => {
  const car = rolling(100)
  const stop = { ...coast, brake: 1 }
  run(car, 1.95, stop)
  assert.ok(car.z < -24 && car.z > -28)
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
