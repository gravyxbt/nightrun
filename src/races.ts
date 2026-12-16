import type { Car } from './physics.ts'
import {
  Path,
  HW,
  along,
  angleDiff,
  clamp,
  coastId,
  direction,
  distance,
  dot,
  forward,
  heading,
  id,
  lerp,
  plus,
  point,
  right,
  type Point,
} from './world.ts'

type Pose = Point & { yaw: number }
type Gate = Pose & { at: number }
type Bend = { at: number; end: number; right: boolean; speed: number }
export interface RaceRoute {
  name: string
  description: string
  start: Pose
  points: Point[]
  gates: Gate[]
  length: number
  pace: number
  bends: Bend[]
  runout: Path
}

function poseAt(line: Path, s: number): Pose {
  const p = line.at(s)
  // Average the tangent over a wheelbase on either side for continuous steering.
  p.yaw = heading(direction(line.at(s - 2.7), line.at(s + 2.7)))
  return p
}

// Slower turns always merit a direction preview. Faster arcs only appear
// when approaching above their safe speed.
const PREVIEW_SPEED = 50

// A long sweeper can exceed the car's lateral grip even though none of its
// individual road segments is a sharp corner. Estimate curvature over 40 m,
// then give the driver one advisory for the whole arc. These do not add gates.
function sweepers(line: Path, corners: Bend[], speedLimit: number) {
  const arcs: Bend[] = []
  const tangent = (s: number) => heading(direction(line.at(s - 7), line.at(s + 7)))
  for (let s = 20; s < line.length - 20; s += 5) {
    const turn = angleDiff(tangent(s + 20), tangent(s - 20))
    const speed = Math.sqrt((11 * 40) / Math.abs(turn))
    if (speed > speedLimit || corners.some((b) => Math.abs(b.at - s) < 55)) continue
    const right = turn > 0
    const last = arcs[arcs.length - 1]
    if (last && last.right === right && s - last.end < 40) {
      last.speed = Math.min(last.speed, speed)
      last.end = s
    } else arcs.push({ at: s, end: s, right, speed })
  }
  return arcs
}

function route(
  name: string,
  description: string,
  ids: string[],
  lead: number,
  tail: number,
  exitId: string,
  pace: number,
): RaceRoute {
  const road = new Path(along(ids))
  const raw: Point[] = [
    road.at(lead),
    ...road.points.filter(
      (_, i) => road.distances[i] > lead + 0.01 && road.distances[i] < road.length - tail - 0.01,
    ),
    road.at(road.length - tail),
  ]

  // Tangential quadratic fillets. A broad bend can start early, but the apex
  // must leave room between the inside kerb and the innermost racing line.
  const curves: Point[] = [raw[0]],
    turns: number[] = []
  for (let i = 1; i < raw.length - 1; i++) {
    const a = raw[i - 1],
      b = raw[i],
      c = raw[i + 1]
    const u = direction(a, b),
      v = direction(b, c)
    const turn = Math.acos(clamp(dot(u, v), -1, 1))
    if (turn < 0.006) {
      curves.push(point(b.x, b.z))
      continue
    }
    const radius = Math.min(0.48 * distance(a, b), 0.48 * distance(b, c), 22 / Math.max(0.31, Math.sin(turn)))
    const p = plus(b, u, -radius),
      q = plus(b, v, radius)
    const steps = 2 * Math.max(2, Math.ceil(turn / 0.18))
    for (let j = 0; j <= steps; j++) {
      const t = j / steps
      if (turn > 0.82 && j === steps / 2) turns.push(curves.length)
      curves.push(lerp(lerp(p, b, t), lerp(b, q, t), t))
    }
  }
  curves.push(raw[raw.length - 1])
  // Transition from the left starting slot to the centre of the street.
  const center = new Path(curves),
    normal = right(forward(center.at(0).yaw))
  const offset = (s: number) => plus(center.at(s), normal, -2.6 * clamp((72 - s) / 60))
  const points = [offset(0), offset(12), offset(38), offset(72)]
  const firstSection = points.length
  const skipped = center.distances.findIndex((s) => s > 72.01)
  points.push(...curves.slice(skipped).map((p) => point(p.x, p.z)))
  const line = new Path(points)
  const gates: Gate[] = []
  // A turn leads to a gate on the exit. The previous gate gives the player a
  // full braking zone before the turn instead of pointing straight into a wall.
  const corners = turns.map((i) => {
    const at = line.distances[i + firstSection - skipped]
    const turn = angleDiff(line.at(at + 22).yaw, line.at(at - 22).yaw)
    // About 32 m of usable arc across a junction. A tighter turn needs
    // a little more braking before the driver can get back on the power.
    const speed = Math.min(17, Math.sqrt((14 * 32) / Math.abs(turn)))
    return { at, end: at, right: turn > 0, speed }
  })
  // Find long, fast arcs separately so the shallow shoulders of a sharper
  // turn don't change its entry or hide the next cue. Ignore sub-second kinks.
  const fast = sweepers(line, corners, 71).filter((b) => b.speed > PREVIEW_SPEED && b.end - b.at >= b.speed)
  const bends = [...corners, ...sweepers(line, corners, PREVIEW_SPEED), ...fast].sort((a, b) => a.at - b.at)
  const exits = corners.map((bend) => bend.at + 50)
  let previous = 0
  for (const exit of [...exits, line.length]) {
    const d = exit - previous
    const n = Math.max(Math.ceil(d / 200), Math.round(d / 158))
    for (let j = 1; j <= n; j++) {
      const at = previous + (d * j) / n
      gates.push({ ...poseAt(line, at), at })
    }
    previous = exit
  }
  // The exit continues down the actual road so finishers can brake gradually.
  const nextStreet = along([ids[ids.length - 1], exitId]).slice(1)
  const remainder = road.points.filter((_, i) => road.distances[i] > road.length - tail + 0.01)
  const runout = new Path([
    line.at(line.length),
    ...[...remainder, ...nextStreet].map((p) => point(p.x, p.z)),
  ])
  return { name, description, start: line.at(0), points, gates, length: line.length, pace, runout, bends }
}

