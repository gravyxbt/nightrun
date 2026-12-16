import './style.css'
import { Drift } from './drift.ts'
import { Car, CarFrame, PHYSICS_STEP as step } from './physics.ts'
import { GameView, graphicsModes, type GraphicsMode } from './gameView.ts'
import { Traffic } from './traffic.ts'
import { confine, distance, nearestRoad, SPAWN, type Point } from './world.ts'
import { Controls, type PadAction } from './input.ts'
import { GameAudio } from './sound.ts'
import { Race, races } from './races.ts'
import { Hud, get, type Panel } from './hud.ts'
import { paints } from './vehicle.ts'
import { solid } from './assets.ts'
import { routeTo } from './navigation.ts'
import { logo } from './icons.ts'

type Pose = Point & { yaw: number }
type Settings = { graphics: GraphicsMode; imperial: boolean; muted: boolean; color: number; best: number[]; driftBest: number }
function loadSettings(): Settings {
  let data: Partial<Settings> = {}
  try {
    data = JSON.parse(localStorage.getItem('nightrun:1') || '{}') || {}
  } catch {}
  return {
    graphics: graphicsModes.find((v)=>v===data.graphics) ?? 'Auto',
    driftBest: Number(data.driftBest) || 0,
    imperial: !!data.imperial,
    muted: !!data.muted,
    color: paints[data.color ?? 0] ? (data.color ?? 0) : 0,
    best: Array.isArray(data.best) ? data.best : [],
  }
}

