import * as T from 'three'
import { icon, logo, type IconName } from './icons.ts'
import { Dial, Radar, arrow, flag, instruments, writePath } from './instruments.ts'
import type { Car } from './physics.ts'
import { races, type Race } from './races.ts'
import type { Drift } from './drift.ts'
import { paints } from './vehicle.ts'
import { angleDiff, clamp, distance, type Point } from './world.ts'

export const get = (id: string) => document.getElementById(id)!
const key = (k: string) => `<kbd>${k}</kbd>`
const action = (a: string, label: string, img: IconName, shortcut: string) =>
  `<button class="round" data-act="${a}" aria-label="${label}" title="${label} (${shortcut})">${icon(img)}</button>`
const drive = (id: string, label: string, img: IconName) =>
  `<button class="pedal" data-drive="${id}" aria-label="${label}">${icon(img, 32)}</button>`
const option = (act: string, name: string, glyph: IconName, hint: string, primary = false) =>
  `<button class="option ${primary ? 'primary' : ''}" data-act="${act}">${icon(glyph, 20)} ${name} ${hint ? key(hint) : ''}</button>`

function courseOutline(points: Point[]) {
  const xs = points.map((p) => p.x)
  const zs = points.map((p) => p.z)
  const x = Math.min(...xs),
    z = Math.min(...zs)
  const box = [x, z, Math.max(...xs) - x, Math.max(...zs) - z].join(' ')
  const line = points.map((p) => Math.round(p.x) + ',' + Math.round(p.z)).join(' ')
  return `<svg class="course" viewBox="${box}" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="${line}"/></svg>`
}

function layout() {
  return `
  <div id="overlay">
    <div id="brand">${logo}<div class="locator">${icon('pin', 16)}<span id="location">Shinsei District</span></div></div>
    <nav id="shortcuts">${action('sound', 'Mute sound', 'volume', 'V')}${action('camera', 'Change camera', 'camera', 'C')}${action('pause', 'Pause', 'pause', 'Esc')}</nav>
    <button id="mini" aria-label="City map and races" title="City map and races (M)" data-act="map"><canvas width="448" height="448" id="radar"></canvas></button>
    ${instruments()}
    <div id="hints">
      <div>${['W', 'A', 'S', 'D'].map(key).join('')}<span>Drive</span></div>
      <div>${key('Space')}<span>Drift</span></div>
      <div>${key('Shift')}<span>Nitro</span></div>
      <div>${key('M')}<span>Map</span></div>
    </div>
    <div id="mobile">
      <div class="steering">${drive('left', 'Steer left', 'left')}${drive('right', 'Steer right', 'right')}</div>
      <div class="pedals">${drive('handbrake', 'Handbrake', 'drift')}${drive('boost', 'Nitro', 'boost')}${drive('brake', 'Brake and reverse', 'brake')}${drive('throttle', 'Accelerate', 'gas')}</div>
    </div>
    <button id="event" aria-label="View nearby race" data-act="event" hidden><span class="flag">${icon('flag', 22)}</span><span id="meters"></span></button>
    <div id="racebar" hidden><div><label>Position</label><strong id="pos"></strong><small> / 3</small></div><div><label>Time</label><strong id="elapsed"></strong></div><div><label>Gate</label><strong id="checkpoint"></strong></div></div>
    <div id="go" hidden></div>
    <button id="turn" aria-label="Reset to the last checkpoint" hidden>${icon('bend', 24)}<span></span></button>
    <div id="drift" hidden><label>Drift</label><b></b><strong></strong></div>
    <button id="join" data-act="join" hidden>${key('E')}${icon('flag', 21)}<span></span></button>
    <div id="toast" role="status"></div>
  </div>
  <section id="menu" role="dialog" aria-modal="true" aria-label="Game menu" hidden></section>`
}
export type Panel = 'pause' | 'map' | 'controls' | 'garage' | 'finish' | null
export const stamp = (time: number) => {
  const t = Math.max(0, Math.floor(time * 100))
  return (
    Math.floor(t / 6000) +
    ':' +
    String(Math.floor(t / 100) % 60).padStart(2, '0') +
    '.' +
    String(t % 100).padStart(2, '0')
  )
}
export const ordinal = (place: number) => ['', '1st', '2nd', '3rd'][place]
const stats = (km: number, imperial: boolean) =>
  imperial ? (km * 0.621371).toFixed(2) + ' mi' : km.toFixed(2) + ' km'

