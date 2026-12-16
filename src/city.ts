import * as T from 'three'
import {
  blocks,
  clearance,
  distance,
  direction,
  HW,
  inset,
  lerp,
  plus,
  point,
  right,
  rng,
  roads,
  smoothPath,
  type Point,
} from './world.ts'
import { pack } from './assets.ts'
import { cityMaterial, materials } from './cityShader.ts'

interface Placement {
  x: number
  z: number
  matrix: T.Matrix4
  spec: number[]
  radius?: number
}
const yAxis = new T.Vector3(0, 1, 0)
const colors = [0, 1, 2, 3, 4, 5, 6, 7, 4, 3, 1, 5, 4, 7, 6, 1, 0, 1, 2, 3, 5, 4, 7, 0]
export const lampColors = [0xff1c78, 0x12cfff, 0xff391f, 0x9a47ff, 0xff8b1b, 0x16ffd2, 0xff1754, 0x307cff]
// Match each store to a plausible trade sign without changing the landmark strip.
const shopBlades = [1, 8, 6, 15, 2, 1, 7, 12, 3, 11, 7, 0, 13, 10, 7, 5]
// Alternate business fascias occupy the first three columns of the shop atlas.
// A zero keeps in-store branding consistent for the hotel, station and lobby.
const fascia = [1, 2, 3, 0, 4, 5, 6, 7, 8, 9, 0, 10, 11, 12, 0, 0]
const restaurant = (shop: number) => shop === 1 || shop === 4 || shop === 12
const tower = point(-24.6, -132)
const angle = (n: Point) => Math.atan2(n.x, n.z)
const toward = (a: Point, s: number) => point(a.x * s, a.z * s)
// The driving camera and its planar reflection share an XZ field of view.
// Keep the remaining instances in the same GPU buffers for the 360° probe.
// Padding covers yaw, roll, and travel between updates.
class ViewCone {
  eye = new T.Vector3()
  axis = new T.Vector3()
  sin = 0
  cos = 1
  half = 0
  update(camera: T.PerspectiveCamera) {
    const m = camera.matrixWorld.elements
    const zoom = camera.view?.enabled ? 1 + (2 * Math.abs(camera.view.offsetX)) / camera.view.fullWidth : 1
    const half = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect * zoom)
    const same = this.axis.x * -m[8] + this.axis.z * -m[10]
    if (
      same > 0.991 * Math.hypot(m[8], m[10]) &&
      this.eye.distanceToSquared(camera.position) < 100 &&
      Math.abs(half - this.half) < 0.032
    )
      return false
    this.eye.copy(camera.position)
    this.axis.set(-m[8], 0, -m[10]).normalize()
    this.half = half
    this.sin = Math.sin(half + 0.22)
    this.cos = Math.max(0, Math.cos(half + 0.22))
    return true
  }
  sees(p: Placement) {
    const x = p.x - this.eye.x,
      z = p.z - this.eye.z
    const lateral = Math.abs(x * this.axis.z - z * this.axis.x)
    return lateral * this.cos - (x * this.axis.x + z * this.axis.z) * this.sin < 15 + p.radius!
  }
}
class Batch {
  mesh: T.InstancedMesh
  detail: T.InstancedBufferAttribute
  data: Placement[] = []
  private behind: Placement[] = []
  private width: number
  private depth: number
  visibleCount = 0
  probeCount = 0
  constructor(
    geo: T.BufferGeometry,
    material: T.ShaderMaterial,
    scene: T.Scene,
    public range: number,
    max: number,
  ) {
    geo.computeBoundingBox()
    const box = geo.boundingBox!
    this.width = Math.max(Math.abs(box.min.x), Math.abs(box.max.x))
    this.depth = Math.max(Math.abs(box.min.z), Math.abs(box.max.z))
    this.detail = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4)
    geo.setAttribute('detail', this.detail)
    this.mesh = new T.InstancedMesh(geo, material, max)
    this.mesh.frustumCulled = false
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.mesh.count = 0
    scene.add(this.mesh)
  }
  load(p: Point, range: number, cone: ViewCone) {
    let i = 0
    this.behind.length = 0
    const d = this.range * range
    for (const item of this.data) {
      if ((item.x - p.x) ** 2 + (item.z - p.z) ** 2 > d * d) continue
      if (i >= this.detail.count) break
      if (item.radius === undefined) {
        const m = item.matrix.elements
        item.radius = Math.hypot(m[0] * this.width, m[2] * this.width, m[8] * this.depth, m[10] * this.depth)
      }
      if (!cone.sees(item)) {
        this.behind.push(item)
        continue
      }
      this.put(i++, item)
    }
    this.visibleCount = i
    for (const item of this.behind) {
      if (i >= this.detail.count) break
      this.put(i++, item)
    }
    this.probeCount = i
    this.commit(i)
  }
  private put(i: number, item: Placement) {
    this.mesh.setMatrixAt(i, item.matrix)
    this.detail.array.set(item.spec, i * 4)
  }
  commit(count: number) {
    this.mesh.count = count
    if (!count) return
    this.mesh.instanceMatrix.clearUpdateRanges()
    this.mesh.instanceMatrix.addUpdateRange(0, count * 16)
    this.detail.clearUpdateRanges()
    this.detail.addUpdateRange(0, count * 4)
    this.detail.needsUpdate = this.mesh.instanceMatrix.needsUpdate = true
  }
}

export type LightSource = { x: number; y: number; z: number; color: number; size: number; strength: number }
export type RoadUser = Point & {
  yaw: number
  kind: number
  color: number
  braking?: boolean
  parked?: boolean
  speed?: number
}

