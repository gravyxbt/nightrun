import type { Car } from './physics.ts'
import {
  Path,
  SPAWN,
  along,
  angleDiff,
  clamp,
  coastId,
  direction,
  distance,
  heading,
  id,
  inset,
  lerp,
  plus,
  rng,
  type Point,
} from './world.ts'

const PAINTS = [0xf1f2f4, 0x8694aa, 0x242736, 0xd93947, 0xfbaf35, 0x2a506c, 0xc2c7cf, 0x4963aa]
const LOOK = 34 // sample every two metres, up to 66 m ahead
const STOP_GAP = 6
const BRAKE = 4.6

/** Closed route through the street graph, with every lane on the left. */
function rectangle(x0: number, y0: number, x1: number, y1: number) {
  const route: string[] = []
  for (let x = x0; x < x1; x++) route.push(id(x, y0))
  for (let y = y0; y < y1; y++) route.push(id(x1, y))
  for (let x = x1; x > x0; x--) route.push(id(x, y1))
  for (let y = y1; y > y0; y--) route.push(id(x0, y))
  return route
}

interface Station extends Point {
  yaw: number
  limit: number
}

/** Bake the centerline, tangent and braking profile at one-metre intervals. */
class Lane {
  stations: Station[]
  length: number
  scale: number
  adjacent: number

  constructor(ids: string[], inner: boolean) {
    this.adjacent = inner ? -4.85 : 4.85
    const road = along([...ids, ids[0]]).slice(0, -1)
    const lane = inset(road, inner ? -2.6 : -7.45)
    const points: Point[] = []
    lane.forEach((b, i) => {
      const a = lane[(i + lane.length - 1) % lane.length],
        c = lane[(i + 1) % lane.length]
      const cut = Math.min(inner ? 17 : 9, distance(a, b) * 0.44, distance(b, c) * 0.44)
      const p = plus(b, direction(b, a), cut),
        q = plus(b, direction(b, c), cut)
      for (let k = 0; k <= 14; k++) {
        const t = k / 14
        points.push(lerp(lerp(p, b, t), lerp(b, q, t), t))
      }
    })
    const path = new Path([...points, points[0]])
    this.length = path.length
    const n = Math.ceil(path.length)
    this.scale = n / path.length
    const s = (this.stations = Array.from({ length: n }, (_, i) => ({
      ...path.at(i / this.scale),
      limit: 32,
    })))
    for (let i = 0; i < n; i++) {
      s[i].yaw = heading(direction(s[(i + n - 1) % n], s[(i + 1) % n]))
    }
    for (let i = 0; i < n; i++) {
      const bend = Math.abs(angleDiff(s[(i + 2) % n].yaw, s[(i + n - 2) % n].yaw)) * 0.25
      s[i].limit = Math.sqrt(4.25 / Math.max(0.004, bend))
    }
    // Propagate lower limits backwards so drivers ease off before each corner.
    for (let i = n + 100; i >= 0; i--) {
      const next = s[(i + 1) % n]
      s[i % n].limit = Math.min(s[i % n].limit, Math.sqrt(next.limit ** 2 + 6.4))
    }
  }

  nearest(p: Point) {
    let best = Infinity,
      near = 0
    this.stations.forEach((q, i) => {
      const d = distance(p, q)
      if (d < best) {
        best = d
        near = i
      }
    })
    return near / this.scale
  }
}

export class TrafficCar {
  x = 0
  z = 0
  yaw = 0
  speed = 0
  braking = false
  wait = 0
  safeSpeed = 32
  readonly track = new Float32Array(LOOK * 2)
  readonly yieldsTo = new Set<TrafficCar>()
  readonly lane: Lane
  s: number
  readonly cruise: number
  readonly color: number
  readonly kind: 0 | 1 | 2
  private pass = Infinity

  constructor(lane: Lane, s: number, cruise: number, color: number, kind: 0 | 1 | 2) {
    this.lane = lane
    this.s = s
    this.cruise = cruise
    this.color = color
    this.kind = kind
    this.advance(0)
    this.speed = this.target()
  }

  // Telegraph upcoming turns to the player. Sample the planned lane so a
  // parked or braking vehicle keeps signalling at a junction.
  get indicator() {
    if (this.pass < 62 && this.pass > 12) return Math.sign(this.lane.adjacent)
    if (this.pass <= 0 && this.pass > -46) return -Math.sign(this.lane.adjacent)
    const {stations,scale}=this.lane
    const ahead=stations[Math.floor((this.s + 26)*scale)%stations.length]
    const delta=angleDiff(ahead.yaw,this.yaw)
    return Math.abs(delta)>.29 ? Math.sign(delta):0
  }

  target() {
    const station = this.lane.stations[Math.floor(this.s * this.lane.scale)]
    return this.wait > 0 ? 0 : Math.min(this.cruise, station.limit, this.safeSpeed)
  }

