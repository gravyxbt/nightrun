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

test('turn signals anticipate both turn directions and cancel on straights', () => {
  const fleet = new Traffic().cars
  const samples = new Set()
  for (const car of fleet) {
    const {stations,scale} = car.lane
    for(let j=0;j<stations.length;j+=9){
      car.s=(j+.2)/scale
      car.yaw=stations[j].yaw
      const turn=car.indicator
      const before=stations[Math.floor((car.s+26)*scale)%stations.length]
      const bend=angleDiff(before.yaw,car.yaw)
      if(Math.abs(bend)<.12) assert.equal(turn,0)
      if(Math.abs(bend)>.6)assert.equal(turn,Math.sign(bend))
      samples.add(turn)
    }
  }
  assert.deepEqual(samples,new Set([-1,0,1]))
})
