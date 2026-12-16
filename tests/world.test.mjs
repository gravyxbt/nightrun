import test from 'node:test'
import assert from 'node:assert/strict'
import { Car } from '../src/physics.ts'
import { Drift } from '../src/drift.ts'
import { routeTo } from '../src/navigation.ts'
import { races, Race } from '../src/races.ts'
import {
  Path,
  SPAWN,
  blocks,
  clearance,
  confine,
  distance,
  lerp,
  nearestRoad,
  nodes,
  roads,
  rng,
} from '../src/world.ts'

test('the road graph describes a connected island with no duplicate or missing faces', () => {
  assert.equal(blocks.filter((b) => b.sea).length, 1)
  assert.equal(Object.keys(nodes).length - roads.length + blocks.length, 2)
  const visited = new Set()
  const visit = (n) => {
    if (visited.has(n.id)) return
    visited.add(n.id)
    n.ways.forEach((w) => visit(nodes[w.to]))
  }
  visit(nodes['4,4'])
  assert.equal(visited.size, Object.keys(nodes).length)
  for (const { path } of roads)
    for (let i = 1; i < path.length; i++) {
      assert.equal(clearance(path[i]), 0)
      assert.ok(clearance(lerp(path[i - 1], path[i], 0.45)) < 1e-6)
    }
})

test('navigation stays on streets from every intersection to every race', () => {
  for (const r of races)
    for (const node of Object.values(nodes)) {
      const route = routeTo(node, r.start)
      assert.ok(distance(node, route[0]) < 0.01)
      assert.ok(distance(r.start, route.at(-1)) <= 2.7)
      for (let i = 1; i < route.length; i++) {
        assert.ok(clearance(lerp(route[i - 1], route[i], 0.5)) < 0.01)
      }
    }
  const straight = routeTo(SPAWN, { x: -3, z: 32 })
  assert.equal(straight.length, 2)
  assert.equal(distance(...straight), 36)
})

test('checkpoint resets stay between the barriers on all courses', () => {
  const c = new Car()
  for (const r of races) {
    const race = new Race(r)
    for (let i = 0; i < r.gates.length; i++) {
      race.next = i
      const p = race.resetPoint()
      c.reset(p.x, p.z, p.yaw)
      confine(c)
      assert.ok(distance(p, c) < 0.01)
    }
  }
})

test('a high speed head-on hit stays inside the guardrail with a valid road reset', () => {
  const c = new Car()
  c.reset(0, 65, Math.PI * 0.5)
  c.vx = 89
  let impact = 0
  for (let i = 0; i < 45; i++) {
    c.step(1 / 120, { throttle: 1, steer: 0, boost: false, brake: 0, handbrake: false })
    impact = Math.max(impact, confine(c))
    assert.ok(c.x < 8.35)
  }
  assert.ok(impact > 80)
  assert.equal(Math.abs(nearestRoad(c, c.yaw).x), 2.6)
})

test('the car can drive back into a lane after a broadside impact without resetting', () => {
  for (const side of [-1, 1]) {
    const car = new Car()
    car.reset(0, 65, 0)
    car.vx = side * 89
    let peak = 0
    for (let i = 0; i < 420; i++) {
      // Let the impact resolve, steer off the rail, then turn back down the road.
      const t = (i - 45) / 120
      const steer = t < 0 ? 0 : t < 0.7 ? -side : t < 1.5 ? 0 : t < 2 ? side : 0
      car.step(1 / 120, { throttle: +(t >= 0), steer, boost: false, brake: 0, handbrake: false })
      const hit = confine(car)
      peak = Math.max(peak, hit)
      assert.ok(Math.abs(car.x) < 9.6)
      if (t >= 0) assert.equal(hit, 0)
    }
    assert.ok(peak > 80)
    assert.ok(Math.abs(car.x * side - 2.6) < 0.8)
    assert.ok(Math.abs(car.yaw) < 0.08 && car.forwardSpeed > 20)
  }
})

test('route warnings react to speed, direction and distance to the corner', () => {
  const c = new Car(),
    r = new Race(races[0])
  c.reset(r.route.start.x, r.route.start.z, r.route.start.yaw)
  r.step(3, c)
  const path = new Path(r.route.points)
  for (let s = 0; s <= r.route.bends[0].at - 70; s += 2) {
    const p = path.at(s)
    c.reset(p.x, p.z, p.yaw)
    c.vz = -42
    r.step(1 / 30, c)
  }
  assert.equal(r.wrongWay, false)
  assert.equal(r.bend.right, true)
  assert.equal(r.brakeForTurn, true)
  c.vz = -10
  r.step(1 / 30, c)
  assert.equal(r.brakeForTurn, false)
  c.yaw += Math.PI
  r.step(1 / 30, c)
  assert.equal(r.wrongWay, true)
})

test('a straight handbrake stop earns no score, slides can be linked, and a hard hit cancels one', () => {
  const d = new Drift(),
    c = new Car()
  c.vz = -20
  c.slip = 1
  for (let i = 0; i < 120; i++) assert.equal(d.step(c, 1 / 120, 0), 0)
  assert.equal(d.points, 0)
  c.vx = 10
  for (let i = 0; i < 120; i++) d.step(c, 1 / 120, 0)
  assert.ok(d.multiplier >= 2 && d.points > 100)
  const first = d.points
  c.vx = 0
  d.step(c, 0.2, 0)
  c.vx = -10
  for (let i = 0; i < 60; i++) d.step(c, 1 / 120, 0)
  c.vx = 0
  assert.ok(d.step(c, 1, 0) > first)
  assert.equal(d.points, 0)
  c.vx = 10
  for (let i = 0; i < 120; i++) d.step(c, 1 / 120, 0)
  assert.equal(d.step(c, 1 / 120, 10), 0)
  assert.equal(d.points, 0)
})

test('sustained steering and boost never allow the player out of the street network', () => {
  const random = rng(91337)
  const c = new Car()
  for (const street of roads) {
    const p = new Path(street.path).at(15)
    c.reset(p.x, p.z, p.yaw)
    c.vx = 54 * Math.sin(c.yaw)
    c.vz = -54 * Math.cos(c.yaw)
    const steer = random() > 0.5 ? 1 : -1
    for (let i = 0; i < 240; i++) {
      c.step(1 / 120, { throttle: 1, brake: 0, steer, handbrake: i > 90, boost: true })
      confine(c)
      assert.ok(clearance(c) < 11.3, `Left road at ${c.x},${c.z}`)
    }
  }
})
