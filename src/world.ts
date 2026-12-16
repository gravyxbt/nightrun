// Flat city road graph. All distances in metres. +X is east and -Z is north.
export interface Point {
  x: number
  z: number
}
export interface Street {
  from: string
  to: string
  path: Point[]
  coast: boolean
}
export interface Junction extends Point {
  id: string
  ways: Street[]
}
export const HW = 10.4
export const SPAWN = { x: -2.6, z: 68, yaw: 0 }
export const TAU = Math.PI * 2
export const clamp = (v: number, l = 0, h = 1) => Math.max(l, Math.min(v, h))
export const point = (x: number, z: number): Point => ({ x, z })
export const plus = (a: Point, b: Point, k = 1) => point(a.x + b.x * k, a.z + b.z * k)
export const lerp = (a: Point, b: Point, k: number) => point(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k)
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
export function direction(a: Point, b: Point) {
  const d = distance(a, b) || 1
  return point((b.x - a.x) / d, (b.z - a.z) / d)
}
export const right = (a: Point) => point(-a.z, a.x)
export const heading = (v: Point) => Math.atan2(v.x, -v.z)
export const forward = (angle: number) => point(Math.sin(angle), -Math.cos(angle))
export const dot = (a: Point, b: Point) => a.x * b.x + a.z * b.z
export const angleDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))
export function rng(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
export const nodes: Record<string, Junction> = {}
export const roads: Street[] = []
export const id = (i: number, j: number) => i + ',' + j
function node(id: string, p: Point) {
  nodes[id] = { id, ...p, ways: [] }
}
function connect(from: string, to: string, via: Point[] = [], coast = false) {
  const path = [nodes[from], ...via, nodes[to]]
  const street = { from, to, path, coast }
  nodes[from].ways.push(street)
  nodes[to].ways.push({ from: to, to: from, path: [...path].reverse(), coast })
  roads.push(street)
}
const axis = [-740, -559, -380, -184, 0, 188, 370, 552, 740]
for (let i = 0; i < 9; i++)
  for (let j = 0; j < 9; j++) {
    const x = axis[i],
      z = axis[j]
    const dx = clamp((Math.abs(x) + Math.abs(z) - 210) / 380)
    const dz = clamp((Math.abs(x) + Math.abs(z) - 230) / 430)
    node(
      id(i, j),
      point(
        x + dx * (Math.cos(z * 0.008 + x * 0.005) * 36 + Math.sin(z * 0.014) * 17),
        z + dz * (Math.sin(x * 0.009 - z * 0.005) * 32 + Math.cos(x * 0.013) * 22),
      ),
    )
    if (i > 0) connect(id(i - 1, j), id(i, j))
    if (j > 0) connect(id(i, j - 1), id(i, j))
  }
function rotate(p: Point, q: number) {
  let { x, z } = p
  for (let i = 0; i < q; i++) [x, z] = [-z, x]
  return point(x, z)
}
export const coastId = (q: number, k: number) => 'o' + (q % 4) + '-' + k
for (let q = 0; q < 4; q++) {
  const coast = (t: number) => rotate(point(t, -985 + Math.cos(t * 0.005) * 41 + Math.sin(t * 0.009) * 22), q)
  for (let k = 0; k <= 4; k++) {
    const t = (k - 2) * 370
    const v = rotate(point(2 * k - 4, -4), q)
    node(coastId(q, k), coast(t))
    connect(id(v.x + 4, v.z + 4), coastId(q, k), [], true)
    if (k > 0)
      connect(
        coastId(q, k - 1),
        coastId(q, k),
        Array.from({ length: 11 }, (_, i) => coast(t - 370 + (370 * (i + 1)) / 12)),
        true,
      )
  }
}
for (let q = 0; q < 4; q++) {
  const a = coastId(q, 4),
    b = coastId(q + 1, 0),
    c = rotate(point(1045, -1018), q)
  connect(
    a,
    b,
    Array.from({ length: 17 }, (_, i) => {
      const t = (i + 1) / 18
      return lerp(lerp(nodes[a], c, t), lerp(c, nodes[b], t), t)
    }),
    true,
  )
}
function bearing(way: Street) {
  const [a, b] = way.path
  return Math.atan2(b.z - a.z, b.x - a.x)
}
for (const n of Object.values(nodes)) n.ways.sort((a, b) => bearing(a) - bearing(b))

// Follow oriented road edges around each block. This also returns the sea-facing edge.
export const blocks: { outline: Point[]; sea: boolean; center: Point; coast: boolean }[] = []
const visited = new Set<Street>()
for (const n of Object.values(nodes))
  for (const first of n.ways) {
    if (visited.has(first)) continue
    let w = first,
      coast = false
    const outline: Point[] = []
    do {
      visited.add(w)
      coast ||= w.coast
      outline.push(...w.path.slice(0, -1))
      const exits = nodes[w.to].ways,
        rev = exits.findIndex((e) => e.to === w.from)
      w = exits[(rev + exits.length - 1) % exits.length]
    } while (w !== first)
    let sum = 0
    const center = point(0, 0)
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length]
      sum += a.x * b.z - a.z * b.x
      center.x += a.x / outline.length
      center.z += a.z / outline.length
    })
    blocks.push({ outline, sea: sum < 0, center, coast })
  }