  // Smooth lane change around a parked vehicle on straight sections. Keep the
  // same manoeuvre if the parked driver starts moving during the pass.
  private offset(ahead: number) {
    const t = clamp((48 - Math.abs(this.pass - ahead)) / 36)
    return this.lane.adjacent * t * t * (3 - 2 * t)
  }

  advance(dt: number) {
    this.wait = Math.max(0, this.wait - dt)
    const target = this.target()
    this.braking = this.wait > 0 || target + 0.12 < this.speed
    this.speed += clamp(target - this.speed, -8 * dt, 2.45 * dt)
    this.pass -= this.speed * dt
    if (this.pass < -48) this.pass = Infinity
    this.s = (this.s + this.speed * dt) % this.lane.length
    const i = this.s * this.lane.scale,
      j = Math.floor(i),
      f = i - j
    const a = this.lane.stations[j],
      b = this.lane.stations[(j + 1) % this.lane.stations.length]
    this.x = a.x + (b.x - a.x) * f
    this.z = a.z + (b.z - a.z) * f
    let yaw = a.yaw + angleDiff(b.yaw, a.yaw) * f
    if (this.pass < 48) {
      this.x += this.offset(0) * Math.cos(yaw)
      this.z += this.offset(0) * Math.sin(yaw)
      yaw += Math.atan((this.offset(1) - this.offset(-1)) * 0.5)
    }
    this.yaw += angleDiff(yaw, this.yaw)
  }

  plan(player: Car) {
    this.safeSpeed = this.cruise
    const lane = this.lane
    const parked = player.speed < 1.5
    if (
      parked &&
      this.pass === Infinity &&
      Math.abs(player.x - this.x) < 70 &&
      Math.abs(player.z - this.z) < 70
    ) {
      for (let i = 26; i < LOOK; i++) {
        const station = lane.stations[Math.round((this.s + 2 * i) * lane.scale) % lane.stations.length]
        if (distance(station, player) > 1.75) continue
        const end = lane.stations[Math.round((this.s + 2 * i + 48) * lane.scale) % lane.stations.length]
        if (
          Math.abs(angleDiff(station.yaw, this.yaw)) < 0.17 &&
          Math.abs(angleDiff(end.yaw, station.yaw)) < 0.17
        ) {
          this.pass = 2 * i
        }
        break
      }
    }
    for (let i = 0; i < LOOK; i++) {
      const station = lane.stations[Math.round((this.s + 2 * i) * lane.scale) % lane.stations.length]
      const shift = this.pass === Infinity ? 0 : this.offset(2 * i)
      const x = (this.track[2 * i] = station.x + (shift && shift * Math.cos(station.yaw)))
      const z = (this.track[2 * i + 1] = station.z + (shift && shift * Math.sin(station.yaw)))
      const dx = x - player.x,
        dz = z - player.z
      if (dx * dx + dz * dz < 9) {
        // A stationary player needs space behind the car for the chase camera.
        this.yieldAt(2 * i - (parked ? 9 : 0))
      }
    }
  }

  yieldAt(metres: number) {
    const speed = Math.sqrt(2 * BRAKE * Math.max(0, metres - STOP_GAP - 0.16 * this.speed))
    this.safeSpeed = Math.min(this.safeSpeed, speed)
  }
}

// Inspect upcoming paths, including curved turns. Whichever car is closer to
// the first shared piece of pavement proceeds. Array order breaks a tie.
function giveWay(a: TrafficCar, b: TrafficCar) {
  const span = LOOK * 4
  if (Math.abs(a.x - b.x) > span || Math.abs(a.z - b.z) > span) return
  let best = LOOK * 2
  let first = 0,
    second = 0
  for (let i = 0; i < LOOK && i < best; i++) {
    for (let j = 0; j < LOOK && j + i < best; j++) {
      const dx = a.track[2 * i] - b.track[2 * j]
      if (Math.abs(dx) > 4) continue
      const dz = a.track[2 * i + 1] - b.track[2 * j + 1]
      if (dx * dx + dz * dz < 16) {
        best = i + j
        first = i
        second = j
      }
    }
  }
  if (best === LOOK * 2) {
    a.yieldsTo.delete(b)
    b.yieldsTo.delete(a)
    return
  }
  // Keep the priority decision through the entire crossing. Otherwise two
  // nearly simultaneous arrivals can alternate braking on successive frames.
  if (a.yieldsTo.has(b) || (!b.yieldsTo.has(a) && first > second)) {
    a.yieldsTo.add(b)
    a.yieldAt(2 * first)
  } else {
    b.yieldsTo.add(a)
    b.yieldAt(2 * second)
  }
}