export class Hud {
  dial: Dial
  radar: Radar
  event: HTMLElement
  join: HTMLElement
  toastTimer = 0
  driftBest = 0
  mapSelected = 0
  gpsTarget = -1
  best: number[] = []
  imperial = false
  graphics = 'Auto'
  menu: HTMLElement
  near = -1
  marker = -1
  constructor() {
    get('ui').innerHTML = layout()
    this.menu = get('menu')
    this.dial = new Dial()
    this.radar = new Radar()
    this.event = get('event')
    this.join = get('join')
    this.resize()
  }
  resize() {
    document.documentElement.style.setProperty(
      '--scale',
      String(clamp(Math.min(innerWidth / 1360, innerHeight / 840), 0.69, 1.45)),
    )
  }
  setMuted(muted: boolean) {
    const btn = document.querySelector<HTMLElement>('[data-act="sound"]')!
    btn.innerHTML = icon(muted ? 'mute' : 'volume')
    btn.ariaLabel = muted ? 'Enable sound' : 'Mute sound'
    btn.title = btn.ariaLabel + ' (V)'
  }
  toast(text: string) {
    const target = get('toast')
    target.textContent = text
    target.classList.add('visible')
    clearTimeout(this.toastTimer)
    this.toastTimer = window.setTimeout(() => target.classList.remove('visible'), 1500)
  }
  update(
    car: Car,
    race: Race | null,
    camera: T.Camera,
    time: number,
    route: Point[],
    target: number,
    started: boolean,
    drift: Drift,
  ) {
    this.dial.update(car, this.imperial)
    this.radar.draw(car, race, time, route)
    get('hints').classList.toggle('hidden', started || !!race)
    const racebar = get('racebar'),
      go = get('go')
    racebar.hidden = !race
    if (race) {
      const progress = Math.round(100 * clamp(race.travelled / race.route.length)) + '%'
      if (racebar.style.getPropertyValue('--progress') !== progress)
        racebar.style.setProperty('--progress', progress)
    }
    this.near = -1
    const turn = get('turn'),
      score = get('drift')
    turn.hidden = true
    const points = drift.score
    score.hidden = !!race || points === 0
    if (!score.hidden) {
      score.querySelector('b')!.textContent = points.toLocaleString('en-US')
      score.querySelector('strong')!.textContent = '×' + drift.multiplier
    }
    let label = '',
      p: Point | undefined,
      dist = Infinity
    if (race) {
      const r = race.route
      get('pos').textContent = String(race.place)
      get('elapsed').textContent = stamp(race.time)
      get('checkpoint').textContent = Math.min(race.next + 1, r.gates.length) + ' / ' + r.gates.length
      go.hidden = race.time > 0.86
      if (!go.hidden) {
        const cue = race.time < 0 ? Math.ceil(-race.time).toString() : 'GO'
        if (go.textContent !== cue) {
          go.textContent = cue
          go.dataset.cue = cue
        }
        // Use simulation time so pausing also freezes the launch animation.
        const t = race.time - Math.floor(race.time)
        go.style.scale = String(1 + 0.29 * Math.exp(-t * 15))
        go.style.opacity = String(1 - clamp((t - 0.58) / 0.28))
      }
      if (race.time > 1 && (race.wrongWay || race.bend)) {
        turn.hidden = false
        if (race.wrongWay) turn.dataset.act = 'reset'
        else delete turn.dataset.act
        turn.className =
          (race.wrongWay ? 'lost' : race.brakeForTurn ? 'slow' : '') + (!race.bend?.right ? ' left' : '')
        const meters = Math.max(0, (race.bend?.at ?? 0) - race.travelled)
        const text = this.imperial ? Math.round(meters * 3.28084) + ' ft' : Math.round(meters) + ' m'
        turn.querySelector('span')!.textContent = race.wrongWay
          ? matchMedia('(pointer: coarse)').matches
            ? 'Off route · Tap to reset'
            : 'Off route · R to reset'
          : (race.brakeForTurn ? 'Brake  ·  ' : '') + (meters < 10 ? 'Now' : text)
      }
      p = r.gates[race.next]
      if (p) dist = distance(car, p)
      label = race.next === r.gates.length - 1 ? 'Finish' : ''
    } else {
      go.hidden = true
      for (const [i, r] of races.entries()) {
        const d = distance(r.start, car)
        if (d < 22 && d < dist) this.near = i
        if (d < dist && (target === i || target === -1 || d < 24)) {
          p = r.start
          dist = d
          this.marker = i
        }
      }
      if (dist > 355 && target < 0) p = undefined
    }
    this.join.hidden = this.near < 0
    if (this.near >= 0) this.join.querySelector('span')!.textContent = 'Race · ' + races[this.near].name
    this.event.hidden = true
    if (p && this.near < 0 && dist > 11 && (!race || race.time > 0.9)) {
      const world = new T.Vector3(p.x, race ? 6.6 : 4.1, p.z).project(camera)
      const behind = world.z >= 1
      if (!race && (behind || Math.abs(world.x) > 0.91 || world.y < -0.62)) return
      const dir = angleDiff(Math.atan2(p.x - car.x, car.z - p.z), car.yaw)
      const edge = behind || Math.abs(world.x) > 0.92
      const x = edge ? (dir > 0 ? 0.91 : -0.91) : clamp(world.x, -0.87, 0.87)
      const y = edge ? 0.035 : clamp(world.y, -0.11, 0.52)
      this.event.hidden = false
      this.event.style.left = (x + 1) * 50 + '%'
      this.event.style.top = (1 - y) * 50 + '%'
      this.event.classList.toggle('race', !!race)
      const ico = edge ? (dir > 0 ? 'right' : 'left') : race && label !== 'Finish' ? 'gas' : 'flag'
      if (this.event.dataset.ico !== ico) {
        this.event.querySelector('.flag')!.innerHTML = icon(ico, 22)
        this.event.dataset.ico = ico
      }
      const m = this.imperial ? Math.round(dist * 3.28084) + ' ft' : Math.round(dist) + ' m'
      get('meters').textContent = label ? label + ' · ' + m : m
    }
  }
  panel(which: Panel, car: Car, race: Race | null, color: number, record = false) {
    const menu = this.menu
    menu.hidden = !which
    get('overlay').hidden = !!which
    if (!which) {
      menu.replaceChildren()
      return
    }
    if (menu.className !== which) menu.scrollTop = 0
    menu.className = which
    const close = action(which === 'controls' ? 'pauseMenu' : 'resume', 'Return to drive', 'close', 'Esc')
    let html = ''
    if (which === 'pause') {
      html = `<div class="eyebrow">${race ? race.route.name : 'Free roam'}</div><h1>Paused</h1>
        ${option('resume', 'Resume', 'play', 'Esc', true)}
        ${race ? option('retry', 'Restart race', 'retry', '') + option('free', 'Leave race', 'map', '') : option('map', 'City map & races', 'map', 'M') + option('garage', 'Garage', 'car', 'G')}
        ${option('reset', race ? 'Last checkpoint' : 'Reset car', 'retry', 'R')}
        ${option('controls', 'Controls', 'keyboard', 'H')}
        ${!race && this.driftBest ? '<div class="best">Best drift <b>' + this.driftBest.toLocaleString('en-US') + '</b></div>' : ''}
        <div class="settings"><button data-act="graphics" title="Cycle graphics quality">Graphics <b>${this.graphics}</b></button><button data-act="units">Units <b>${this.imperial ? 'MPH' : 'KM/H'}</b></button><button data-act="full">${icon('expand', 15)} Fullscreen</button></div>`
    } else if (which === 'controls') {
      const lines = [
        ['Accelerate', 'W / ↑', 'RT'],
        ['Brake or reverse', 'S / ↓', 'LT'],
        ['Steer', 'A D / ← →', 'Left stick'],
        ['Handbrake', 'Space', 'B'],
        ['Nitro', 'Shift', 'A'],
        ['Change camera', 'C', 'Y'],
        ['Look back', 'Q', '—'],
        ['Reset car', 'R', 'X'],
        ['Map & races', 'M', 'D-pad ↑'],
        ['Enter event', 'E', 'LB'],
        ['Garage', 'G', '—'],
        ['Sound', 'V', '—'],
        ['Pause', 'Esc / P', 'Start'],
      ]
      html = `<div class="eyebrow">Nightrun</div><h1>Controls</h1><div class="bindings">${lines.map(([label, key, pad]) => `<div><span>${label}</span><b>${key}</b><small>${pad}</small></div>`).join('')}</div>
        <p>Brake on red, then coast to “Now”. Tap the handbrake as you turn. Add gas to hold a drift or straighten to recover.</p>
        ${option('resume', 'Drive', 'play', 'Esc', true)}`
    } else if (which === 'map') {
      const r = races[this.mapSelected]
      const best = this.best[this.mapSelected]
      html = `<div class="eyebrow">Shinsei City</div><h1>City map</h1>
        <div class="map-view">
          <div class="chart">
            <canvas id="citymap" width="1200" height="1200" aria-label="Map showing your car and three races"></canvas>
            <span style="left:25%;top:38%">West End</span>
            <span class="central" style="left:60%;top:55.5%">Shinsei</span>
            <span class="central" style="left:39%;top:31.6%">Tower Sq.</span>
            <span style="left:56%;top:21.5%">North Harbor</span>
            <span style="left:46%;top:79%">Minami Pier</span>
            <span style="left:83%;top:54%">Hikari East</span>
          </div>
        <div class="legend"><span>${icon('compass', 16)} You</span><span>${icon('flag', 17)} Race</span></div></div>
        <div class="race-options">${races.map((item, i) => `<button class="race-option ${i === this.mapSelected ? 'selected' : ''}" data-act="select" data-index="${i}" aria-pressed="${i === this.mapSelected}">${courseOutline(item.points)} ${item.name}<small>${stats(item.length / 1000, this.imperial)}</small></button>`).join('')}</div>
        <p>${r.description}</p>
        <div class="best">${icon('stopwatch', 18)}Personal best <b>${best ? stamp(best) : 'No time yet'}</b></div>
        ${option('start', 'Start race', 'flag', 'Enter', true)}
        ${option('gps', this.gpsTarget === this.mapSelected ? 'Clear route' : 'Set route to start', 'pin', '')}`
    } else if (which === 'garage') {
      html = `<div class="garage-model"><div class="eyebrow">Garage &nbsp; / &nbsp; Paint</div><h1>Kairi <em>R</em></h1>
        <div class="car-specs"><span>Twin turbo</span><span>AWD</span><span>6 speed</span></div></div>
        <div class="garage-help">${icon('orbit', 22)} Drag to rotate</div>
        <div class="paint-title"><span id="paint-name">${paints[color][0]}</span><small>0${color + 1} / 0${paints.length}</small></div>
        <div class="swatches">${paints.map(([name, hex], i) => `<button data-act="paint" data-index="${i}" aria-label="${name}" aria-pressed="${i === color}" title="${name}" style="--paint:#${hex.toString(16).padStart(6, '0')}">${i === color ? icon('check', 19) : ''}</button>`).join('')}</div>
        ${option('resume', 'Drive', 'play', 'Esc', true)}`
    } else if (which === 'finish' && race) {
      html = `<div class="eyebrow">${race.route.name} &nbsp; / &nbsp; Finish</div><h1>${ordinal(race.place)} place</h1>
        <div class="time-result">${stamp(race.time)}</div><div class="result-label">${record ? 'New personal best' : 'Race time'}</div>
        <div class="standings">${[
          { name: 'You', time: race.time },
          ...race.rivals.map((r, i) => ({ name: i ? 'Yuki' : 'Ren', time: r.finishTime })),
        ]
          .sort((a, b) => a.time - b.time)
          .map(
            (row, i) =>
              `<div class="${row.name === 'You' ? 'you' : ''}"><small>0${i + 1}</small><b>${row.name}</b><span>${stamp(row.time)}</span></div>`,
          )
          .join('')}</div>
        ${option('retry', 'Race again', 'retry', 'Enter', true)}${option('free', 'Free roam', 'map', 'Esc')}`
    }
    menu.innerHTML = `<div class="panel">${which === 'finish' ? '' : close}${html}</div>`
    if (which === 'map') this.drawMap(car)
  }
  drawMap(car: Car) {
    const canvas = get('citymap') as HTMLCanvasElement
    const c = canvas.getContext('2d')!
    c.translate(600, 600)
    const s = 1200 / 2304
    c.drawImage(this.radar.tile, -600, -600, 1200, 1200)
    c.scale(s, s)
    c.lineJoin = 'round'
    c.lineCap = 'round'
    const selected = races[this.mapSelected]
    // Preserve the street shoulders and crossing roads under the racing line.
    c.beginPath()
    writePath(c, selected.points)
    c.lineWidth = 23
    c.strokeStyle = '#ffdfed'
    c.shadowColor = '#ff1366'
    c.shadowBlur = 13
    c.stroke()
    c.shadowBlur = 0
    c.strokeStyle = '#fc0c59'
    c.lineWidth = 15
    c.stroke()
    // Gate bearings give a stable direction even on the curved expressway.
    c.strokeStyle = '#fff'
    c.lineWidth = 5
    for (let i = 0; i < selected.gates.length - 1; i += 2) {
      const gate = selected.gates[i]
      c.save()
      c.translate(gate.x, gate.z)
      c.rotate(gate.yaw)
      c.beginPath()
      c.moveTo(-7, 5)
      c.lineTo(0, -6)
      c.lineTo(7, 5)
      c.stroke()
      c.restore()
    }
    const finish = selected.points[selected.points.length - 1]
    c.beginPath()
    c.arc(finish.x, finish.z, 22, 0, Math.PI * 2)
    c.fillStyle = '#fff'
    c.fill()
    c.strokeStyle = '#f5155b'
    c.lineWidth = 10
    c.stroke()
    for (const [i, race] of races.entries()) {
      const active = i === this.mapSelected
      flag(c, race.start.x, race.start.z, active ? 67 : 57, active)
    }
    arrow(c, car.x, car.z, car.yaw, 55)
  }
}