export function inset(outline: Point[], amount: number) {
  return outline.map((b, i) => {
    const a = outline[(i + outline.length - 1) % outline.length],
      c = outline[(i + 1) % outline.length]
    const u = direction(a, b),
      v = direction(b, c)
    return plus(b, right(plus(u, v)), amount / (1 + dot(u, v)))
  })
}
export function smoothPath(points: Point[], radius: number, loop: boolean, steps = 5) {
  const out: Point[] = []
  points.forEach((b, i) => {
    if (!loop && (i === 0 || i === points.length - 1)) {
      out.push(b)
      return
    }
    const a = points[(i + points.length - 1) % points.length],
      c = points[(i + 1) % points.length]
    const u = direction(b, a),
      v = direction(b, c)
    if (dot(u, v) < -0.94) {
      out.push(b)
      return
    }
    const w = Math.min(radius, distance(a, b) * 0.36, distance(b, c) * 0.36)
    const start = plus(b, u, w),
      end = plus(b, v, w)
    for (let j = 0; j <= steps; j++) {
      const t = j / steps
      out.push(lerp(lerp(start, b, t), lerp(b, end, t), t))
    }
  })
  return out
}
export function along(ids: string[]) {
  const p: Point[] = [nodes[ids[0]]]
  for (let i = 1; i < ids.length; i++) {
    const e = nodes[ids[i - 1]].ways.find((w) => w.to === ids[i])
    if (!e) throw Error('Unconnected road ' + ids[i - 1] + ' to ' + ids[i])
    p.push(...e.path.slice(1))
  }
  return p
}
export function district(p: Point) {
  if (Math.max(Math.abs(p.x), Math.abs(p.z)) > 808) return 'Bayshore Expressway'
  if (p.z < -416) return 'North Harbor'
  if (p.x > 387) return 'Hikari East'
  if (p.x < -386) return 'West End'
  if (p.z > 420) return 'Minami Pier'
  if (p.z < -37 && p.x < 145 && p.x > -224) return 'Tower Square'
  return 'Shinsei District'
}
export class Path {
  points: Point[]
  distances = [0]
  length = 0
  constructor(points: Point[]) {
    this.points = points
    for (let i = 1; i < points.length; i++) {
      this.length += distance(points[i - 1], points[i])
      this.distances.push(this.length)
    }
  }
  at(s: number) {
    s = clamp(s, 0, this.length)
    let lo = 0,
      hi = this.points.length - 1
    while (hi > lo + 1) {
      const i = (lo + hi) >> 1
      if (this.distances[i] > s) hi = i
      else lo = i
    }
    const a = this.points[lo],
      b = this.points[hi]
    return {
      ...lerp(a, b, (s - this.distances[lo]) / (this.distances[hi] - this.distances[lo] || 1)),
      yaw: heading(direction(a, b)),
    }
  }
}
interface Wall {
  a: Point
  b: Point
  dir: Point
  length: number
  normal: Point
}
const walls = new Map<number, Wall[]>()
const key = (x: number, z: number) => x * 4096 + z
export function addBarrier(a: Point, b: Point) {
  const dir = direction(a, b)
  const wall = { a, b, dir, length: distance(a, b), normal: point(dir.z, -dir.x) }
  if (!wall.length) return
  for (let i = Math.floor((Math.min(a.x, b.x) - 5) / 32); i <= Math.floor((Math.max(a.x, b.x) + 5) / 32); i++)
    for (
      let j = Math.floor((Math.min(a.z, b.z) - 5) / 32);
      j <= Math.floor((Math.max(a.z, b.z) + 5) / 32);
      j++
    ) {
      const k = key(i, j)
      if (!walls.has(k)) walls.set(k, [])
      walls.get(k)!.push(wall)
    }
}
for (const b of blocks) {
  const path = smoothPath(
    inset(b.outline, b.sea ? HW - 0.04 : b.coast ? HW - 0.06 : HW + 0.24),
    b.sea ? 0 : 6,
    true,
  )
  path.forEach((p, i) => addBarrier(p, path[(i + 1) % path.length]))
}
interface Vehicle extends Point {
  yaw: number
  collide(nx: number, nz: number, restitution?: number, arm?: number): number
}

const CAPSULE_ARM = 1.32
const WALL_RADIUS = 1.08

/** Closest points between the coupe's centre segment and another segment.
 * The latter is a wall edge or a second car. A continuous side lets a bumper
 * slide all the way along a door without catching between sample circles. */
