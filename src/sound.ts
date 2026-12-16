import type { Car } from './physics.ts'

const TAU = 2 * Math.PI
const REFERENCE_RPM = 3000
const limit = (n: number) => Math.max(0, Math.min(1, n))
type Cue = 'go' | 'tick' | 'finish' | 'checkpoint' | 'ui'
type Voice = { gain: GainNode; source: AudioBufferSourceNode; filter: BiquadFilterNode }

/**
 * Synthesize two seamless crank-synchronous loops. Each two revolutions have six
 * distinct exhaust events. A slower manifold resonance and a short, bright intake
 * pulse share the same timing, but their mix and filtering vary with engine load.
 */
function engineLoops(context: BaseAudioContext) {
  const seconds = 2
  const length = seconds * context.sampleRate
  const exhaust = context.createBuffer(1, length, context.sampleRate)
  const intake = context.createBuffer(1, length, context.sampleRate)
  const low = exhaust.getChannelData(0),
    high = intake.getChannelData(0)
  const weights = [1, 0.68, 0.93, 0.73, 0.87, 0.59]
  const events = (REFERENCE_RPM / 60) * 3 * seconds
  // Reuse a small bank of cylinder pulses instead of evaluating the
  // resonances for every individual firing on the first key press.
  const pulses = Array.from({ length: 12 }, (_, i) => {
    const n = Math.ceil(context.sampleRate * 0.044)
    const bass = new Float32Array(n),
      overtone = new Float32Array(n)
    for (let j = 0; j < n; j++) {
      const t = j / context.sampleRate
      const rumble = Math.sin(TAU * t * (134 + i * 1.5 + 95 * Math.exp(-770 * t)))
      const body = Math.sin(TAU * 74 * t) * (i % 2 ? 0.06 : 0.94)
      const valve = Math.sin(TAU * t * (522 + i * 3) + 0.3 * Math.sin(1942 * t))
      bass[j] = Math.exp(-148 * t) * (0.52 * rumble + 0.38 * body)
      overtone[j] = Math.exp(-420 * t) * (valve * 0.8 + Math.random() * 0.6 - 0.3)
    }
    return { bass, overtone }
  })
  for (let i = 0; i < events; i++) {
    const start = Math.round(
      ((i + 0.023 * Math.sin((i * TAU) / 3) + 0.044 * Math.random()) * length) / events,
    )
    const strength = weights[i % 6] * (0.82 + Math.random() * 0.36)
    const { bass, overtone } = pulses[(i % 2) + 2 * Math.floor(Math.random() * 6)]
    for (let j = 0; j < bass.length; j++) {
      const index = (start + j) % length
      low[index] += strength * bass[j]
      high[index] += strength * overtone[j]
    }
  }
  for (let i = 0; i < length; i++) {
    low[i] = Math.tanh(low[i] * 1.4)
    high[i] = Math.tanh(high[i] * 1.8)
  }
  return { exhaust, intake }
}

function noiseBuffer(context: BaseAudioContext) {
  const noise = context.createBuffer(2, 2 * context.sampleRate, context.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = noise.getChannelData(channel)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }
  return noise
}

export class GameAudio {
  private context?: AudioContext
  private loops?: ReturnType<typeof engineLoops>
  private chime!: GainNode
  private finishing = false
  private master!: GainNode
  private noise!: AudioBuffer
  private exhaust!: Voice
  private intake!: Voice
  private road!: Voice
  private wind!: Voice
  private scrub!: Voice
  private squeal!: Voice
  private jet!: Voice
  private muted = false
  private paused = false
  private lastGear = 1
  private wasBoosting = false
  private lastLoad = 0
  private lastHit = -1
  private lastHiss = -1
  private lastHorn = -1
  private spool = 0

  prepare() {
    if (typeof AudioContext === 'undefined') return
    try {
      // Opening a new output device can take a few frames. Keep it silent
      // during loading. No source starts until the first user gesture.
      const ctx = (this.context = new AudioContext({ latencyHint: 'interactive' }))
      if (ctx.state === 'running') void ctx.suspend().catch(() => {})
      this.loops = engineLoops(ctx)
      this.noise = noiseBuffer(ctx)
    } catch {
      /* Retry on the first user gesture. */
    }
  }