const coast = Array.from({ length: 21 }, (_, i) => {
  const j = (i + 6) % 20
  return coastId(Math.floor(j / 5), j % 5)
})

export const races: RaceRoute[] = [
  route(
    'Tower Rush',
    'Two hard rights through Tower Square and Hikari East.',
    [id(4, 4), id(4, 3), id(4, 2), id(5, 2), id(6, 2), id(7, 2), id(7, 3), id(7, 4), id(7, 5), id(7, 6)],
    75,
    68,
    id(7, 7),
    0.57,
  ),
  route(
    'Harbor Run',
    'Cut through downtown from the West End to North Harbor.',
    [
      id(0, 6),
      id(1, 6),
      id(2, 6),
      id(2, 5),
      id(2, 4),
      id(3, 4),
      id(4, 4),
      id(5, 4),
      id(5, 5),
      id(5, 6),
      id(6, 6),
      id(7, 6),
      id(7, 5),
      id(7, 4),
      id(7, 3),
      id(7, 2),
      id(7, 1),
      id(7, 0),
      id(6, 0),
      id(5, 0),
      id(4, 0),
      id(3, 0),
    ],
    62,
    62,
    id(2, 0),
    0.694,
  ),
  route(
    'Bayshore Loop',
    'A high-speed run around the entire waterfront.',
    coast,
    68,
    58,
    coastId(1, 2),
    0.818,
  ),
]

interface Sample extends Pose {
  at: number
  speed: number
  time: number
}

/** A ghost follows a lane of its own. Work backwards from the cornering
 * limits to choose braking points, then forward under engine power. */