export function capsuleContact(
  car: Point,
  f: Point,
  origin: Point,
  axis: Point,
  lo: number,
  hi: number,
  radius: number,
) {
  const dx = car.x - origin.x,
    dz = car.z - origin.z
  const alongCar = dx * f.x + dz * f.z,
    alongAxis = dx * axis.x + dz * axis.z
  const c = dot(f, axis),
    denom = 1 - c * c
  // Start at the intersection of the supporting lines (centre for parallel
  // segments), then clamp each projection to the corresponding endpoints.
  const closest = denom > 1e-9 ? clamp((c * alongAxis - alongCar) / denom, -CAPSULE_ARM, CAPSULE_ARM) : 0
  const t = clamp(alongAxis + c * closest, lo, hi)
  let arm = clamp(c * t - alongCar, -CAPSULE_ARM, CAPSULE_ARM)
  const x = dx + f.x * arm - axis.x * t,
    z = dz + f.z * arm - axis.z * t
  const d2 = x * x + z * z
  if (d2 >= radius * radius) return null
  const distance = Math.sqrt(d2)
  if (distance > 1e-6)
    return { nx: x / distance, nz: z / distance, depth: radius - distance, arm }

  // Intersecting centre segments can occur after resetting into traffic.
  // Resolve to the nearer side, including the part of the car across the axis.
  const offset = dx * axis.z - dz * axis.x
  const sign = offset < 0 ? -1 : 1
  const nx = axis.z * sign,
    nz = -axis.x * sign
  const slope = f.x * nx + f.z * nz
  arm = -Math.sign(slope) * CAPSULE_ARM
  return { nx, nz, depth: radius - Math.abs(offset) - arm * slope, arm }
}

export function confine(car: Vehicle) {
  const nearby = walls.get(key(Math.floor(car.x / 32), Math.floor(car.z / 32)))
  if (!nearby) return 0
  const f = forward(car.yaw)
  let hit = 0
  for (const wall of nearby) {
    const contact = capsuleContact(car, f, wall.a, wall.dir, 0, wall.length, WALL_RADIUS)
    if (!contact) continue
    let { nx, nz, depth, arm } = contact
    if (nx * wall.normal.x + nz * wall.normal.z < 0) {
      nx = wall.normal.x
      nz = wall.normal.z
      const slope = dot(f, wall.normal)
      arm = -Math.sign(slope) * CAPSULE_ARM
      depth = WALL_RADIUS - (car.x - wall.a.x) * nx - (car.z - wall.a.z) * nz - arm * slope
    }
    car.x += nx * (depth + 0.001)
    car.z += nz * (depth + 0.001)
    hit = Math.max(hit, car.collide(nx, nz, 0.15, arm))
  }
  return hit
}
export function nearestRoad(p: Point, yaw: number) {
  let best = Infinity,
    result = { ...SPAWN }
  for (const street of roads)
    for (let i = 1; i < street.path.length; i++) {
      const a = street.path[i - 1],
        b = street.path[i],
        u = direction(a, b)
      const closest = plus(a, u, clamp((p.x - a.x) * u.x + (p.z - a.z) * u.z, 0, distance(a, b)))
      const d = distance(p, closest)
      if (d < best) {
        best = d
        const sign = dot(u, forward(yaw)) >= 0 ? 1 : -1
        result = { ...plus(closest, right(u), -2.6 * sign), yaw: heading(point(u.x * sign, u.z * sign)) }
      }
    }
  return result
}

// Index street centerlines in 64 m cells for scenery placement and
// checking the lane ahead after a stalled turn.
const centerlines = new Map<number, { a: Point; u: Point; length: number }[]>()
for (const road of roads)
  for (let i = 1; i < road.path.length; i++) {
    const a = road.path[i - 1],
      b = road.path[i]
    const line = { a, u: direction(a, b), length: distance(a, b) }
    for (
      let x = Math.floor((Math.min(a.x, b.x) - 56) / 64);
      x <= Math.floor((Math.max(a.x, b.x) + 56) / 64);
      x++
    )
      for (
        let z = Math.floor((Math.min(a.z, b.z) - 56) / 64);
        z <= Math.floor((Math.max(a.z, b.z) + 56) / 64);
        z++
      ) {
        const k = key(x, z)
        if (!centerlines.has(k)) centerlines.set(k, [])
        centerlines.get(k)!.push(line)
      }
  }
export function clearance(p: Point) {
  let sq = 56 * 56
  const lines = centerlines.get(key(Math.floor(p.x / 64), Math.floor(p.z / 64)))
  if (lines)
    for (const { a, u, length } of lines) {
      const dx = p.x - a.x,
        dz = p.z - a.z
      const t = clamp(dx * u.x + dz * u.z, 0, length)
      sq = Math.min(sq, (dx - u.x * t) ** 2 + (dz - u.z * t) ** 2)
    }
  return Math.sqrt(sq)
}