// Assemble the pier stop from the existing Blender kit. Bake the sections
// into one instanced mesh and reuse the depot's bilingual fascia UVs.
function pierStop(kit: T.Group) {
  const stock = pack(kit.getObjectByName('Solid')!, materials)
  const finish = new Map<string, T.Material>()
  kit.traverse((part) => {
    if (part instanceof T.Mesh) finish.set(part.material.name, part.material)
  })
  const stop = new T.Group()
  const beam = (name: string, x: number, y: number, z: number, w: number, h: number, d: number) => {
    const geometry = stock.clone().scale(w, h, d).translate(x, y, z)
    stop.add(new T.Mesh(geometry, finish.get(name)!))
  }
  // Dimensions here are twice life size to match the original 16 m sign.
  beam('Cement', 0, 0.12, 0, 19.8, 0.25, 7.3)
  beam('Dark', 0, 7.57, 0, 19.34, 0.58, 6.34)
  beam('Metal', 0, 7.92, 0, 19.68, 0.19, 6.51)
  beam('Rim', 0, 7.75, 3.18, 19.29, 0.086, 0.06)
  beam('Panel', 0, 6.55, 2.68, 16.43, 2.18, 0.55)
  const fascia = new T.PlaneGeometry(16, 2).translate(0, 6.563, 2.98)
  stop.add(new T.Mesh(fascia, finish.get('HarborLabel')!))
  beam('WarmLight', 0, 5.41, 2.69, 15.81, 0.12, 0.4)
  // An open windbreak, with a timber back and a lit rail behind the seats.
  for (let i = 0; i < 8; i++) beam('Timber', 0, 0.52 + i * 0.32, -2.13, 10.76, 0.246, 0.16)
  beam('Metal', 0, 3.06, -2.13, 10.84, 0.13, 0.23)
  beam('WarmLight', 0, 2.94, -2.01, 10.62, 0.079, 0.05)
  for (const side of [-1, 1]) {
    beam('Cladding', 7.05 * side, 3.77, -2.09, 3.3, 7.09, 0.23)
    for (const x of [5.38, 8.72]) beam('Metal', x * side, 3.76, -2.18, 0.28, 7.13, 0.37)
    beam('Metal', 8.72 * side, 3.76, 2.39, 0.29, 7.13, 0.31)
    beam('Rim', 8.72 * side, 3.99, 2.557, 0.083, 5.64, 0.05)
    beam('Dark', 8.72 * side, 0.59, 2.39, 0.48, 0.73, 0.47)
    beam('Panel', 8.72 * side, 6.9, 0, 0.42, 0.79, 5.4)
    beam('WarmLight', 4.4 * side, 7.24, 0.52, 6.43, 0.14, 0.42)
  }
  return pack(stop, materials)
}

