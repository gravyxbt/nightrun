import { icon } from './icons.ts'
import { clamp, district, distance, rng, roads, blocks, inset, smoothPath, HW, type Point } from './world.ts'
import { races, type Race } from './races.ts'
import type { Car } from './physics.ts'

function radial(r: number, angle: number) {
  const a = (Math.PI * angle) / 180
  return [141 + r * Math.cos(a), 140 + r * Math.sin(a)]
}
function arc(r: number, start: number, end: number) {
  return `M${radial(r, start)}A${r} ${r} 0 ${end - start > 180 ? 1 : 0} 1 ${radial(r, end)}`
}
// Fixed-width, chamfered figures keep the readout steady through gear changes.
const figures = [
  'M8 0H36V46L28 54H0V8ZM12 10V44H24V10Z',
  'M6 9L16 0H27V54H14V13H6Z',
  'M0 8L8 0H36V24L28 32H12V43H36V54H0V29L8 21H24V11H0Z',
  'M0 0H36V21L30 27L36 32V46L28 54H0V43H24V32H8V22H24V11H0Z',
  'M0 0H12V29H21V13H33V29H36V39H33V54H21V39H0Z',
  'M0 0H36V11H12V21H36V46L28 54H0V43H24V32H0Z',
  'M8 0H36V10H12V20H36V46L28 54H0V8ZM12 30V44H24V30Z',
  'M0 0H36V10L17 54H3L23 11H0Z',
  'M8 0H36V21L30 27L36 32V46L28 54H0V32L6 27L0 22V8ZM12 10V22H24V10ZM12 32V44H24V32Z',
  'M8 0H36V46L28 54H0V44H24V34H0V8ZM12 10V24H24V10Z',
]

export function instruments() {
  let ticks = ''
  for (let i = 0; i <= 80; i++) {
    const major = i % 10 === 0,
      a = 150 + i * 3,
      f = i >= 70 ? '#ff3964' : major ? '#fff' : '#cee0f9'
    ticks += `<path d="M${radial(109, a)}L${radial(major ? 96 : i % 5 === 0 ? 100 : 104, a)}" stroke="${f}" opacity="${major ? 1 : 0.73}" stroke-width="${major ? 3 : 1.3}"/>`
    if (major) {
      const [x, y] = radial(85, a)
      ticks += `<text x="${x}" y="${y + 6}" fill="${f}">${i / 10}</text>`
    }
  }
  return `<div id="gauge">
    <svg width="282" height="256" viewBox="0 0 282 256" aria-hidden="true">
      <defs>
        <linearGradient id="sweep" x1="0" x2="1">
          <stop stop-color="#64f6ff"/><stop offset=".42" stop-color="#f6ffff"/><stop offset=".82" stop-color="#fff"/><stop offset="1" stop-color="#ff446d"/>
        </linearGradient>
        <radialGradient id="glass">
          <stop stop-color="#050a16" stop-opacity=".55"/><stop offset=".78" stop-color="#060b1a" stop-opacity=".8"/>
          <stop offset="1" stop-color="#22314d" stop-opacity=".68"/>
        </radialGradient>
      </defs>
      <path d="${arc(121, 150, 390)}L141 220Z" fill="url(#glass)"/>
      <g fill="none">
        <path d="${arc(125, 150, 390)}" stroke="#c2daf8" stroke-opacity=".36"/>
        <path d="${arc(117, 150, 360)}" stroke="#b2c7e8" stroke-opacity=".32" stroke-width="8"/>
        <path d="${arc(117, 360, 390)}" stroke="#ff1956" stroke-width="9" stroke-dasharray="5 1.6"/>
        <path id="revs" d="${arc(117, 150, 390)}" pathLength="8000" stroke="url(#sweep)" stroke-width="8" stroke-dasharray="920 8000"/>
      </g>
      ${ticks}
      <path id="needle" d="M12 136L44 139V141L12 144Z" fill="#fff"/>
      <g id="figures" transform="translate(91 99) skewX(-12)" fill-rule="evenodd">
        <path/><path transform="translate(39 0)"/><path transform="translate(78 0)"/>
      </g>
    </svg>
    <span id="speed">000</span>
    <div class="gauge-info"><b id="gear">1</b><span id="unit">KM/H</span></div>
    <div class="nitro">${icon('boost', 22)}<div>${'<i></i>'.repeat(12)}</div></div>
  </div>`
}