class Game {
  car = new Car()
  carFrame = new CarFrame()
  drift = new Drift()
  view = new GameView(get('game') as HTMLCanvasElement)
  traffic = new Traffic()
  audio = new GameAudio()
  hud = new Hud()
  controls = new Controls((action) => this.pad(action))
  settings = loadSettings()
  race: Race | null = null
  panel: Panel = null
  gps: Point[] = []
  target = -1
  lastRoute = SPAWN
  lastFrame = 0
  time = 0
  accumulator = 0
  started = false
  record = false
  dirty = true
  orbitStart = 0
  orbitPointer: number | null = null
  frames = 0
  frameSeconds = 0
  steady = 0
  async start() {
    this.hud.graphics = this.settings.graphics
    if(this.settings.graphics!=='Auto')this.view.graphics(this.settings.graphics)
    const loading=get('loading')
    const progress=(n:number)=>loading.style.setProperty('--loaded',String(n))
    const initializing = this.view.init(progress)
    this.audio.prepare()
    await initializing
    this.hud.best = this.settings.best
    this.hud.driftBest = this.settings.driftBest
    this.hud.imperial = this.settings.imperial
    this.audio.setMuted(this.settings.muted)
    this.hud.setMuted(this.settings.muted)
    this.paint(this.settings.color)
    this.teleport(SPAWN)
    this.listen()
    this.tick(performance.now())
    progress(1)
    loading.style.opacity = '0'
    window.setTimeout(() => get('loading').remove(), 400)
    Object.assign(window, { ready: true })
    if (import.meta.env.DEV) Object.assign(window, { game: this, view: this.view, car: this.car })
  }
  save() {
    try {
      localStorage.setItem('nightrun:1', JSON.stringify(this.settings))
    } catch {}
  }
  paint(i: number) {
    this.settings.color = i
    this.view.player.color.copy(solid(paints[i][1]))
    this.dirty = true
  }
  pause(which: Panel) {
    this.panel = which
    this.audio.setPaused(!!which)
    this.controls.clear()
    this.view.garage = which === 'garage'
    this.view.rear = false
    this.view.orbit = 0
    this.orbitPointer = null
    this.hud.gpsTarget = this.target
    this.hud.panel(which, this.car, this.race, this.settings.color, this.record)
    this.carFrame.capture(this.car)
    this.accumulator = 0
    this.dirty = true
    if (!which) (document.activeElement as HTMLElement)?.blur()
  }
  teleport(p: Pose) {
    this.car.reset(p.x, p.z, p.yaw)
    this.accumulator = 0
    this.carFrame.capture(this.car)
    this.drift.reset()
    this.view.camYaw = p.yaw
    this.view.shake = this.view.orbit = 0
    this.view.trails.reset()
    this.lastRoute = { x: 1e6, z: 1e6, yaw: 0 }
    this.dirty = true
  }
  startRace(index: number) {
    const route = races[index]
    this.race = new Race(route)
    this.target = -1
    this.gps = []
    this.record = false
    this.teleport(route.start)
    this.started = true
    this.pause(null)
    this.audio.cue('tick')
  }
  pad(action: PadAction) {
    if (!this.panel) {
      if (action === 'up') this.action('map')
      else if (['pause', 'camera', 'reset', 'join'].includes(action)) this.action(action)
      return
    }
    if (action === 'pause' || action === 'back') {
      this.action('resume')
      return
    }
    const delta = action === 'up' || action === 'left' ? -1 : action === 'down' || action === 'right' ? 1 : 0
    if (this.panel === 'map') {
      if (delta) this.action('select', (this.hud.mapSelected + delta + races.length) % races.length)
      else if (action === 'accept') this.action('start')
      else if (action === 'reset') this.action('gps')
    } else if (this.panel === 'garage') {
      if (delta) this.action('paint', (this.settings.color + delta + paints.length) % paints.length)
      else if (action === 'accept') this.action('resume')
    } else {
      const options = Array.from(
        this.hud.menu.querySelectorAll<HTMLButtonElement>('.option,.settings button'),
      )
      const current = Math.max(0, options.indexOf(document.activeElement as HTMLButtonElement))
      if (delta) options[(current + delta + options.length) % options.length]?.focus()
      if (action === 'accept') options[current]?.click()
    }
  }
  action(name: string, index = 0) {
    const { car, view, hud, settings } = this
    const race = this.race
    if (name !== 'sound' && name !== 'pause') this.audio.cue('ui')
    switch (name) {
      case 'pause':
      case 'resume':
        if (this.panel === 'finish') this.action('free')
        else this.pause(this.panel || name === 'resume' ? null : 'pause')
        break
      case 'pauseMenu':
        this.pause('pause')
        break
      case 'free':
        this.race = null
        this.teleport(nearestRoad(this.car, this.car.yaw))
        this.pause(null)
        break
      case 'map':
        if (race) {
          this.pause(this.panel ? null : 'pause')
          break
        }
        if (this.panel === 'map') this.pause(null)
        else {
          if (this.target >= 0) hud.mapSelected = this.target
          this.pause('map')
        }
        break
      case 'select':
        hud.mapSelected = index
        this.pause('map')
        break
      case 'start':
        this.startRace(hud.mapSelected)
        break
      case 'event':
        if (!race && hud.marker >= 0) {
          hud.mapSelected = hud.marker
          this.pause('map')
        }
        break
      case 'join':
        if (!race && hud.near >= 0) this.startRace(hud.near)
        break
      case 'retry':
        if (race) this.startRace(races.indexOf(race.route))
        break
      case 'gps':
        if (this.target === hud.mapSelected) {
          this.target = -1
          this.gps = []
          this.pause(null)
          hud.toast('Route cleared')
          break
        }
        this.target = hud.mapSelected
        this.lastRoute = { x: 1e6, z: 1e6, yaw: 0 }
        this.pause(null)
        hud.toast('Route set · ' + races[this.target].name)
        break
      case 'garage':
        if (!race) this.pause(this.panel === 'garage' ? null : 'garage')
        break
      case 'paint':
        this.paint(index)
        this.save()
        hud.panel('garage', car, race, settings.color)
        break
      case 'reset':
        if (this.panel === 'finish') break
        this.teleport(race ? race.resetPoint() : nearestRoad(car, car.yaw))
        if (this.panel) this.pause(null)
        else this.controls.syncHeld()
        hud.toast(race ? 'Back to checkpoint' : 'Car reset')
        break
      case 'sound':
        settings.muted = !settings.muted
        this.audio.setMuted(settings.muted)
        hud.setMuted(settings.muted)
        hud.toast(settings.muted ? 'Sound off' : 'Sound on')
        this.save()
        break
      case 'camera':
        if (this.panel) break
        view.mode = (view.mode + 1) % 3
        view.orbit = 0
        hud.toast(['Chase camera', 'Wide camera', 'Hood camera'][view.mode])
        break
      case 'graphics': {
        const next = (graphicsModes.indexOf(settings.graphics)+1)%graphicsModes.length
        hud.graphics = settings.graphics = graphicsModes[next]
        view.graphics(settings.graphics)
        this.frameSeconds=this.steady=this.frames=0
        this.save()
        const label=hud.menu.querySelector('[data-act="graphics"] b')
        if(label) label.textContent=settings.graphics
        this.dirty=true
        break
      }
      case 'units':
        hud.imperial = settings.imperial = !settings.imperial
        this.save()
        this.pause('pause')
        break
      case 'controls':
        this.pause(this.panel === 'controls' ? null : 'controls')
        break
      case 'full':
        if (document.fullscreenElement) void document.exitFullscreen()
        else if (document.fullscreenEnabled)
          void document.documentElement.requestFullscreen().catch(() => this.unsupported())
        else this.unsupported()
    }
  }
  unsupported() {
    const btn = document.querySelector<HTMLElement>('[data-act="full"]')
    if (btn) btn.textContent = 'Fullscreen unavailable'
  }
  listen() {
    window.addEventListener('resize', () => {
      this.hud.resize()
      this.view.resize()
      this.dirty = true
    })
    const unlock = () => {
      try {
        this.audio.unlock()
      } catch {
        /* Audio is optional in embedded browsers. */
      }
    }
    window.addEventListener('pointerdown', unlock, { passive: true })
    document.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')
      if (el) {
        this.action(el.dataset.act!, Number(el.dataset.index ?? 0))
        el.blur()
        return
      }
      if ((e.target as HTMLElement).id === 'citymap') {
        const box = (e.target as HTMLElement).getBoundingClientRect()
        const p = {
          x: ((e.clientX - box.left) / box.width - 0.5) * 2304,
          z: ((e.clientY - box.top) / box.height - 0.5) * 2304,
        }
        const choices = races.map((r) => distance(p, r.start))
        this.action('select', choices.indexOf(Math.min(...choices)))
      }
    })
    const canvas = get('game')
    for (const surface of [canvas, this.hud.menu]) {
      surface.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || e.target !== surface) return
        if (surface === canvas ? this.view.mode === 2 : !this.view.garage) return
        surface.setPointerCapture(e.pointerId)
        this.orbitPointer = e.pointerId
        this.orbitStart = e.clientX - (this.view.orbit * innerWidth) / 5
      })
      surface.addEventListener('pointermove', (e) => {
        if (e.pointerId === this.orbitPointer) {
          this.view.orbit = ((e.clientX - this.orbitStart) * 5) / innerWidth
          this.dirty = true
        }
      })
      surface.addEventListener('lostpointercapture', () => (this.orbitPointer = null))
    }
    window.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
      unlock()
      if (['Escape', 'KeyP'].includes(e.code)) {
        e.preventDefault()
        this.action('pause')
        return
      }
      if (e.code === 'Enter' && (e.target as HTMLElement)?.closest('button')) return
      if (e.code === 'KeyV') {
        this.action('sound')
        return
      }
      if (e.code === 'KeyM' && this.panel !== 'finish') {
        this.action('map')
        return
      }
      if (e.code === 'KeyH' && this.panel !== 'finish') {
        this.action('controls')
        return
      }
      if (e.code === 'KeyG' && this.panel !== 'finish') {
        this.action('garage')
        return
      }
      if (
        (this.panel === 'pause' || this.panel === 'finish') &&
        (e.code === 'ArrowDown' || e.code === 'ArrowUp')
      ) {
        e.preventDefault()
        this.pad(e.code === 'ArrowUp' ? 'up' : 'down')
        return
      }
      if (this.panel === 'map') {
        if (e.code === 'Enter') this.action('start')
        if (e.code === 'ArrowUp' || e.code === 'ArrowDown')
          this.action('select', (this.hud.mapSelected + (e.code === 'ArrowUp' ? 2 : 1)) % 3)
        return
      }
      if (this.panel === 'garage' && (e.code === 'ArrowRight' || e.code === 'ArrowLeft')) {
        this.action(
          'paint',
          (this.settings.color + (e.code === 'ArrowRight' ? 1 : paints.length - 1)) % paints.length,
        )
        return
      }
      if (this.panel === 'finish' && e.code === 'Enter') {
        this.action('retry')
        return
      }
      if (this.panel && this.panel !== 'pause') return
      if (e.code === 'KeyR') this.action('reset')
      if (this.panel) return
      if (e.code === 'KeyE') this.action('join')
      if (e.code === 'KeyC') this.action('camera')
      if (e.code === 'KeyQ') this.view.rear = true
    })
    window.addEventListener('keyup', (e) => {
      if (e.code === 'KeyQ') this.view.rear = false
    })
    const onBackground = () => {
      this.view.rear = false
      if (!this.panel && (this.started || this.race)) this.pause('pause')
      this.audio.setPaused(true)
    }
    window.addEventListener('blur', onBackground)
    window.addEventListener('focus', () => this.audio.setPaused(!!this.panel))
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) onBackground()
      else {
        this.lastFrame = 0
        this.audio.setPaused(!!this.panel)
      }
    })
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      onBackground()
    })
    canvas.addEventListener('webglcontextrestored', () => {
      this.view.lastProbe = { x: 1e5, z: 1e5 }
      this.dirty = true
    })
  }
  finish(race: Race) {
    const i = races.indexOf(race.route)
    this.record = !this.settings.best[i] || this.settings.best[i] > race.time
    if (this.record) {
      this.settings.best[i] = race.time
      this.save()
    }
    this.audio.cue('finish')
    this.pause('finish')
  }
  tick = (now: number) => {
    requestAnimationFrame(this.tick)
    const dt = this.lastFrame ? Math.min(0.1, Math.max(0, (now - this.lastFrame) * 0.001)) : 1 / 60
    this.lastFrame = now
    const input = this.controls.read()
    const { car, race, view, hud, traffic, audio } = this
    if (this.panel && !this.dirty) return
    const frame = this.panel ? 0 : dt
    this.time += frame
    if (!this.panel) {
      this.accumulator += frame
      let hit = 0
      while (this.accumulator + 1e-10 >= step && !this.panel) {
        this.accumulator = Math.max(0, this.accumulator - step)
        const drive = this.controls.sample(now - this.accumulator * 1000, input)
        if (drive.throttle || drive.brake || drive.boost) this.started = true
        if (!race || race.time >= 0) {
          this.carFrame.capture(car)
          car.step(step, drive)
          let impact = confine(car)
          if (!race) {
            impact = Math.max(impact, traffic.step(step, car))
            if (traffic.honk !== null) audio.horn(traffic.honk)
            const bank = this.drift.step(car, step, impact)
            if (bank) {
              const best = bank > this.settings.driftBest
              if (best) {
                hud.driftBest = this.settings.driftBest = bank
                this.save()
              }
              hud.toast((best ? 'Best drift' : 'Drift') + ' · ' + bank.toLocaleString('en-US') + ' pts')
            }
          }
          // Scoring sees each contact once. Camera, particles and sound use
          // the strongest hit in this render frame.
          hit = Math.max(hit, impact)
        }
        if (race) {
          const gate = race.next,
            before = Math.ceil(-race.time)
          race.step(step, car)
          if (before > 0 && Math.ceil(-race.time) !== before) audio.cue(race.time >= 0 ? 'go' : 'tick')
          if (race.finished) {
            this.finish(race)
            break
          }
          if (gate !== race.next) audio.cue('checkpoint')
        }
      }
      if (hit > 2) {
        view.shake = Math.min(0.18, hit * 0.009)
        view.trails.impact(car, hit)
        audio.impact(hit)
      }
      if (this.orbitPointer === null) view.orbit *= Math.exp(-frame * 6.6)
      if (!race && this.target >= 0 && distance(this.lastRoute, car) > 8) {
        this.lastRoute = { x: car.x, z: car.z, yaw: car.yaw }
        const dest = races[this.target].start
        if (distance(car, dest) < 18) {
          this.target = -1
          this.gps = []
        } else this.gps = routeTo(car, dest)
      }
      audio.update(car, dt)
    }
    const visible = race
      ? []
      : traffic.cars.filter((t) => distance(t, car) < 253).sort((a, b) => distance(a, car) - distance(b, car))
    view.render(this.carFrame.sample(car, this.accumulator), visible, frame, race)
    if (!this.panel)
      hud.update(car, race, view.camera, this.time, this.gps, this.target, this.started, this.drift)
    this.dirty = false
    if (!this.panel) this.adapt(dt)
  }
  // Use sustained frame times, excluding first shader compilation and tab switches.
  adapt(dt: number) {
    if (dt > .099 || dt <= 0 || this.time < 1.5 || document.hidden || this.view.preset !== 'Auto') return
    this.frames++
    this.frameSeconds += Math.min(dt,.05)
    if (this.frames < 90) return
    const average=this.frameSeconds/this.frames
    this.frames=this.frameSeconds=0
    // Account for persistent 19–20 ms frames as well as missed refreshes.
    // Back off promptly under load but recover slowly to avoid oscillating.
    if (average>.01825 && this.view.quality > .63) {
      this.steady=0
      const step=average > .026 ? .145 : .08
      this.view.quality=Math.max(.63,this.view.quality-step)
      this.view.resize()
    } else if (average>.01695) this.steady=0
    else if (this.view.quality<1 && ++this.steady>=10) {
      this.steady=0
      this.view.quality=Math.min(1,this.view.quality+.04)
      this.view.resize()
    }
  }
}

get('loading').innerHTML = `<div class="intro">${logo}
  <small>Shinsei City</small>
  <div class="load-track" role="status" aria-label="Loading Shinsei City"></div></div>`
async function boot() {
  await new Game().start()
}
boot().catch((error) => {
  console.error(error)
  get('loading').innerHTML = `<div class="intro">${logo}<small>Couldn’t load the city. Check WebGL 2 and reload.</small></div>`
})