export class City {
  list: Record<string, Batch> = {}
  lights: LightSource[] = []
  last = point(1e5, 1e5)
  range = 1
  cone = new ViewCone()
  private batches: Batch[]
  constructor(
    scene: T.Scene,
    kit: T.Group,
    gantry: T.Group,
    facades: T.Texture,
    shops: T.Texture,
    signs: T.Texture,
  ) {
    const material = cityMaterial(facades, shops, signs)
    const register = (key: string, range: number, max: number) => {
      const geometry = pack(key === 'Gantry' ? gantry : kit.getObjectByName(key)!, materials)
      if (key === 'Vending' || key === 'Kiosk') {
        // Leave depth precision for the print in front of the metal housing
        // even across a wide forecourt or in the road's reflection pass.
        const position = geometry.getAttribute('position')
        const part = geometry.getAttribute('part')
        const decal = materials.indexOf('Decal')
        for (let i = 0; i < position.count; i++) {
          if (part.getX(i) === decal && position.getZ(i) > 0) position.setZ(i, position.getZ(i) + 0.016)
        }
      }
      this.list[key] = new Batch(geometry, material, scene, range, max)
    }
    for (let i = 0; i < 5; i++) register('Block' + i, 370, 700)
    for (let i = 0; i < 5; i++) register('Skyline' + i, 835, 620)
    register('BlockPier', 334, 28)
    register('BlockDepot', 270, 28)
    this.list.PierStop = new Batch(pierStop(kit), material, scene, 170, 12)
    register('ShopFrame', 91, 140)
    register('GarageEntry', 163, 86)
    register('LanternShop', 99, 90)
    register('Canopy', 86, 65)
    register('Bench', 95, 84)
    register('CycleStand', 68, 42)
    register('Cabinet', 76, 68)
    register('Menu', 83, 90)
    register('Vending', 102, 110)
    register('Kiosk', 127, 128)
    register('StreetPost', 135, 90)
    register('Lightbox', 253, 1600)
    register('Lamp', 196, 500)
    register('Crosslight', 200, 150)
    register('Bollard', 101, 320)
    register('Guard', 141, 590)
    register('Solid', 294, 850)
    register('Spire', 960, 4)
    register('Gantry', 257, 35)
    register('Tree', 183, 380)
    this.build()
    this.batches = Object.values(this.list)
  }
  select(p: Point, camera: T.PerspectiveCamera, range = 1) {
    if (!this.cone.update(camera) && distance(p, this.last) < 12 && this.range === range) return
    this.last = { x: p.x, z: p.z }
    this.range = range
    for (const b of this.batches) if (b.data.length) b.load(p, range, this.cone)
  }
  forProbe(probing: boolean) {
    for (const b of this.batches) b.mesh.count = probing ? b.probeCount : b.visibleCount
  }
  private build() {
    const random = rng(46686)
    // Keep cosmetic randomization independent of the road and landmark layout.
    const detailRandom = rng(314105)
    const stations: Point[] = []
    const layout = rng(268218)
    const brands = rng(72198)
    const placed: Point[][] = Array.from({ length: 16 }, () => [])
    const furniture: { name: string; p: Point; rot: number; tint: number }[] = []
    const furnish = (name: string, p: Point, rot: number, tint = 1) => {
      furniture.push({ name, p, rot, tint })
    }
    // Look across side streets and opposite sidewalks when assigning stores.
    // A group of lantern restaurants is distinctive even if their names differ.
    const nearby = (shop: number, p: Point, radius: number) =>
      placed[shop].some((q) => (p.x - q.x) ** 2 + (p.z - q.z) ** 2 < radius ** 2)
    const alternatives = [0, 11, 3, 2, 9, 7, 5, 15, 13, 8, 10]
    const garages: Point[] = []
    const avoidRepeat = (n: number, recent: number[], size: number, keep: number) => {
      let value = n
      for (let step = 0; step < size && recent.includes(value); step++) value = (value + 5) % size
      recent.push(value)
      if (recent.length > keep) recent.shift()
      return value
    }
    const integer = (n: number) => Math.floor(n * random())
    const add = (name: string, p: Point, y = 0, a = 0, sx = 1, sy = 1, sz = 1, spec = [0, 0, 1, 0]) => {
      if (name === 'Tree' && distance(p, tower) < (p.x > tower.x ? 21 : 17.5)) return
      if (name === 'Tree' && clearance(p) < HW + 0.58) return
      if ((name === 'Guard' || name === 'Bollard') && distance(p, tower) < 17) return
      const matrix = new T.Matrix4().compose(
        new T.Vector3(p.x, y, p.z),
        new T.Quaternion().setFromAxisAngle(yAxis, a),
        new T.Vector3(sx, sy, sz),
      )
      this.list[name].data.push({ x: p.x, z: p.z, matrix, spec })
    }
    const glow = (p: Point, y: number, color: number, size: number, strength: number) =>
      this.lights.push({ ...p, y, color, size, strength })
    const solid = (p: Point, y: number, a: number, w: number, h: number, d: number, kind = 0) =>
      add('Solid', p, y, a, w, h, d, [0, 0, 1, kind])
    const posters: { board: Placement; lamp: LightSource }[] = []
    const sign = (p: Point, y: number, a: number, w: number, h: number, index: number) => {
      // Keep sight lines to the tower and the signature avenue billboards.
      if (Math.abs(p.x) < 12.95 && Math.abs(p.x) > 12.5 && p.z > 12 && p.z < 52) {
        if ((p.x < 0 && p.z > 36) || (p.x > 0 && p.z < 38)) return
      }
      if (p.x > 12.9 && p.x < 14 && p.z >= 18 && p.z < 26 && index === 18) index = 19
      if (p.x > 12.9 && p.x < 14 && p.z >= 33 && p.z < 45 && index === 20) index = 16
      if (p.x > 12.9 && p.x < 14 && p.z >= 51 && p.z < 60 && index === 19) index = 22
      add('Lightbox', p, y, a, w, h, 0.32, [index, 0, colors[index], 0])
      const q = plus(p, point(Math.sin(a), Math.cos(a)), 0.18)
      glow(q, y + h * 0.54, lampColors[colors[index]], Math.max(3, w * 1.3), 0.13)
      if (index >= 16) {
        posters.push({ board: this.list.Lightbox.data.at(-1)!, lamp: this.lights.at(-1)! })
      }
    }
    for (const block of blocks) {
      const { outline, center, coast } = block
      const plaza = center.x > -138 && center.x < 0 && center.z < 0 && center.z > -139
      const central = Math.abs(center.x) < 340 && Math.abs(center.z) < 330
      const urban = !coast && Math.abs(center.x) < 630 && Math.abs(center.z) < 680
      if (block.sea || coast) {
        const rim = smoothPath(inset(outline, HW + 0.12), block.sea ? 0 : 6, true)
        rim.forEach((p, i) => {
          const q = rim[(i + 1) % rim.length],
            a = angle(right(direction(p, q)))
          solid(lerp(p, q, 0.5), 0.38, a, distance(p, q) + 0.09, 0.77, 0.31, 9)
          solid(lerp(p, q, 0.5), 0.86, a, distance(p, q) + 0.09, 0.075, 0.18, 10)
        })
        if (block.sea) continue
      }
      const front = inset(outline, HW + 3.32)
      // The first and last buildings on adjoining streets overlap at the
      // corner. A recessed garage needs the neighbor's service wall set back.
      const corners = new Map<Point, { sign: number; spec: number[]; entry: boolean }[]>()
      const rememberCorner = (q: Point, sign: number, spec: number[], entry: boolean) => {
        const other = corners.get(q) || []
        other.push({ sign, spec, entry })
        corners.set(q, other)
      }
      front.forEach((a, i) => {
        const b = front[(i + 1) % front.length],
          u = direction(a, b),
          out = toward(right(u), -1),
          len = distance(a, b),
          rot = angle(out)
        if (len < 22) return
        const at = (along: number, lateral = 0) => plus(plus(a, u, along), out, lateral)
        const count = Math.max(1, Math.round(len / (15 + random() * 6)))
        const width = len / count
        const open = coast && len < 63
        const recentShops: number[] = []
        const recentPanels: number[] = []
        const recentBlades: number[] = []
        const recentWindows: number[] = []
        const driveways: number[] = []
        for (let j = 0; j < count; j++) {
          const s = (j + 0.5) * width,
            p = at(s)
          const towerSpace = plaza && (p.x > -61 || p.z < -150)
          const startLeft = central && p.x < 0 && p.x > -15 && p.z > 0 && p.z < 190
          const startRight = central && p.x > 0 && p.x < 15 && p.z > 0 && p.z < 190
          if (open || towerSpace || (!central && random() < (coast ? 0.68 : 0.063))) {
            // Break up the allée with gaps for a bench, an information board
            // or a bicycle bay. Keep the original geometry RNG deterministic.
            const gap = layout() < (coast ? 0.55 : 0.35)
            for (let k = -1; k < 2; k++) {
              const tree = at(s + k * 5 + layout() * 1.4 - 0.7, -1 - random() * 3)
              const h = towerSpace ? 0.87 + 0.23 * layout() : 1 + random() * 0.55
              const yaw = random() * 6,
                hue = integer(8)
              if (!k && gap) continue
              add('Tree', tree, 0.14, yaw, h, h, h, [0, 0, hue, 0])
            }
            if (gap || layout() < 0.53) {
              const r = layout()
              const seat = at(s, gap ? -0.98 : 0.86)
              if (r < 0.49) {
                furnish('Bench', seat, rot)
                if (gap && layout() < 0.57) furnish('Bench', at(s - 2.72, -0.98), rot)
              } else if (r < 0.72) furnish('CycleStand', seat, rot, layout() < 0.6 ? 5 : 4)
              else if (r < 0.9) {
                furnish('Kiosk', seat, rot + 0.33, 1)
                furnish('Bench', at(s + 2.32, 0.74), rot)
              } else {
                furnish('Vending', seat, rot, 2)
                if (Math.sin(p.x + p.z) > 0.1) furnish('Vending', at(s + 1.39, gap ? -0.98 : 0.86), rot, 7)
              }
              if (gap && coast && layout() < 0.26) {
                for (const d of [-2.64, 0, 2.64]) furnish('Bollard', at(s + d, 1.67), rot)
              }
            }
            continue
          }
          let depth = Math.min(23, 15 + random() * 7)
          // At an acute junction a full-depth building can overhang the
          // neighboring road. Fit its rear corners to that block's sidewalk.
          const fits = (d: number) =>
            clearance(at(s - width * 0.502, -d)) > HW + 1.48 &&
            clearance(at(s + width * 0.502, -d)) > HW + 1.48
          while (depth > 2 && !fits(depth + 0.3)) depth -= 0.75
          let height = central ? 17 + random() * 46 : urban ? 12 + random() * 29 : 9 + random() * 22
          if (startLeft) height = 15 + 11 * random()
          if (startRight) height = 24 + 32 * random()
          const style = integer(5)
          const options = height > 41 ? 8 : 16
          const tile = avoidRepeat(integer(options), recentWindows, options, 3)
          let shop = integer(16)
          const accent = integer(8)
          if (shop === 14 && (coast || stations.some((q) => distance(q, p) < 315))) shop = 3
          if (coast && shop === 8) shop = 10
          if (central && shop === 6) shop = 7
          if (!startLeft && !startRight) {
            // The railway stations are landmarks, not randomly repeating signs.
            shop = avoidRepeat(shop, recentShops, 16, 5)
            if (shop === 14) {
              if (coast || stations.some((q) => distance(q, p) < 315))
                shop = avoidRepeat(15, recentShops, 16, 5)
              else stations.push(p)
            }
          }
          if (startLeft && p.z > 33 && p.z < 48) shop = 1
          if (startLeft && p.z > 51 && p.z < 66) shop = 15
          if (startLeft && p.z < 33) shop = 3
          if (startRight && p.z > 46 && p.z < 61) shop = 5
          if (startRight && p.z < 28) shop = 12
          if (startRight && p.z > 28 && p.z < 46) shop = 8
          // One open sushi counter gives the otherwise cool first checkpoint
          // a warm landmark, opposite the single closed electronics shop.
          const marketCorner = p.x > 9 && p.x < 12 && p.z > -241 && p.z < -231
          const signature = marketCorner || ((startLeft || startRight) && p.z < 66)
          const originalShop = shop
          if (marketCorner) shop = 12
          if (
            !signature &&
            (nearby(shop, p, 51) || (restaurant(shop) && [1, 4, 12].some((id) => nearby(id, p, 46))))
          ) {
            const offset = Math.floor(brands() * alternatives.length)
            for (let t = 0; t < alternatives.length; t++) {
              const candidate = alternatives[(offset + t) % alternatives.length]
              if (nearby(candidate, p, 43) || recentShops.includes(candidate)) continue
              shop = candidate
              break
            }
          }
          let alt = !signature && (nearby(shop, p, 94) || brands() < 0.46) ? fascia[shop] : 0
          if (shop === 10) {
            // Tower Square's signed corner entrance leads to public parking.
            // Keep the workshop chain spaced out on adjoining roads too.
            const towerSide = p.x > 12 && p.x < 15 && p.z < 0 && p.z > -165
            if (towerSide ? p.z > -82 : garages.some((q) => distance(p, q) < 145)) alt = 13
            else garages.push(p)
          }
          const closed =
            !signature &&
            ![0, 2, 3, 6, 8, 10, 14, 15].includes(shop) &&
            brands() < (central ? 0.2 : coast ? 0.39 : 0.27)
          placed[shop].push(p)
          // Low three bits select the accent, the next four a fascia, and the
          // high bit a shuttered business. The street-light baker reads shop.
          const trim = alt * 8 + (closed ? 128 : 0)
          const scale = (height - 4.57) / 31.4
          const spec = [tile, shop, accent + trim, 1]
          const entry = shop === 10 && alt === 13
          if (j === 0) rememberCorner(a, 1, spec, entry)
          if (j === count - 1) rememberCorner(b, -1, spec, entry)
          add('Block' + style, p, 0.115, rot, (width - 0.12) / 16, scale, depth / 16, spec)
          // Give each shop a genuine front reveal. The same storefront remains
          // on the shell behind it, so the trim can disappear at distance.
          const frontageScale = (width - 0.12) / 16
          const signType = shopBlades[shop]
          const dining = restaurant(shop)
          const warm = dining || shop === 7 || shop === 13
          if (shop !== 6 && shop !== 10 && shop !== 14) {
            add('ShopFrame', p, 0.115, rot, frontageScale, 1, 1, [tile, shop, colors[signType] + trim, 3])
          } else if (entry) {
            driveways.push(s)
            add('GarageEntry', p, 0.115, rot, frontageScale, 1, Math.min(1, depth / 5.5), [
              0,
              10,
              4 + trim,
              14,
            ])
          }
          const canvas =
            !closed && !signature && ((dining && alt) || ([0, 7, 9, 13].includes(shop) && brands() < 0.56))
          if (canvas) {
            const cloth = dining ? (shop === 4 ? 2 : 7) : shop === 7 ? 4 : shop === 13 ? 6 : 5
            add('Canopy', p, 0.115, rot, frontageScale, 1, 1, [0, shop, cloth, 0])
          } else if (dining && !closed) {
            add('LanternShop', p, 0.115, rot, frontageScale, 1, 1, [shop === 12 ? 9 : 8, shop, 4, 4])
            for (const offset of [-2.25, 2.25]) {
              glow(at(s + offset * frontageScale, 1.18), 2.25, shop === 12 ? 0xffbc72 : 0xff5120, 2.1, 0.27)
            }
          }
          const sx = detailRandom() < 0.5 ? 1 : -1
          if ((warm || shop === 8) && !closed && width > 10) {
            const menu = at(s + sx * 2.8, 1.24)
            const page = shop === 7 || shop === 13 ? 7 : shop === 8 ? 13 : shop === 12 ? 3 : 2
            if (clearance(menu) > HW + 1.21)
              add('Menu', menu, 0.135, rot - sx * 0.4, 1.06, 1.05, 1.06, [page, 0, 4, 6])
          }
          // Roll equipment from the original plot to keep the seed of
          // neighboring billboards independent of a change in tenancy.
          const equipment =
            originalShop === 0 ||
            originalShop === 5 ||
            originalShop === 14 ||
            (originalShop === 6 && detailRandom() > 0.6)
          const pair = equipment && width > 11 && (originalShop === 14 || detailRandom() < 0.37)
          const vendor = shop === 0 || shop === 5 || shop === 14 || (shop === 6 && equipment)
          if (vendor && width > 11) {
            const units = pair || shop === 14 ? 2 : 1
            for (let item = 0; item < units; item++) {
              const machine = at(s + sx * (width / 2 - 1.3 - item * 1.28), 0.62)
              if (clearance(machine) < HW + 1.45) continue
              const red = (shop + item) % 2
              add('Vending', machine, 0.132, rot, 1, 1, 1, [red, 0, red ? 2 : 7, 5])
              glow(plus(machine, out, 0.47), 1.68, 0xb9edff, 2.32, 0.19)
            }
          } else if (urban && (shop === 15 || shop === 3 || shop === 10 || shop === 2)) {
            const page = shop === 10 ? 6 : shop === 15 ? 4 : shop === 2 ? 5 : 12
            const directory = at(s + sx * (alt === 13 ? width * 0.445 : width / 2 - 2.1), 1.15)
            if (clearance(directory) > HW + 1.53) {
              add('Kiosk', directory, 0.133, rot - sx * 0.51, 1, 1, 1, [page, 0, colors[signType], 7])
              glow(plus(directory, out, 0.29), 1.87, 0x83bfff, 2.05, 0.13)
            }
          }
          if (width > 11 && layout() < (closed ? 0.63 : 0.32)) {
            const atEdge = s - sx * (alt === 13 ? width * 0.449 : width * 0.5 - 2.13)
            if (closed || shop === 6 || shop === 10 || layout() < 0.34)
              furnish('Cabinet', at(atEdge, 0.68), rot, accent)
            else if (shop === 14 || shop === 5 || shop === 9 || layout() < 0.36)
              furnish('CycleStand', at(atEdge, 1.35), rot, layout() < 0.48 ? 5 : 4)
            else if (!dining) furnish('Bench', at(atEdge, 0.83), rot)
          }
          if (urban && random() < 0.66) {
            const v = at(s + width * 0.38, 1.16)
            const original = integer(16)
            const linked = detailRandom() < 0.63 ? signType : original
            const signIndex = startLeft || startRight ? original : avoidRepeat(linked, recentBlades, 16, 5)
            const h = Math.min(height - 5.7, 8 + random() * 11)
            const w = Math.min(2.5, h * 0.154)
            const lo = 4.72 + random() * 1.3
            sign(plus(v, u, -0.17), lo, angle(toward(u, -1)), w, h, signIndex)
            sign(
              plus(v, u, 0.17),
              lo,
              angle(u),
              w,
              h,
              startLeft || startRight ? (signIndex + 5) % 16 : signIndex,
            )
            if (w < 2.19 && !(startLeft || startRight)) {
              for (const high of [lo + h * 0.13, lo + h * 0.83]) {
                solid(at(s + width * 0.38, 0.48), high, rot, 0.17, 0.13, 1.06)
              }
            }
          }
          if (urban && height > 17 && random() < (central ? 0.65 : 0.28)) {
            const w = Math.min(width * 0.64, 12.5)
            const y = 5.1 + random() * Math.min(7, height - w - 5.3)
            const original = integer(8)
            const ad = startLeft || startRight ? original : avoidRepeat(original, recentPanels, 8, 5)
            sign(at(s - width * 0.07, 0.58), y, rot, w, w, 16 + ad)
          }
          if (random() < (urban ? 0.32 : 0.12)) {
            solid(
              at(s + 0.23 * width, -Math.min(3, depth / 2)),
              height + 1.53,
              rot,
              4,
              2.3,
              Math.min(depth * 0.8, 6),
            )
            const ant = at(s, -Math.min(depth / 2, 3))
            solid(ant, height + 3.1, rot, 0.11, 6.3, 0.11)
            glow(ant, height + 6.32, 0xff102f, 1.7, 0.74)
          }
          if (urban && random() < 0.48 && height > 20) {
            const original = integer(16)
            const col = startLeft || startRight ? original : avoidRepeat(original, recentBlades, 16, 5)
            sign(at(s - width * 0.43, 0.54), 5.6, rot, 1.83, 12 + random() * 2, col)
          }
        }
        if (!coast) {
          if (len > 86 && (urban || detailRandom() < 0.65)) {
            // Faces oncoming traffic. Maintain the same clearance as the lamp posts.
            const post = at(23 + detailRandom() * 14, 2.23)
            if (clearance(post) > HW + 0.91 && Math.abs(post.x) > 14) {
              add('StreetPost', post, 0.133, rot + Math.PI * 0.43, 1, 1, 1, [urban ? 11 : 10, 0, 1, 8])
            }
          }
          for (let t = 8; t < len - 4; t += 4) {
            if ((t > 15 && t < len - 15 && t % 28 < 7) || random() > 0.86) continue
            if (driveways.some((s) => Math.abs(s - t) < width * 0.39 + 1.85)) continue
            add('Guard', at(t, 3), 0.13, rot)
          }
          for (const s of [-0.45, 2.2, len - 2.2, len + 0.45]) add('Bollard', at(s, 2.45), 0.12)
          if (!central || plaza)
            for (let t = 12; t < len; t += 22 + random() * 15) {
              const h = 0.87 + random() * 0.43
              add('Tree', at(t, 1.7), 0.14, random() * 6, h, h, h, [0, 0, integer(8), 0])
            }
        }
      })
      for (const sides of corners.values()) {
        for (const side of sides) {
          if (sides.some((s) => s !== side && s.entry)) side.spec[0] += side.sign === 1 ? 16 : 32
        }
      }
      if (!coast) {
        const count = central || urban ? 5 : 3
        for (let k = 0; k < count; k++) {
          let p = plus(center, point(random() - 0.5, random() - 0.5), 74)
          if (plaza && p.x > -80) continue
          const w = 19 + random() * 23,
            h = (central || urban ? 42 : 24) + random() ** 1.4 * (central ? 102 : 64)
          let index = integer(3)
          if (h > 50 && detailRandom() < 0.36) index = detailRandom() < 0.48 ? 3 : 4
          for (let j = 0; j < 4 && clearance(p) < w * 0.84 + 12; j++) p = lerp(p, center, 0.27)
          add('Skyline' + index, p, 0, random() * 0.22, w / 24, h / 64, ((0.8 + random() * 0.47) * w) / 24, [
            integer(8),
            0,
            integer(8),
            2,
          ])
          glow(p, h + 1, 0xff1035, 1.93, 0.83)
        }
      }
    }
    // Radio tower and two lookout decks. Low buildings preserve the sight line from Shinsei.
    add('Spire', tower, 0, 0.27, 1.08, 1.05, 1.08)
    for (const h of [29.7, 54.1, 76.4]) glow(tower, h, 0xff4525, 12, 0.66)
    for (let j = 0; j < 25; j++) {
      const a = (j / 25) * Math.PI * 2
      const tree = plus(tower, point(Math.cos(a), Math.sin(a)), 16 + random() * 6)
      if (tree.x < -12) add('Tree', tree, 0.14, a)
    }
    // A broad view of the entrance between the two tree groups.
    for (const z of [-33, -62, -94, -163]) {
      furnish('Bench', point(-17.3, z), Math.PI * 0.5)
      furnish('Kiosk', point(-17.3, z + 2.7), 1.06)
    }
    // Layered opposition between the landmark and the financial district.
    for (const [x, z, w, h, k, tile, tint] of [
      [-33, -288, 22, 91, 3, 2, 7],
      [-51, -310, 23, 82, 1, 0, 6],
      [16, -473, 26, 145, 2, 3, 1],
      [32, -495, 20, 168, 4, 2, 0],
      [56, -474, 21, 120, 3, 6, 7],
      [-54, -482, 21, 96, 0, 0, 1],
      [-9, -664, 23, 97, 1, 5, 0],
      [-37, -654, 24, 84, 1, 4, 0],
      [31, -246, 30, 93, 0, 0, 1],
      [39, -312, 21, 112, 2, 4, 7],
    ]) {
      add('Skyline' + k, point(x, z), 0, 0.18, w / 24, h / 64, w / 24, [tile, 0, tint, 2])
      glow(point(x, z), h, 0xff2939, 2, 0.8)
    }
    for (const road of roads) {
      const { path, coast } = road
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i],
          b = path[i + 1],
          u = direction(a, b),
          side = right(u),
          h = distance(a, b)
        const lights = Math.max(1, Math.round(h / (coast ? 43 : 35)))
        for (let j = 0; j < lights; j++) {
          for (const s of [-1, 1]) {
            if (coast && s === 1 && i % 2 === 1) continue
            const p = plus(lerp(a, b, (j + 0.5) / lights), side, (HW + 0.61) * s)
            const f = toward(side, -s)
            if (clearance(p) < HW + 0.21) continue
            add('Lamp', p, 0.1, angle(f))
            glow(plus(p, f, 2.51), 8.83, 0x95ccff, 4.65, 0.47)
          }
        }
        if (!coast && i === 0) {
          for (const s of [-1, 1]) {
            const face = toward(u, -s),
              l = toward(side, -s)
            let pole = plus(plus(s > 0 ? a : b, u, 12.2 * s), l, HW + 0.52)
            for (let i = 0; i < 28 && clearance(pole) < HW + 0.29; i++) pole = plus(pole, u, 0.66 * s)
            if (clearance(pole) < HW + 0.29) continue
            add('Crosslight', pole, 0.12, angle(face))
            glow(plus(plus(pole, l, -4.67), face, 0.4), 6.2, 0x35ffad, 2.47, 0.53)
          }
        }
        if (
          i === 0 &&
          h > 135 &&
          ((Math.abs(u.z) > 0.95 && Math.abs(a.x + 0) < 0.1 && Math.abs(a.z) < 0.1) || random() < 0.086)
        ) {
          const nearOrigin = Math.abs(a.x) < 0.1 && Math.abs(a.z) < 0.1
          // The sign face points back towards approaching traffic.
          const heading = Math.abs(u.z) > Math.abs(u.x) ? (u.z > 0 ? 1 : 3) : u.x > 0 ? 4 : 2
          const board = nearOrigin ? 0 : heading
          add('Gantry', nearOrigin ? point(0, 23) : lerp(a, b, 0.56), 0, angle(u), 1, 1, 1, [board, 0, 1, 0])
        }
      }
    }
    // Fit furniture last, once all poles, trees and kiosk footprints are known.
    // Test against a spatial index once at load time, never in the frame loop.
    const occupied = new Map<number, { p: Point; r: number }[]>()
    const cell = (p: Point) => Math.floor(p.x / 5) + 1024 * Math.floor(p.z / 5)
    function claim(p: Point, r: number) {
      const key = cell(p)
      if (!occupied.has(key)) occupied.set(key, [])
      occupied.get(key)!.push({ p, r })
    }
    const radii: Record<string, number> = {
      Lamp: 0.31,
      Crosslight: 0.23,
      Tree: 0.72,
      StreetPost: 0.21,
      Menu: 0.57,
      Kiosk: 0.72,
      Vending: 0.67,
      Cabinet: 0.87,
      Bench: 1.24,
      CycleStand: 1.28,
      Bollard: 0.22,
    }
    for (const [name, r] of Object.entries(radii)) {
      for (const q of this.list[name].data) {
        const planted = name === 'Tree' && Math.max(Math.abs(q.x), Math.abs(q.z)) > 795
        claim(q, planted ? 1.36 * q.matrix.elements[5] : r)
      }
    }
    for (const { name, p, rot, tint } of furniture) {
      const r = radii[name]
      if (clearance(p) < HW + r + 0.51 || distance(p, tower) < 18 + r) continue
      const key = cell(p)
      let clear = true
      for (let x = -1; x <= 1; x++)
        for (let y = -1; y <= 1; y++) {
          const neighbors = occupied.get(key + x + 1024 * y)
          if (neighbors?.some((q) => (q.p.x - p.x) ** 2 + (q.p.z - p.z) ** 2 < (q.r + r) ** 2)) clear = false
        }
      if (!clear) continue
      claim(p, r)
      const machine = name === 'Vending'
      const page = machine ? Number(tint === 2) : name === 'Kiosk' ? 4 : 0
      const kind = machine ? 5 : name === 'Kiosk' ? 7 : name === 'Cabinet' ? 11 : 0
      add(name, p, 0.132, rot, 1, 1, 1, [page, 0, tint, kind])
      if (machine || name === 'Kiosk') glow(p, 1.77, 0x9ed6ff, 2.03, 0.131)
    }
    // A negative inset on the sea outline moves inland. Keep the new
    // waterfront buildings behind the staff car parks facing the bay.
    const shore = blocks.find((b) => b.sea)!.outline
    const waterfront = inset(shore, -58)
    const stops = inset(shore, -38)
    const harbor = rng(29581)
    const parcels: T.Box2[] = []
    for (let i = 1; i < waterfront.length; i += 3) {
      const a = waterfront[i],
        b = waterfront[(i + 1) % waterfront.length]
      const along = direction(a, b),
        out = right(along),
        rot = angle(out)
      const origin = lerp(a, b, 0.37 + 0.26 * harbor())
      const site = (x: number, depth: number) => plus(plus(origin, along, x), out, -depth)
      // AABB separation also protects curved corners where neighboring plots
      // converge. Sample every eight metres, with a four-metre safety margin
      // over the 39 m setback, so even the spaces between samples are clear.
      const free = (x: number, depth: number, halfWidth: number, halfDepth: number) => {
        const parcel = new T.Box2()
        const nx = Math.ceil(halfWidth / 4),
          nz = Math.ceil(halfDepth / 4)
        for (let j = 0; j <= nx; j++)
          for (let k = 0; k <= nz; k++) {
            if (j && j < nx && k && k < nz) continue
            const q = site(x + halfWidth * ((2 * j) / nx - 1), depth + halfDepth * ((2 * k) / nz - 1))
            if (clearance(q) < 43.2) return false
            parcel.expandByPoint(new T.Vector2(q.x, q.z))
          }
        if (parcels.some((other) => other.intersectsBox(parcel))) return false
        parcels.push(parcel)
        return true
      }
      const plot = Math.floor(i / 3)
      const civic = plot % 2 === 1
      const depth = 2 + harbor() * (civic ? 17 : 24)
      const sx = 0.86 + 0.23 * harbor(),
        sy = 0.81 + harbor() * 0.38
      const alternate = plot % 4 > 1
      if (free(0, depth + 10, 21 * sx, 14.5)) {
        const brand = (civic ? 0 : 2) + Number(alternate)
        const tint = [5, 1, 7, 4][brand]
        const shop = civic ? (alternate ? 14 : 15) : 6
        const tile = civic ? (alternate ? 6 : 4) : 2
        add(civic ? 'BlockPier' : 'BlockDepot', site(0, depth), 0.115, rot, sx, sy, 1, [
          tile,
          shop,
          tint + brand * 8,
          civic ? 12 : 13,
        ])
        for (const h of [-1, 1]) {
          glow(
            site(h * (civic ? 9.27 : 11) * sx, depth - 3.775),
            (civic ? 2.996 : 7.51) * sy,
            civic ? 0xffad4b : 0x9bd4ff,
            3.42,
            0.32,
          )
          if (civic) glow(site(h * 16.29 * sx, depth - 3.775), 2.996 * sy, 0xffac5a, 3.22, 0.27)
        }
        glow(site(0, depth - 3.9), (civic ? 16.35 : 6.56) * sy, lampColors[tint], 6.1, 0.26)
        if (civic) {
          // Offset the shuttle stop one frontage along from the lobby.
          // Keep its whole footprint between the staff parking and gardens.
          const stop = stops[(i + 2) % stops.length]
          const at = (x: number, z: number) => plus(plus(stop, along, x), out, z)
          if ([-5, 0, 5].every((x) => [-2, 2].every((z) => clearance(at(x, z)) > 35))) {
            const color = alternate ? 5 : 1
            add('PierStop', stop, 0.129, rot, 0.5, 0.5, 0.5, [0, 0, alternate ? 5 : 9, 13])
            add('Kiosk', at(-3.5, -0.42), 0.252, rot, 1.14, 1.04, 1, [4, 0, color, 7])
            add('Vending', at(3.49, -0.37), 0.252, rot, 1.1, 1.1, 1, [1, 0, 2, 5])
            for (const side of [-1, 1]) {
              add('Bench', at(side * 1.3, -0.38), 0.252, rot)
              add('Bollard', at(side * 3.42, 1.47), 0.252, rot)
              glow(at(side * 2.45, 0.82), 2.82, 0xffd499, 2.14, 0.19)
            }
            glow(at(0, 1.61), 3.38, lampColors[color], 4.3, 0.23)
          }
        }
      }
      // Small office and service wings, set back with a gap between plots.
      // Alternate the depth and stagger the skyline behind the promenade.
      const cross = 32 + harbor() * 13,
        rear = 19 + harbor() * 31
      if (free(cross, rear + 9, 10, 11)) {
        const style = Math.floor(harbor() * 5)
        const height = 11 + harbor() * 17
        add('Block' + style, site(cross, rear), 0.115, rot, 1.14, (height - 4.57) / 31.4, 1.07, [
          Math.floor(harbor() * 14),
          civic ? (alternate ? 13 : 7) : 3,
          civic ? 4 : 1,
          1,
        ])
      }
      const stack = 65 + harbor() * 29,
        shift = harbor() * 39 - 17
      if (harbor() < 0.68 && free(shift, stack, 15, 12)) {
        const level = 18 + 28 * harbor()
        add('Skyline' + Math.floor(harbor() * 4), site(shift, stack), 0.07, rot, 1.16, level / 64, 0.92, [
          Math.floor(harbor() * 8),
          0,
          [1, 3, 4, 5][plot % 4],
          2,
        ])
      }
      // A second, lower ribbon of street lamps and public gardens separates
      // the warehouse apron and hotel entrances from the staff parking bays.
      for (const side of [-1, 1]) {
        const x = side * (16 + harbor() * 7)
        if (free(x, -9, 1.8, 3.5)) {
          const p = site(x, -9),
            scale = 0.73 + 0.17 * harbor()
          add('Lamp', p, 0.135, rot, scale, scale, scale)
          glow(plus(p, out, 2.51 * scale), 8.83 * scale, 0x95ccff, 3.61, 0.35)
        }
      }
      const x = civic ? -9 : 11
      if (free(x, -8.7, 1.5, 1.5)) {
        const page = alternate ? (civic ? 4 : 13) : 6
        add('Kiosk', site(x, -8.7), 0.134, rot, 1.82, 1.98, 1.5, [page, 0, 1, 7])
        glow(site(x, -9.3), 3.06, 0x8bccff, 2.3, 0.16)
      }
      for (let j = 0; j < 4; j++) {
        const x = 25 + j * 6.8,
          z = -4 + harbor() * 14
        const scale = 0.77 + harbor() * 0.37
        if (free(x, z, 3.25, 3.25))
          add('Tree', site(x, z), 0.14, harbor() * 6, scale, scale, scale, [0, 0, civic ? 4 : 1, 0])
      }
    }
    // Prominent installations on the starter avenue.
    sign(point(-12.1, 46), 5.55, 0.27, 2.79, 18.1, 0)
    sign(point(12.17, 33.5), 5.23, -0.32, 2.4, 17.55, 1)
    sign(point(-12.18, 17), 5.3, 0.29, 2.09, 14.36, 14)
    sign(point(12.2, 12), 5, -0.27, 2.44, 18.6, 3)
    // Across a junction two ads may be close even on different streets.
    // Preserve the first view of Shinsei and space repeated artwork out
    // from there. Keep each halo linked to its new artwork.
    const opening = point(0, 39)
    posters.sort((a, b) => distance(a.board, opening) - distance(b.board, opening))
    const assigned = Array.from({ length: 8 }, () => [] as Point[])
    for (const { board, lamp } of posters) {
      let selected = 0,
        best = -1
      for (let j = 0; j < 8; j++) {
        const candidate = (board.spec[0] + j * 3) % 8
        let clearance = 63 * 63
        for (const other of assigned[candidate]) {
          const dx = other.x - board.x,
            dz = other.z - board.z
          clearance = Math.min(clearance, dx * dx + dz * dz)
        }
        if (clearance > best) {
          selected = candidate
          best = clearance
        }
        if (best >= 63 * 63) break
      }
      assigned[selected].push(board)
      board.spec[0] = 16 + selected
      board.spec[2] = colors[16 + selected]
      lamp.color = lampColors[board.spec[2]]
    }
  }
}