  /** Invoke on a user gesture. The game remains playable without Web Audio. */
  unlock() {
    if (typeof AudioContext === 'undefined') return
    const ctx = (this.context ??= new AudioContext({ latencyHint: 'interactive' }))
    if (!this.master) {
      this.master = ctx.createGain()
      this.master.gain.value = 0
      const highPass = ctx.createBiquadFilter()
      highPass.type = 'highpass'
      highPass.frequency.value = 31
      this.master.connect(highPass).connect(ctx.destination)
      this.chime = ctx.createGain()
      this.chime.connect(ctx.destination)
      const { exhaust, intake } = this.loops ?? engineLoops(ctx)
      this.loops = undefined
      this.noise ??= noiseBuffer(ctx)
      this.exhaust = this.voice(exhaust, 'lowpass', 900, 0.52)
      this.intake = this.voice(intake, 'lowpass', 1600, 0.56)
      this.road = this.voice(this.noise, 'lowpass', 320, 0.6)
      this.wind = this.voice(this.noise, 'bandpass', 1200, 0.5)
      this.scrub = this.voice(this.noise, 'bandpass', 830, 1.4)
      this.squeal = this.voice(this.noise, 'bandpass', 1240, 13)
      this.jet = this.voice(this.noise, 'bandpass', 2400, 0.8)
      this.setLevel()
    }
    if (this.context.state !== 'running') void this.context.resume().catch(() => {})
  }

  setMuted(muted: boolean) {
    this.muted = muted
    this.setLevel()
  }

  setPaused(paused: boolean) {
    this.paused = paused
    this.setLevel()
  }