const byId = (id: string) => document.getElementById(id)!
export class Dial {
  speed = byId('speed')
  digits = document.querySelectorAll<SVGPathElement>('#figures path')
  nitro = document.querySelector<HTMLElement>('.nitro')!
  gear = byId('gear')
  revs = byId('revs')
  needle = byId('needle')
  unit = byId('unit')
  bars = Array.from(document.querySelectorAll<HTMLElement>('.nitro i'))
  last = -1
  update(car: Car, imperial: boolean) {
    const digits = Math.round(car.speed * (imperial ? 2.23694 : 3.6))
    if (digits !== this.last) {
      const values = String(digits)
      const padded = values.padStart(3, '0')
      this.speed.textContent = padded
      this.digits.forEach((path, i) => {
        path.setAttribute('d', figures[Number(padded[i])])
        path.setAttribute('fill', i < 3 - values.length ? '#d5e2fa59' : '#fff')
      })
      this.last = digits
    }
    const gear = car.gear === -1 ? 'R' : String(car.gear)
    if (this.gear.textContent !== gear) this.gear.textContent = gear
    const unit = imperial ? 'MPH' : 'KM/H'
    if (this.unit.textContent !== unit) this.unit.textContent = unit
    this.revs.setAttribute('stroke-dasharray', Math.round(car.rpm) + ' 8000')
    this.revs.classList.toggle('redline', car.rpm > 7000)
    this.nitro.classList.toggle('active', car.boosting)
    this.needle.setAttribute('transform', `rotate(${car.rpm * 0.03 - 30} 141 140)`)
    this.bars.forEach((el, i) => (el.style.opacity = String(0.18 + 0.82 * clamp(car.boost * 12 - i))))
  }
}
export function writePath(ctx: CanvasPath, points: Point[]) {
  ctx.moveTo(points[0].x, points[0].z)
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].z)
}
// Generalize groups of street-front shops into a footprint at map scale.
// The waterfront has open, tree-lined edges and the spire sits in its own plaza.
function mapBlocks(c: CanvasRenderingContext2D) {
  const random = rng(1417)
  const roofs = ['#314563', '#253853', '#2b405d', '#3a506c']
  for (const { outline, center, sea, coast } of blocks) {
    if (sea) continue
    const plaza = center.x > -138 && center.x < 0 && center.z < 0 && center.z > -139
    const front = inset(outline, HW + 5)
    c.save()
    c.beginPath()
    writePath(c, smoothPath(front, 10, true))
    c.closePath()
    c.clip()
    if (!coast) {
      c.fillStyle = '#19273e'
      c.fill()
    }
    if (plaza) {
      c.fillStyle = '#1c504f'
      c.fillRect(-70, -190, 70, 190)
      c.fillRect(-190, -190, 130, 46)
      c.beginPath()
      c.arc(-24.6, -132, 23, 0, Math.PI * 2)
      c.fillStyle = '#36626b'
      c.fill()
      c.fillStyle = '#709ba7'
      c.fillRect(-34, -142, 20, 20)
    }
    front.forEach((a, i) => {
      const b = front[(i + 1) % front.length]
      const length = distance(a, b)
      if (length < 63) return
      c.save()
      c.translate(a.x, a.z)
      c.rotate(Math.atan2(b.z - a.z, b.x - a.x))
      // Allow a setback on the corners and group roofs by street frontage.
      const count = Math.max(1, Math.round(length / (coast ? 60 : 31 + random() * 19)))
      const lot = length / count
      for (let j = 0; j < count; j++) {
        const x = j * lot + 3
        const t = (j + 0.5) / count
        if (plaza && (a.x + (b.x - a.x) * t > -61 || a.z + (b.z - a.z) * t < -150)) continue
        const green = random() < (coast ? 0.31 : 0.06)
        const depth = (coast ? 40 : 23) * (0.8 + random() * 0.65)
        c.fillStyle = green ? '#1b484a' : roofs[Math.floor(random() * roofs.length)]
        c.fillRect(x, 3, lot - 6, depth)
        if (random() < 0.45) c.fillRect(x, depth, lot * 0.48, 12)
        if (coast && random() < 0.78) {
          // Deep harbour lots with long, parallel sheds set back from the road.
          c.fillStyle = '#263e55'
          const h = 26 + random() * 54
          c.fillRect(x, depth + 11, lot * 0.38, h)
          c.fillRect(x + lot * 0.5, depth + 11, lot * 0.38, h)
        }
      }
      c.restore()
    })
    if (!coast) {
      // Larger towers rise behind the shopfronts, with smaller rooftop decks.
      c.translate(center.x, center.z)
      c.rotate(random() * 0.45 - 0.225)
      const gap = 5 + random() * 6
      for (const x of [-37, gap]) {
        if (plaza && x > 0) continue
        const w = 22 + random() * 16
        for (let z = -37; z < 24;) {
          const h = Math.min(43 - z, 23 + random() ** 2 * 51)
          c.fillStyle = roofs[Math.floor(random() * roofs.length)]
          c.fillRect(x, z, w, h)
          if (random() < 0.53) {
            c.fillStyle = '#4b6481'
            c.fillRect(x + 4, z + 4, w - 10, h * 0.5)
          }
          z += h + gap
        }
      }
    }
    c.restore()
  }
}

