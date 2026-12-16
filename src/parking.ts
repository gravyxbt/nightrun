import type { City, RoadUser } from './city.ts'
import {
  blocks,
  clearance,
  direction,
  distance,
  heading,
  inset,
  lerp,
  plus,
  point,
  right,
  rng,
  type Point,
} from './world.ts'

export interface ParkingRow {
  center: Point
  across: Point
  facing: Point
  stalls: number
}
const enamel = [0xedede4, 0x737789, 0x28445e, 0x8b272a, 0x29242a, 0xbec6c9, 0x617067, 0x36394b]
export const bayWidth = 2.83

// Short staff parking rows on the inland side of the harbour road. They sit
// behind the planter belt and wall, entirely outside the driving surface.
export class Parking {
  rows: ParkingRow[] = []
  cars: RoadUser[] = []
  private visible: RoadUser[] = []
  constructor(city: City) {
    const random = rng(4135)
    const occupied = Object.entries(city.list)
      .filter(([key]) => key.startsWith('Block') || ['Tree', 'Cabinet', 'Bench', 'CycleStand'].includes(key))
      .flatMap(([, batch]) =>
        batch.data
          .filter((p) => Math.max(Math.abs(p.x), Math.abs(p.z)) > 790)
          .map((p) => batch.mesh.geometry.boundingBox!.clone().applyMatrix4(p.matrix)),
      )
    const obstructed = (p: Point, pad: number) =>
      occupied.some(
        (box) =>
          p.x > box.min.x - pad && p.x < box.max.x + pad && p.z > box.min.z - pad && p.z < box.max.z + pad,
      )
    const inner = inset(blocks.find((b) => b.sea)!.outline, -24.7)
    inner.forEach((a, i) => {
      const b = inner[(i + 1) % inner.length]
      if (distance(a, b) < 21 || random() < 0.54) return
      const across = direction(a, b)
      const facing = right(across)
      const center = plus(lerp(a, b, 0.48), facing, -random() * 6)
      const stalls = 4 + Math.floor(random() * 3)
      const line = (j: number) => plus(center, across, bayWidth * (j - (stalls - 1) / 2))
      for (let j = 0; j < stalls; j++) {
        const p = line(j)
        if (clearance(p) < 19 || obstructed(p, 3.6)) return
      }
      this.rows.push({ center, facing, across, stalls })
      const yaw = heading(facing)
      for (let j = 0; j < stalls; j++) {
        if (random() < 0.38) continue
        const spot = plus(line(j), facing, random() * 0.41 - 0.21)
        this.cars.push({
          ...spot,
          parked: true,
          kind: Math.floor(random() * 3),
          color: enamel[Math.floor(random() * enamel.length)],
          yaw: yaw + (random() < 0.21 ? Math.PI : 0) + 0.06 * (random() - 0.5),
        })
      }
    })
    // Give hotels and ferry halls a small visitor lot when the staff bays
    // leave a clear apron. The rotated rows face the entrance; a vacant
    // stall breaks up the row and leaves room for luggage.
    const radius = (stalls: number) => Math.hypot((0.5 * stalls + 0.16) * bayWidth, 3.4)
    const visitors = rng(653)
    const midpoints = inner.map((a, i) => lerp(a, inner[(i + 1) % inner.length], 0.54))
    for (const hall of city.list.BlockPier.data) {
      const m = hall.matrix.elements
      const front = point(m[8], m[10])
      const street = midpoints.reduce((a, b) => (distance(a, hall) < distance(b, hall) ? a : b))
      const center = plus(street, front, -4.4)
      const angle = Math.atan2(-front.x, -front.z) + (visitors() - 0.5) * 0.49
      const across = point(Math.cos(angle), -Math.sin(angle))
      const facing = right(across)
      const stalls = 5
      if (
        this.rows.some((r) => distance(r.center, center) < radius(stalls) + radius(r.stalls) + 1.5) ||
        city.list.PierStop.data.some((stop) => distance(stop, center) < radius(stalls) + 6)
      )
        continue
      const line = (i: number) => plus(center, across, bayWidth * (i - 2))
      const bays = Array.from({ length: stalls }, (_, i) => line(i))
      if (bays.some((p) => clearance(p) < 23 || obstructed(p, 4))) continue
      this.rows.push({ center, facing, across, stalls })
      const empty = 1 + Math.floor(visitors() * 3)
      const paint = hall.spec[2] > 7 ? [5, 2, 6, 0, 3] : [2, 0, 3, 1, 5]
      for (let i = 0; i < stalls; i++) {
        if (i === empty || (i === 3 && visitors() < 0.49)) continue
        this.cars.push({
          ...plus(bays[i], facing, 0.33 * (visitors() - 0.5)),
          parked: true,
          kind: (i + empty) % 3,
          color: enamel[paint[i]],
          yaw: heading(facing) + (visitors() < 0.42 ? Math.PI : 0) + (visitors() - 0.5) * 0.05,
        })
      }
    }
  }
  nearby(p: Point, traffic: RoadUser[]) {
    if (Math.max(Math.abs(p.x), Math.abs(p.z)) < 715) return traffic
    this.visible.length = 0
    this.visible.push(...traffic)
    for (const car of this.cars) {
      if ((p.x - car.x) ** 2 + (p.z - car.z) ** 2 < 152 ** 2) this.visible.push(car)
    }
    return this.visible
  }
}
