/** Coordinates are metres, radians and seconds. Forward is -Z, right turns increase yaw. */
export interface DriveInput {
  throttle: number
  brake: number
  steer: number
  handbrake: boolean
  boost: boolean
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
const approach = (x: number, dest: number, k: number, dt: number) => x + (dest - x) * -Math.expm1(-k * dt)
function smooth(lo: number, hi: number, x: number) {
  const t = clamp((x - lo) / (hi - lo), 0, 1)
  return t * t * (3 - 2 * t)
}

// Distances from centre of mass to the axles. Forces below are per unit mass.
const FRONT = 1.3,
  REAR = 1.43,
  WHEELBASE = FRONT + REAR
const INERTIA = 1.73
const IDLE = 920,
  SHIFT = 7380
const GEAR_KMH = [0, 69, 114, 160, 207, 253, 301]
const DRIVE = [0, 8.95, 7.65, 6.02, 4.76, 3.68, 2.9]

export class Car {
  x = 0
  z = 0
  yaw = 0
  vx = 0
  vz = 0
  yawRate = 0
  rpm = IDLE
  gear = 1
  /** Front steering angle. Positive steers right. */
  steer = 0
  /** Normalized audible tire scrub, including a locked rear axle. */
  slip = 0
  boost = 1
  boosting = false
  roll = 0
  pitch = 0
  braking = false

  private rack = 0
  private ebrake = 0
  private shiftTime = 0
  private reverseTime = 0
  private rechargeTime = 0
  private rollSpeed = 0
  private pitchSpeed = 0

  get speed() {
    return Math.hypot(this.vx, this.vz)
  }
  get forwardSpeed() {
    return this.vx * Math.sin(this.yaw) - this.vz * Math.cos(this.yaw)
  }

  reset(x: number, z: number, yaw: number) {
    Object.assign(this, new Car(), { x, z, yaw })
  }

  /** Resolve an impact against an outward unit normal and return closing speed. */
  collide(nx: number, nz: number, restitution = 0.13) {
    const incoming = -(this.vx * nx + this.vz * nz)
    if (incoming <= 0) return 0
    const normalImpulse = (1 + restitution) * incoming
    // A capped tangent impulse lets the car scrape past barriers without snagging.
    const tangent = this.vz * nx - this.vx * nz
    const friction = clamp(tangent, -0.24 * incoming, 0.24 * incoming)
    this.vx += normalImpulse * nx + friction * nz
    this.vz += normalImpulse * nz - friction * nx
    this.yawRate *= Math.exp(-0.055 * incoming)
    const kick = Math.min(0.9, 0.04 * normalImpulse)
    this.pitchSpeed += (nx * Math.sin(this.yaw) - nz * Math.cos(this.yaw)) * kick
    this.rollSpeed += (nx * Math.cos(this.yaw) + nz * Math.sin(this.yaw)) * kick
    return incoming
  }