  private setLevel() {
    if (!this.context || !this.master) return
    this.chime.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.context.currentTime, 0.015)
    this.master.gain.setTargetAtTime(this.muted || this.paused ? 0 : 0.86, this.context.currentTime, 0.026)
  }

  private voice(buffer: AudioBuffer, type: BiquadFilterType, hz: number, q: number): Voice {
    const ctx = this.context!
    const source = ctx.createBufferSource()
    const filter = ctx.createBiquadFilter()
    const gain = ctx.createGain()
    gain.gain.value = 0
    source.buffer = buffer
    source.loop = true
    filter.type = type
    filter.frequency.value = hz
    filter.Q.value = q
    source.connect(filter).connect(gain).connect(this.master)
    source.start(0, buffer === this.noise ? Math.random() * 2 : 0)
    return { source, filter, gain }
  }

  update(car: Car, dt: number) {
    if (!this.context || !this.master || this.muted || this.paused) return
    const t = this.context.currentTime
    const load = car.throttle
    const rpm = car.rpm * (1 + Math.sin(8.7 * t) * 0.002 + Math.sin(17.2 * t) * 0.0028)
    const rev = limit((rpm - 900) / 7000)
    const speed = limit(car.speed / 80)
    const slip = car.slip
    this.spool += (load * rev - this.spool) * (1 - Math.exp(-7 * dt))

    const pitch = rpm / REFERENCE_RPM
    this.exhaust.source.playbackRate.setTargetAtTime(pitch, t, 0.026)
    this.intake.source.playbackRate.setTargetAtTime(pitch, t, 0.023)
    this.exhaust.filter.frequency.setTargetAtTime(520 + 980 * rev + 960 * load, t, 0.06)
    this.intake.filter.frequency.setTargetAtTime(850 + 2150 * rev + 930 * load, t, 0.06)
    this.exhaust.gain.gain.setTargetAtTime(0.047 + rev * 0.04 + load * 0.097, t, 0.048)
    this.intake.gain.gain.setTargetAtTime(0.009 + rev * 0.027 + load * 0.069, t, 0.05)

    this.road.filter.frequency.setTargetAtTime(150 + 370 * speed, t, 0.08)
    this.road.gain.gain.setTargetAtTime(0.36 * speed, t, 0.055)
    this.wind.gain.gain.setTargetAtTime(0.145 * speed * speed, t, 0.08)
    this.scrub.gain.gain.setTargetAtTime(0.38 * slip, t, 0.025)
    this.squeal.gain.gain.setTargetAtTime(0.95 * slip * slip, t, 0.055)
    this.squeal.filter.frequency.setTargetAtTime(
      780 + 385 * speed + 170 * slip + 53 * Math.sin(20 * t),
      t,
      0.015,
    )
    this.jet.gain.gain.setTargetAtTime(this.spool * 0.057 + 0.14 * car.boostFlow, t, 0.079)
    this.jet.filter.frequency.setTargetAtTime(1300 + 2200 * this.spool, t, 0.06)

    // Keep a feathered trigger from repeatedly playing the ignition burst.
    const firing = car.boostFlow > (this.wasBoosting ? 0.06 : 0.24)
    if (firing && !this.wasBoosting) {
      this.burst(0.29, 0.64, 430, 4270)
      this.note(150, 51, 0.22, 0.45)
    }
    if (car.gear > this.lastGear && this.lastGear > 0 && load > 0.4) {
      this.note(112, 55, 0.11, 0.14)
      this.burst(0.22, 0.145, 1300, 250)
    } else if (this.lastLoad >= 0.35 && load < 0.35 && this.spool > 0.4 && t - this.lastHiss > 0.45) {
      this.lastHiss = t
      this.burst(0.31 * this.spool, 0.48, 4800, 880)
    }
    this.wasBoosting = firing
    this.lastGear = car.gear
    this.lastLoad = load
  }

  private envelope(volume: number, start: number, duration: number, pan = 0) {
    const gain = this.context!.createGain()
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(volume, start + 0.008)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    if (pan) {
      const panner = this.context!.createStereoPanner()
      panner.pan.value = Math.max(-1, Math.min(1, pan))
      gain.connect(panner).connect(this.master)
    } else gain.connect(this.finishing ? this.chime : this.master)
    return gain
  }

  private burst(volume: number, duration: number, from: number, to: number) {
    const ctx = this.context!,
      start = ctx.currentTime
    const source = ctx.createBufferSource()
    source.buffer = this.noise
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = 0.65
    filter.frequency.setValueAtTime(from, start)
    filter.frequency.exponentialRampToValueAtTime(to, start + duration)
    source.connect(filter).connect(this.envelope(volume, start, duration))
    source.start(start, Math.random(), duration)
  }

  private note(from: number, to: number, volume: number, duration: number, delay = 0, pan = 0) {
    const ctx = this.context!,
      start = ctx.currentTime + delay
    const osc = ctx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(from, start)
    osc.frequency.exponentialRampToValueAtTime(to, start + duration)
    osc.connect(this.envelope(volume, start, duration, pan))
    osc.start(start)
    osc.stop(start + duration)
  }

  impact(speed: number) {
    if (!this.context || !this.master || speed < 2.2 || this.muted || this.paused) return
    const t = this.context.currentTime
    if (t - this.lastHit < 0.13) return
    this.lastHit = t
    const weight = Math.min(1, speed / 20)
    this.note(122, 38, 0.3 * weight, 0.38)
    this.burst(0.58 * weight, 0.18 + weight * 0.49, 2700, 90)
    this.burst(0.54 * weight, 0.31, 380, 70)
  }

  horn(pan = 0) {
    if (
      !this.context ||
      !this.master ||
      this.muted ||
      this.paused ||
      this.context.currentTime - this.lastHorn < 1.8
    )
      return
    this.lastHorn = this.context.currentTime
    this.note(418, 394, 0.085, 0.57, 0, pan)
    this.note(518, 499, 0.063, 0.49, 0.012, pan)
  }

  cue(type: Cue) {
    if (!this.context || !this.master || this.muted || this.paused) return
    switch (type) {
      case 'go':
        this.note(988, 988, 0.15, 0.6)
        this.note(1480, 1480, 0.045, 0.45)
        break
      case 'tick':
        this.note(494, 494, 0.14, 0.29)
        break
      case 'finish':
        this.finishing = true
        for (const [i, hz] of [494, 622, 740, 988, 1245].entries()) {
          this.note(hz, hz, 0.13, 0.65, i * 0.095)
        }
        this.finishing = false
        break
      case 'checkpoint':
        this.note(740, 740, 0.09, 0.26)
        this.note(988, 988, 0.083, 0.34, 0.067)
        break
      case 'ui':
        this.note(950, 680, 0.065, 0.095)
    }
  }
}