class Rival {
  x = 0
  z = 0
  yaw = 0
  speed = 0
  progress = 0
  private cursor = 0
  private track: Sample[] = []
  readonly finishTime: number
  constructor(line: Path, side: number, route: RaceRoute) {
    const count = Math.ceil(line.length / 3)
    const pace = route.pace + (side > 0 ? 0.04 : -0.04)
    const samples = this.track
    for (let i = 0; i <= count; i++) {
      const at = (line.length * i) / count
      const pose = poseAt(line, at)
      const intro = clamp(at / 85)
      const lane = 5.2 + (3.12 + 0.57 * Math.sin(at * 0.026 + side) - 5.2) * intro
      const p = plus(pose, right(forward(pose.yaw)), side * lane)
      samples.push({ ...p, yaw: pose.yaw, at, speed: 0, time: 0 })
    }
    for (let i = 1; i < count; i++)
      samples[i].yaw = heading(direction(samples[Math.max(0, i - 2)], samples[Math.min(count, i + 2)]))
    for (let i = count; i >= 0; i--) {
      const a = samples[Math.max(0, i - 2)],
        b = samples[Math.min(count, i + 2)]
      const next = samples[i + 1]
      const bend = Math.abs(angleDiff(b.yaw, a.yaw)) / Math.max(1, distance(a, b))
      const local = next ? Math.abs(angleDiff(next.yaw, samples[i].yaw)) / distance(samples[i], next) : 0
      const v = Math.min(69 * pace, Math.sqrt((12.7 * pace) / Math.max(0.0001, bend, local)))
      samples[i].speed = next
        ? Math.min(v, Math.sqrt(next.speed ** 2 + 2 * 11.9 * pace * distance(samples[i], next)))
        : v
    }
    samples[0].speed = 0
    samples[0].time = side > 0 ? 0.14 : 0.27
    for (let i = 1; i <= count; i++) {
      const a = samples[i - 1],
        b = samples[i],
        d = distance(a, b)
      const acceleration = Math.max(1, 8.22 - 0.053 * a.speed - 0.00082 * a.speed ** 2) * pace
      b.speed = Math.min(b.speed, Math.sqrt(a.speed ** 2 + 2 * acceleration * d))
      b.time = a.time + (2 * d) / (a.speed + b.speed)
    }
    const finish = samples[count]
    this.finishTime = finish.time
    const braking = 10.5,
      stopTime = finish.speed / braking
    const lane = side * distance(finish, route.runout.points[0])
    const steps = Math.ceil(stopTime * 12)
    for (let i = 1; i <= steps; i++) {
      const t = (stopTime * i) / steps,
        speed = Math.max(0, finish.speed - braking * t)
      const pose = poseAt(route.runout, t * (finish.speed + speed) * 0.5)
      const p = plus(pose, right(forward(pose.yaw)), lane)
      samples.push({ ...p, yaw: pose.yaw, at: line.length, speed, time: this.finishTime + t })
    }
    this.update(0)
  }
  update(time: number) {
    const track = this.track
    while (this.cursor < track.length - 2 && track[this.cursor + 1].time <= time) this.cursor++
    const a = track[this.cursor],
      b = track[this.cursor + 1]
    const u = clamp((time - a.time) / (b.time - a.time))
    const t = (u * (2 * a.speed + u * (b.speed - a.speed))) / (a.speed + b.speed)
    this.x = a.x + (b.x - a.x) * t
    this.z = a.z + (b.z - a.z) * t
    this.yaw = a.yaw + angleDiff(b.yaw, a.yaw) * t
    this.progress = a.at + (b.at - a.at) * t
    this.speed = a.speed + (b.speed - a.speed) * u
  }
}

export class Race {
  route: RaceRoute
  time = -3
  finished = false
  next = 0
  place = 1
  travelled = 0
  wrongWay = false
  brakeForTurn = false
  bend?: Bend
  rivals: Rival[]
  private line: Path
  private previous: Point
  private segment = 1
  constructor(route: RaceRoute) {
    this.route = route
    this.previous = point(route.start.x, route.start.z)
    this.line = new Path(route.points)
    this.rivals = [1, -1].map((side) => new Rival(this.line, side, route))
  }

  resetPoint(): Pose {
    if (!this.next) return { ...this.route.start }
    return poseAt(this.line, this.route.gates[this.next - 1].at + 3)
  }