  /** Advance one fixed simulation step. Use 1/120 second and grip 1 for asphalt. */
  step(dt: number, input: DriveInput, grip = 1) {
    grip = clamp(grip, 0.25, 1.15)
    const sin = Math.sin(this.yaw),
      cos = Math.cos(this.yaw)
    const u = this.vx * sin - this.vz * cos
    const v = this.vx * cos + this.vz * sin
    const speed = Math.hypot(u, v),
      absU = Math.abs(u)
    const gas = clamp(input.throttle, 0, 1)
    const pedal = clamp(input.brake, 0, 1)
    const turn = clamp(input.steer, -1, 1)
    const lock = input.handbrake ? 1 : 0
    this.ebrake = approach(this.ebrake, lock, lock ? 14 : 7, dt)

    // Brake first, then select the opposite direction only once stopped.
    if (this.gear > 0) {
      this.reverseTime = pedal > 0.05 && !gas && u < 0.5 && !lock ? this.reverseTime + dt : 0
      if (this.reverseTime >= 0.14) {
        this.gear = -1
        this.shiftTime = 0
      }
    } else if (u > -0.35 && (gas || !pedal)) {
      this.gear = 1
      this.reverseTime = 0
    }
    const reverse = this.gear < 0
    const brake = reverse ? gas : pedal
    const power = brake > 0.05 ? 0 : reverse ? pedal : gas
    this.braking = brake > 0.05 || !!lock
    this.shiftTime = Math.max(0, this.shiftTime - dt)
    const kmh = Math.max(0, u * 3.6)
    if (!reverse && !this.shiftTime) {
      if (this.gear < 6 && kmh > GEAR_KMH[this.gear]) {
        this.gear++
        this.shiftTime = 0.135
      } else if (this.gear > 1 && kmh < GEAR_KMH[this.gear - 1] * 0.79) {
        this.gear--
        this.shiftTime = 0.085
      }
    }
    // Automatic clutch slip smooths the launch and lets the engine flare on a slide.
    const wheelRpm = SHIFT * (reverse ? Math.max(0, -u * 3.6) / 51 : kmh / GEAR_KMH[this.gear])
    const clutch = IDLE + power * (1940 + 1880 * this.ebrake)
    const targetRpm = Math.min(7950, Math.max(clutch, wheelRpm) + this.slip * power * 340)
    this.rpm = approach(this.rpm, targetRpm, this.shiftTime ? 23 : 12, dt)

    this.boosting =
      input.boost && !reverse && !this.braking && u >= -0.5 && this.boost > (this.boosting ? 0 : 0.12)
    if (this.boosting) {
      this.boost = Math.max(0, this.boost - dt / 4.2)
      this.rechargeTime = 1.2
    } else {
      this.rechargeTime = Math.max(0, this.rechargeTime - dt)
      const regen = this.rechargeTime ? 0 : 0.045 + this.slip * 0.105
      this.boost = Math.min(1, this.boost + regen * dt)
    }

    // The rack is rate limited for digital inputs. It unwinds and countersteers
    // faster than it winds up, so a tap at speed is still a small correction.
    const rise = 4.5 - smooth(8, 44, speed) * 1.9
    const rate = turn * this.rack < 0 ? 10 : Math.abs(turn) < Math.abs(this.rack) ? 7.6 : rise
    this.rack += clamp(turn - this.rack, -rate * dt, rate * dt)
    const steeringLock = Math.min(
      0.535,
      Math.atan(45 / (speed * speed + 4)) + 0.013 + 0.116 / (1 + speed / 23),
    )
    const drift = this.ebrake * smooth(4, 11, u)
    const beta = Math.atan2(-v, Math.max(2, u))
    const slide = smooth(0.11, 0.46, Math.abs(beta)) * smooth(4, 10, u)
    // Feed opposite lock into a developed slide. The driver's steering still
    // controls the intended turn, including when holding a drift with keys.
    this.steer = clamp(this.rack * (steeringLock + 0.09 * drift) - 0.59 * beta * slide, -0.57, 0.57)

    const torque = 0.91 + 0.09 * Math.sin((Math.PI * this.rpm) / SHIFT)
    const drive = reverse ? -5.8 * (1 - smooth(10, 14, -u)) : DRIVE[this.gear] * torque
    const corner = this.rack ** 2 * smooth(5, 21, speed) * (1 - drift)
    const thrust =
      (drive * power * (this.shiftTime ? 0.14 : 1) + (this.boosting ? 5.7 : 0)) *
      (1 - 0.78 * this.ebrake * (1 - slide)) *
      Math.min(1, grip * 1.18) *
      (1 - 0.68 * corner)
    const coast = (1 - power) * (0.78 + (0.38 * this.rpm) / SHIFT)
    const rolling = 0.25 + (1 - Math.min(grip, 1)) * (2 + speed * 0.19)
    const braking = (brake * 13.4 + this.ebrake * 6.2 * (1 - slide * power)) * grip
    const resistance = coast + rolling + 0.00037 * speed * speed + braking
    // Static friction must not push through zero and start the car rolling back.
    const ax = thrust - clamp(u / dt, -resistance, resistance)

    // Nonlinear single-track model. Slip angles are measured at the contact
    // patches, including their velocity due to yaw. Limit combined tire force
    // and shift the normal load toward the front axle during braking.
    const g = 15.1 * grip
    const frontWeight = clamp(REAR / WHEELBASE - 0.006 * ax, 0.46, 0.6)
    const frontMax = g * frontWeight * Math.sqrt(1 - 0.68 * brake * brake)
    const rearMax =
      g *
      (1 - frontWeight) *
      (1 - 0.78 * drift + 0.54 * drift * slide * power) *
      Math.sqrt(1 - 0.49 * brake * brake - 0.18 * power * power)
    const reference = Math.max(absU, 3)
    const alphaF = this.steer - Math.atan2(v + FRONT * this.yawRate, reference)
    const alphaR = -Math.atan2(v - REAR * this.yawRate, reference)
    const fyF = frontMax * Math.tanh(10.5 * alphaF)
    const fyR = rearMax * Math.tanh(13 * alphaR)
    const fx = ax - fyF * Math.sin(this.steer) * smooth(1, 6, u)
    const fy = fyF * Math.cos(this.steer) + fyR
    const tireMoment = (FRONT * fyF * Math.cos(this.steer) - REAR * fyR) / INERTIA

    // Stability assist regulates *sideslip*, preserving the direction of travel
    // while the rear steps out. On release, the tires progressively hook back up.
    const trackRate = (u * fy - v * fx) / Math.max(16, speed * speed)
    const targetBeta = this.rack * (drift * 0.62 + 0.05 * power)
    const correction = trackRate + 3.2 * (targetBeta - beta)
    const assist = Math.max(drift * 0.81, smooth(0.075, 0.35, Math.abs(beta)))
    const yawAcc =
      (tireMoment - 0.34 * this.yawRate) * (1 - assist) + (correction - this.yawRate) * 8 * assist
    const dynamicRate = clamp(this.yawRate + yawAcc * dt, -1.95, 1.95)

    // At parking speeds a rolling constraint avoids the slip-angle singularity.
    // Reverse uses the same geometry with a signed wheel velocity.
    const moving = smooth(3, 8, u)
    let nextU = clamp(u + fx * dt, -21, 89.4)
    const kinematicRate = clamp((nextU * Math.tan(this.steer)) / WHEELBASE, -1.45, 1.45)
    this.yawRate = approach(this.yawRate, kinematicRate, 22, dt) * (1 - moving) + dynamicRate * moving
    let nextV = (v + fy * dt) * moving + approach(v, REAR * kinematicRate, 18, dt) * (1 - moving)
    if (moving < 1) {
      const limit = Math.max(0, speed + (Math.sign(u || ax) * thrust - resistance) * dt)
      const projected = Math.hypot(nextU, nextV)
      if (projected > limit) {
        const ratio = limit / projected
        nextU *= ratio
        nextV *= ratio
      }
    }
    this.vx = nextU * sin + nextV * cos
    this.vz = -nextU * cos + nextV * sin
    this.yaw += this.yawRate * dt
    this.x += this.vx * dt
    this.z += this.vz * dt

    const slip =
      Math.max(
        smooth(0.12, 0.58, Math.abs(beta)),
        smooth(0.115, 0.34, Math.abs(alphaF)) * 0.58,
        smooth(0.09, 0.34, Math.abs(alphaR)) * 0.75,
        this.ebrake * 0.9,
      ) * smooth(3.5, 11, speed)
    this.slip = approach(this.slip, slip, slip > this.slip ? 17 : 7, dt)

    // Sprung mass response, in radians about local X (pitch) and Z (roll).
    const lean = (fy * moving + this.yawRate * u * (1 - moving)) * 0.0025
    this.rollSpeed += (175 * (clamp(lean, -0.08, 0.08) - this.roll) - 17 * this.rollSpeed) * dt
    this.pitchSpeed += (200 * (clamp(fx * 0.0019, -0.04, 0.035) - this.pitch) - 19 * this.pitchSpeed) * dt
    this.roll += this.rollSpeed * dt
    this.pitch += this.pitchSpeed * dt
    // Combined pitch and roll share the coupe's 35 mm of wheel-arch clearance.
    const travel = Math.abs(this.pitch) * 1.39 + Math.abs(this.roll)
    if (travel > 0.033) {
      const scale = 0.033 / travel
      this.pitch *= scale
      this.roll *= scale
      this.pitchSpeed *= scale
      this.rollSpeed *= scale
    }
  }
}