/** Closest of the two vehicles' capsule samples, with a moving rear contact. */
function contact(player: Car, other: TrafficCar, dx: number, dz: number) {
  const fx = Math.sin(player.yaw),
    fz = -Math.cos(player.yaw)
  const tx = Math.sin(other.yaw),
    tz = -Math.cos(other.yaw)
  let r2 = 2.08 ** 2,
    nx = 0,
    nz = 0
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const x = dx + fx * i * 1.31 - tx * j * 1.23
      const z = dz + fz * i * 1.31 - tz * j * 1.23
      const d2 = x * x + z * z
      if (d2 < r2) {
        r2 = d2
        nx = x
        nz = z
      }
    }
  }
  if (r2 === 2.08 ** 2) return 0
  const size = Math.sqrt(r2)
  if (size < 0.0001) {
    nx = -tz
    nz = tx
  } else {
    nx /= size
    nz /= size
  }
  player.x += nx * (2.081 - size)
  player.z += nz * (2.081 - size)
  const along = nx * tx + nz * tz
  const closing = Math.max(0, other.speed * along - player.vx * nx - player.vz * nz)
  if (along < -0.55) {
    // Rear contact transfers some momentum to the lead vehicle instead of
    // treating it as a stationary roadblock.
    player.vx -= other.speed * tx
    player.vz -= other.speed * tz
    player.collide(nx, nz, 0.08)
    player.vx += other.speed * tx
    player.vz += other.speed * tz
    other.speed = Math.min(other.cruise + 9, other.speed + closing * 0.45)
  } else {
    player.collide(nx, nz, 0.15)
    other.speed = 0
    other.wait = Math.max(other.wait, 0.9)
    other.braking = true
  }
  return closing
}

export class Traffic {
  readonly cars: TrafficCar[] = []
  /** Optional one-tick horn event. Value gives the stereo pan. */
  honk: number | null = null
  private nextPlan = 0
  private hornCooldown = 0

  constructor() {
    const random = rng(0x5ad58b)
    const add = (route: string[], count: number, anchors?: [number, number], coast = false) => {
      for (const inner of [true, false]) {
        const lane = new Lane(inner ? route : [...route].reverse(), inner)
        const spacing = lane.length / count
        const origin = anchors ? lane.nearest({ x: 0, z: anchors[inner ? 0 : 1] }) : random() * spacing
        for (let i = 0; i < count; i++) {
          let s = (origin + i * spacing) % lane.length
          const cruise = (coast ? 19 : 12) + random() * (coast ? 8 : 5)
          const paint = PAINTS[Math.floor(random() * PAINTS.length)]
          const car = new TrafficCar(lane, s, cruise, paint, Math.floor(random() * 3) as 0 | 1 | 2)
          for (let k = 0; k < 12; k++) {
            if (distance(car, SPAWN) > 36 && this.cars.every((other) => distance(car, other) > 20)) break
            s = (s + 47) % lane.length
            car.s = s
            car.advance(0)
            car.speed = car.target()
          }
          this.cars.push(car)
        }
      }
    }
    // Opening traffic is deliberately staggered, leaving both launch lanes clear.
    add(rectangle(4, 0, 8, 7), 11, [-135, -31])
    add(rectangle(1, 1, 4, 8), 10, [-229, 12])
    add(rectangle(0, 3, 5, 6), 7)
    add(rectangle(2, 2, 6, 4), 6)
    add(rectangle(3, 4, 7, 5), 5)
    add(
      Array.from({ length: 20 }, (_, i) => coastId(Math.floor(i / 5), i % 5)),
      10,
      undefined,
      true,
    )
  }

  step(dt: number, player: Car) {
    this.honk = null
    this.hornCooldown -= dt
    this.nextPlan -= dt
    if (this.nextPlan <= 0) {
      this.nextPlan += 0.1
      for (const car of this.cars) car.plan(player)
      for (let i = 0; i < this.cars.length; i++) {
        for (let j = i + 1; j < this.cars.length; j++) giveWay(this.cars[i], this.cars[j])
      }
    }
    let impact = 0
    for (const car of this.cars) {
      car.advance(dt)
      const dx = player.x - car.x,
        dz = player.z - car.z
      const dist2 = dx * dx + dz * dz
      if (dist2 > 110) continue
      if (dist2 < 22) impact = Math.max(impact, contact(player, car, dx, dz))
      if (this.hornCooldown <= 0) {
        const closing =
          (Math.sin(car.yaw) * car.speed - player.vx) * dx + (-Math.cos(car.yaw) * car.speed - player.vz) * dz
        const side = -dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw)
        if (impact > 5 || (closing > 145 && Math.abs(side) < 3.5)) {
          this.honk = clamp(side / 4, -1, 1)
          this.hornCooldown = 4
        }
      }
    }
    return impact
  }
}