export function mapTile() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 2304
  const c = canvas.getContext('2d')!
  c.translate(1152, 1152)
  // Bake once. The city chart and rotating radar sample this same metre-scale tile.
  const water = c.createLinearGradient(-950, -1100, 720, 1100)
  water.addColorStop(0, '#103650')
  water.addColorStop(1, '#081e38')
  c.fillStyle = water
  c.fillRect(-1152, -1152, 2304, 2304)
  c.lineJoin = 'round'
  c.lineCap = 'round'
  c.lineWidth = 1.6
  c.strokeStyle = '#84b4e02b'
  c.beginPath()
  for (let i = -960; i <= 960; i += 192) {
    c.moveTo(-1152, i)
    c.lineTo(1152, i)
    c.moveTo(i, -1152)
    c.lineTo(i, 1152)
  }
  c.stroke()
  const shoreline = new Path2D()
  writePath(shoreline, blocks.find((b) => b.sea)!.outline)
  shoreline.closePath()
  const stroke = (path: Path2D, width: number, color: string) => {
    c.lineWidth = width
    c.strokeStyle = color
    c.stroke(path)
  }
  for (const width of [154, 99, 55]) stroke(shoreline, width, '#4fccea18')
  c.save()
  c.clip(shoreline)
  c.fillStyle = '#172c42'
  c.fill(shoreline)
  stroke(shoreline, 135, '#19404b')
  stroke(shoreline, 72, '#235053')
  c.restore()
  mapBlocks(c)

  // Keep the access roads separate from the divided waterfront loop.
  const streets = new Path2D()
  const avenues = new Path2D()
  for (const { path, coast, from, to } of roads) {
    if (from.startsWith('o') && to.startsWith('o')) continue // Already traced by the shoreline.
    const axial = path.every((p) => Math.abs(p.x) < 60) || path.every((p) => Math.abs(p.z) < 60)
    writePath(coast || axial ? avenues : streets, path)
  }
  stroke(streets, 30, '#0a1528')
  stroke(avenues, 30, '#0a1528')
  stroke(shoreline, 31, '#0a1528')
  stroke(streets, 15, '#778eae')
  stroke(avenues, HW * 2, '#abc2dd')
  stroke(shoreline, 26, '#9cdeed')
  stroke(shoreline, 5, '#285872')
  return canvas
}
export function flag(c: CanvasRenderingContext2D, x: number, y: number, r: number, selected = true) {
  c.save()
  c.translate(x, y)
  if (selected) {
    c.fillStyle = '#ff206740'
    c.beginPath()
    c.arc(0, 0, r * 1.38, 0, Math.PI * 2)
    c.fill()
  }
  c.fillStyle = selected ? '#ff1664' : '#172341'
  c.shadowColor = '#050414'
  c.shadowBlur = 5
  c.beginPath()
  c.arc(0, 0, r, 0, Math.PI * 2)
  c.fill()
  c.shadowBlur = 0
  c.lineWidth = r * 0.085
  c.strokeStyle = 'white'
  c.stroke()
  c.fillStyle = 'white'
  c.fillRect(-r * 0.5, -r * 0.52, r * 0.1, r * 1.13)
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 3; j++) {
      if ((i + j) % 2 === 0) c.fillRect((-0.4 + 0.25 * i) * r, (-0.51 + 0.25 * j) * r, r * 0.25, r * 0.25)
    }
  c.restore()
}
export function arrow(c: CanvasRenderingContext2D, x: number, y: number, yaw: number, r: number) {
  c.save()
  c.translate(x, y)
  c.rotate(yaw)
  c.scale(r, r)
  c.fillStyle = '#00e4ff'
  c.lineJoin = 'round'
  c.shadowColor = '#08bccc'
  c.shadowBlur = 12
  c.beginPath()
  c.moveTo(0, -1)
  c.lineTo(0.7, 0.81)
  c.lineTo(0, 0.47)
  c.lineTo(-0.7, 0.81)
  c.closePath()
  c.strokeStyle = '#041328'
  c.lineWidth = 0.38
  c.stroke()
  c.shadowBlur = 0
  c.fill()
  c.strokeStyle = '#fff'
  c.lineWidth = 0.12
  c.stroke()
  c.restore()
}
export class Radar {
  canvas = byId('radar') as HTMLCanvasElement
  context = this.canvas.getContext('2d')!
  tile = mapTile()
  location = byId('location')
  lastTime = -100
  draw(car: Car, race: Race | null, time: number, route: Point[]) {
    if (time - this.lastTime < 0.03) return
    this.lastTime = time
    const districtName = district(car)
    if (this.location.textContent !== districtName) this.location.textContent = districtName
    const c = this.context
    c.setTransform(2, 0, 0, 2, 0, 0)
    c.clearRect(0, 0, 224, 224)
    const zoom = 0.327 - 0.083 * clamp(car.speed / 64)
    c.save()
    c.translate(112, 112)
    c.beginPath()
    c.arc(0, 0, 99, 0, Math.PI * 2)
    c.clip()
    c.fillStyle = '#0b243c'
    c.fillRect(-100, -100, 200, 200)
    c.save()
    c.rotate(-car.yaw)
    c.scale(zoom, zoom)
    c.translate(-car.x, -car.z)
    c.drawImage(this.tile, -1152, -1152)
    const path = race ? race.route.points : route
    if (path.length) {
      c.beginPath()
      writePath(c, path)
      c.lineJoin = 'round'
      c.lineCap = 'round'
      c.strokeStyle = race ? '#145269' : '#ffd6e3'
      c.lineWidth = 6 / zoom
      c.stroke()
      c.strokeStyle = race ? '#37eeff' : '#ff1664'
      c.lineWidth = 3.9 / zoom
      c.stroke()
    }
    c.restore()
    const shade = c.createRadialGradient(0, 0, 55, 0, 0, 99)
    shade.addColorStop(0, '#030b1b00')
    shade.addColorStop(1, '#030b1b9e')
    c.fillStyle = shade
    c.fillRect(-100, -100, 200, 200)
    const cone = c.createLinearGradient(0, -70, 0, 0)
    cone.addColorStop(0, '#3befff00')
    cone.addColorStop(1, '#3befff85')
    c.fillStyle = cone
    c.beginPath()
    c.moveTo(0, 0)
    c.lineTo(-39, -70)
    c.lineTo(39, -70)
    c.fill()
    const mapPos = (p: Point) => {
      const x = p.x - car.x,
        y = p.z - car.z,
        a = -car.yaw
      return [zoom * (x * Math.cos(a) - y * Math.sin(a)), zoom * (x * Math.sin(a) + y * Math.cos(a))]
    }
    // Fade the flag before it obscures the car's heading at a gate or start.
    const marker = (p: Point, r: number) => {
      const d = distance(car, p) * zoom
      if (d > 99 + r || d <= 10 + r) return
      const [x, y] = mapPos(p)
      c.globalAlpha = clamp((d - 10 - r) / 8)
      flag(c, x, y, r)
      c.globalAlpha = 1
    }
    if (!race) {
      for (const r of races) marker(r.start, 12)
    } else {
      const p = race.route.gates[race.next]
      if (p) marker(p, 9.4)
      for (const a of race.rivals) {
        const [x, y] = mapPos(a)
        c.fillStyle = '#ff246f'
        c.strokeStyle = '#fff'
        c.lineWidth = 1.3
        c.beginPath()
        c.arc(x, y, 4, 0, Math.PI * 2)
        c.fill()
        c.stroke()
      }
    }
    arrow(c, 0, 0, 0, 13.5)
    c.restore()
    c.save()
    c.translate(112, 112)
    c.lineWidth = 9
    c.strokeStyle = '#050e20b3'
    c.beginPath()
    c.arc(0, 0, 103, 0, Math.PI * 2)
    c.stroke()
    c.lineWidth = 1.5
    c.strokeStyle = '#d7f2ff9c'
    c.beginPath()
    c.arc(0, 0, 99, 0, Math.PI * 2)
    c.stroke()
    c.rotate(-car.yaw)
    for (let i = 0; i < 48; i++) {
      c.rotate(Math.PI / 24)
      c.strokeStyle = i % 3 === 2 ? '#ffffffca' : '#ffffff55'
      c.lineWidth = i % 3 === 2 ? 1.35 : 1
      c.beginPath()
      c.moveTo(0, -102.5)
      c.lineTo(0, i % 3 === 2 ? -107.5 : -104)
      c.stroke()
    }
    c.translate(0, -99)
    c.rotate(car.yaw)
    c.fillStyle = '#0b1121'
    c.beginPath()
    c.arc(0, 0, 11, 0, Math.PI * 2)
    c.fill()
    c.lineWidth = 1.5
    c.strokeStyle = '#69ebff'
    c.stroke()
    c.font = '800 14px Barlow'
    c.fillStyle = '#fff'
    c.textAlign = 'center'
    c.fillText('N', 0, 4.5)
    c.restore()
  }
}