  private guide(speed: number) {
    const previous = this.bend
    const brakingFor = this.brakeForTurn ? previous : undefined
    this.bend = undefined
    this.brakeForTurn = false
    if (this.wrongWay) return
    for (const bend of this.route.bends) {
      const sweeper = bend.end > bend.at
      const remaining = bend.end - this.travelled
      if (remaining < (sweeper ? 0 : -6)) continue
      // Once red, stay red down to the advisory speed. This avoids flicker
      // when firm braking puts the car briefly ahead of the braking curve.
      const active = brakingFor === bend && speed > bend.speed
      const ahead = bend.at - this.travelled
      // Once the next cue takes over, don't bring back a turn already underway.
      if (ahead < 0 && previous && previous.at > bend.at) continue
      // Budget 12.5 m/s² with steering in reserve, 400 ms to react and
      // room to turn in. At nitro speeds this can exceed the usual 190 m.
      const brakingZone = (speed ** 2 - bend.speed ** 2) / (2 * 12.5) + speed * 0.4 + 12
      if (!active && ahead > Math.max(190, brakingZone)) return
      // Once in an arc or within a second of its exit, the driver is committed.
      // Warn again only for a meaningful speed increase with time to brake.
      const turning = sweeper && (ahead < 0 || remaining < speed)
      const margin = turning ? Math.max(3, bend.speed * 0.1) : 3
      const canWarn = remaining >= speed * (turning ? 0.65 : 0.35)
      const warn = active || (canWarn && speed > bend.speed + margin && ahead <= brakingZone)
      // Preview a gentle bend only when the driver needs to brake before it.
      // Once visible, keep its direction through the arc even as speed falls.
      if (bend.speed > PREVIEW_SPEED && previous !== bend && (ahead < 0 || !warn)) continue
      // Keep the current direction through the arc unless braking for the
      // following turn is already due. An active warning always takes priority.
      if (this.bend && !warn) return
      this.bend = bend
      this.brakeForTurn = warn
      if (warn || ahead >= 0) return
    }
  }

  // Project only within the active sector. Parallel streets, the next corner
  // and the other end of the coast route cannot create a jump in standings.
  private progress(p: Point) {
    const { points, distances } = this.line
    const gates = this.route.gates
    const start = this.next ? gates[this.next - 1].at : 0,
      end = gates[this.next].at
    let nearest = Infinity,
      along = start
    while (this.segment < points.length - 1 && distances[this.segment] < start) this.segment++
    for (let i = this.segment; i < points.length && distances[i - 1] < end; i++) {
      const a = points[i - 1],
        b = points[i],
        dx = b.x - a.x,
        dz = b.z - a.z
      const length = distances[i] - distances[i - 1]
      const t = clamp(
        ((p.x - a.x) * dx + (p.z - a.z) * dz) / length,
        Math.max(0, start - distances[i - 1]),
        Math.min(length, end - distances[i - 1]),
      )
      const d = (a.x + (dx * t) / length - p.x) ** 2 + (a.z + (dz * t) / length - p.z) ** 2
      if (d < nearest) {
        nearest = d
        along = distances[i - 1] + t
      }
    }
    return along
  }

  step(dt: number, player: Car) {
    if (this.finished || dt <= 0) return
    const before = Math.max(0, this.time)
    this.time += dt
    if (Math.abs(this.time) < 1e-10) this.time = 0
    if (this.time < 0) return
    const gate = this.route.gates[this.next]
    const dir = forward(gate.yaw)
    const a = (this.previous.x - gate.x) * dir.x + (this.previous.z - gate.z) * dir.z
    const b = (player.x - gate.x) * dir.x + (player.z - gate.z) * dir.z
    // A swept segment catches even a high-speed crossing between ticks.
    if (a < 0 && b >= 0) {
      const t = a / (a - b)
      if (distance(lerp(this.previous, player, t), gate) <= HW + 1.4) {
        this.next++
        if (this.next === this.route.gates.length) {
          this.finished = true
          this.time = before + t * (this.time - before)
        }
      }
    }
    this.previous.x = player.x
    this.previous.z = player.z
    const progress = this.finished ? this.route.length : this.progress(player)
    this.travelled = progress
    const nearest = this.line.at(progress)
    this.wrongWay =
      distance(nearest, player) > 25 ||
      (player.speed > 2 && Math.abs(angleDiff(nearest.yaw, player.yaw)) > 2.15)
    this.guide(player.speed)
    this.place = 1
    for (const rival of this.rivals) {
      rival.update(this.time)
      if (rival.finishTime < this.time || (!this.finished && rival.progress > progress)) this.place++
    }
  }
}
