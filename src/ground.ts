import * as T from 'three'
import { bayWidth, type ParkingRow } from './parking.ts'
import { shared } from './assets.ts'
import { roadFragment, roadVertex } from './groundShader.ts'
import {
  blocks,
  direction,
  distance,
  HW,
  inset,
  lerp,
  plus,
  point,
  right,
  roads,
  smoothPath,
  type Point,
} from './world.ts'

class Surface {
  pos: number[] = []
  kind: number[] = []
  idx: number[] = []
  uv: number[] = []
  rect(
    a: Point,
    b: Point,
    c: Point,
    d: Point,
    y: number,
    type: number,
    top = y,
    width = 1,
    length = 1,
    start = 0,
  ) {
    const i = this.kind.length
    this.pos.push(a.x, y, a.z, b.x, y, b.z, c.x, top, c.z, d.x, top, d.z)
    this.kind.push(type, type, type, type)
    const l = type === 7 ? -width : 0
    this.uv.push(l, start, width, start, width, start + length, l, start + length)
    this.idx.push(i, i + 1, i + 2, i + 2, i + 3, i)
  }
  line(a: Point, b: Point, w: number, type: number, y = 0.011) {
    const r = right(direction(a, b))
    this.rect(
      plus(a, r, -w / 2),
      plus(a, r, w / 2),
      plus(b, r, w / 2),
      plus(b, r, -w / 2),
      y,
      type,
      y,
      1,
      type === 10 ? distance(a, b) / 0.51 : 1,
    )
  }
  shape(points: Point[], y: number, type: number) {
    const start = this.kind.length
    for (const p of points) {
      this.pos.push(p.x, y, p.z)
      this.kind.push(type)
      this.uv.push(0, 0)
    }
    for (const f of T.ShapeUtils.triangulateShape(
      points.map((p) => new T.Vector2(p.x, p.z)),
      [],
    ))
      this.idx.push(f[0] + start, f[1] + start, f[2] + start)
  }
  geometry() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('kind', new T.Float32BufferAttribute(this.kind, 1))
    g.setAttribute('roadCoord', new T.Float32BufferAttribute(this.uv, 2))
    g.setIndex(this.idx)
    return g
  }
}
export class Ground {
  traffic = Array.from({ length: 16 }, () => new T.Vector3(1e4, 1e4, 0))
  vp = new T.Matrix4()
  group = new T.Group()
  sectors: { p: Point; obj: T.Mesh }[] = []
  constructor(
    scene: T.Scene,
    tex: T.Texture,
    relief: T.Texture,
    mirror: T.Texture,
    parking: ParkingRow[] = [],
  ) {
    tex.wrapS = tex.wrapT = T.RepeatWrapping
    tex.anisotropy = 6
    relief.wrapS = relief.wrapT = T.RepeatWrapping
    relief.anisotropy = 4
    scene.add(this.group)
    const material = new T.ShaderMaterial({
      side: T.DoubleSide,
      vertexShader: roadVertex,
      fragmentShader: roadFragment,
      uniforms: {
        ...shared,
        mirror: { value: mirror },
        mirrorVP: { value: this.vp },
        asphalt: { value: tex },
        relief: { value: relief },
        traffic: { value: this.traffic },
      },
    })
    const base = new Surface()
    base.rect(point(-3400, -3400), point(3400, -3400), point(3400, 3400), point(-3400, 3400), -1, 5)
    const sections = new Map<number, { p: Point; data: Surface }>()
    const sector = (pt: Point) => {
      const i = Math.floor(pt.x / 208),
        j = Math.floor(pt.z / 208),
        k = i * 100 + j
      if (!sections.has(k))
        sections.set(k, { p: point((i + 0.5) * 208, (j + 0.5) * 208), data: new Surface() })
      return sections.get(k)!.data
    }
    for (const block of blocks) {
      if (block.sea) {
        base.shape(inset(block.outline, HW + 0.21), 0, 0)
        continue
      }
      const pts = smoothPath(inset(block.outline, HW), 6, true)
      const s = sector(block.center)
      s.shape(pts, 0.129, 3)
      const tactile = inset(pts, 0.89)
      pts.forEach((a, i) => {
        const b = pts[(i + 1) % pts.length]
        s.rect(a, b, b, a, 0, 4, 0.132)
        s.line(a, b, 0.22, 4, 0.14)
        if (!block.coast) s.line(tactile[i], tactile[(i + 1) % pts.length], 0.34, 10, 0.151)
      })
    }
    for (const { center, across, facing, stalls } of parking) {
      const s = sector(center)
      const spot = (i: number, t: number) =>
        plus(plus(center, across, (i - stalls * 0.5) * bayWidth), facing, t)
      s.rect(
        spot(-0.16, -3.4),
        spot(stalls + 0.16, -3.4),
        spot(stalls + 0.16, 3.4),
        spot(-0.16, 3.4),
        0.136,
        11,
      )
      for (let i = 0; i <= stalls; i++) s.line(spot(i, -2.7), spot(i, 2.8), 0.113, 1, 0.146)
      s.line(spot(0, -2.7), spot(stalls, -2.7), 0.11, 1, 0.146)
    }
    for (const road of roads) {
      const { coast, path } = road
      let traveled = 0
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i]
        const len = distance(a, b),
          u = direction(a, b),
          r = right(u)
        const s = sector(lerp(a, b, 0.5))
        const p = (t: number, w: number) => plus(plus(a, u, t), r, w)
        const from = i === 1 ? (coast ? 11 : 17) : 0,
          to = len - (i === path.length - 1 ? (coast ? 11 : 17) : 0)
        const offset = traveled
        traveled += len
        // A strip mitred at the bends carries lane-local wear into the curve.
        // Stay clear of neighboring strips inside intersections.
        if (to - from < 1) continue
        const side = (index: number) => {
          if (index === 0 || index === path.length - 1) return r
          const before = right(direction(path[index - 1], path[index]))
          const after = right(direction(path[index], path[index + 1]))
          const scale = 1 / (1 + before.x * after.x + before.z * after.z)
          return point((before.x + after.x) * scale, (before.z + after.z) * scale)
        }
        const normalA = side(i - 1),
          normalB = side(i)
        const t0 = i === 1 ? 12.5 : 0,
          t1 = i === path.length - 1 ? len - 12.5 : len
        const l = p(t0, 0),
          h = p(t1, 0)
        if (t1 > t0)
          s.rect(
            plus(l, normalA, -HW),
            plus(l, normalA, HW),
            plus(h, normalB, HW),
            plus(h, normalB, -HW),
            0.0035,
            7,
            0.0035,
            HW,
            t1 - t0,
            offset + t0,
          )
        if (!coast && len > 91) {
          const phase = Math.abs(a.x * 0.283 + b.z * 0.617) % 31
          for (let t = 34 + phase; t < len - 22; t += 59.7) {
            const x = (Math.floor(t / 47) % 2 === 0 ? 1 : -1) * 3.13
            s.line(p(t - 0.47, x), p(t + 0.47, x), 0.94, 8, 0.013)
          }
        }
        for (const sign of [-1, 1]) {
          for (let t = from + 6; t < to - 2; t += 17.8)
            s.line(p(t, 10.05 * sign), p(t + 0.83, 10.05 * sign), 0.437, 9, 0.016)
          s.line(p(from - 0.08, 0.109 * sign), p(to + 0.08, 0.109 * sign), 0.102, 2)
          s.line(p(from - 0.15, 9.6 * sign), p(to + 0.15, 9.6 * sign), 0.162, 1)
          const count = Math.max(1, Math.round((to - from) / 9.35))
          for (let n = 0; n < count; n++) {
            const t = from + ((n + 0.24) * (to - from)) / count
            s.line(p(t, 5.03 * sign), p(Math.min(to, t + 3.56), 5.03 * sign), 0.166, 1)
            if (n % 2 === 0) s.line(p(t, 0.32 * sign), p(t + 0.122, 0.32 * sign), 0.077, 6, 0.019)
          }
          if (!coast && i === 1 && len > 72) {
            const at = (t: number, x: number) => p(sign > 0 ? t : len - t, sign * x)
            for (let k = 0; k < 12; k++) s.line(at(12, 0.39 + k * 0.79), at(15.22, 0.39 + k * 0.79), 0.47, 1)
            s.line(at(16.37, 0.15), at(16.37, 9.63), 0.43, 1)
            for (const lane of [2.58, 7.39]) {
              s.line(at(22.2, lane), at(26.9, lane), 0.271, 1)
              s.line(at(21.35, lane), at(23.33, lane - 0.78), 0.297, 1)
              s.line(at(21.35, lane), at(23.33, lane + 0.78), 0.297, 1)
              if (lane > 5) {
                s.line(at(24.2, lane), at(24.2, lane + 1.26), 0.24, 1)
                s.line(at(24.2, lane + 1.26), at(24.84, lane + 0.75), 0.21, 1)
                s.line(at(24.2, lane + 1.26), at(23.56, lane + 0.75), 0.21, 1)
              }
            }
          }
        }
      }
    }
    this.group.add(new T.Mesh(base.geometry(), material))
    for (const { p, data } of sections.values()) {
      const obj = new T.Mesh(data.geometry(), material)
      this.group.add(obj)
      this.sectors.push({ p, obj })
    }
  }
  update(p: Point, cars: Array<Point & { yaw: number }>) {
    for (const s of this.sectors) s.obj.visible = distance(s.p, p) < 510
    for (let i = 0; i < this.traffic.length; i++) {
      const c = cars[i]
      if (c) this.traffic[i].set(c.x, c.z, c.yaw)
      else this.traffic[i].set(1e4, 1e4, 0)
    }
  }
}
