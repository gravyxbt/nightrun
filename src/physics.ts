import { clearance } from './world.ts'

export const PHYSICS_STEP = 1 / 120
export const DRIFT_BREAK_IMPACT = 3.6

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
const NITRO_FORCE = 5.7
const DRIVE = [0, 8.95, 7.65, 6.02, 4.76, 3.68, 2.9]

function tireLongitudinal(request: number, capacity: number, lateral: number, priority: number) {
  const limit = capacity * Math.sqrt(1 - (0.95 - 0.46 * priority) * lateral * lateral)
  return clamp(request, -limit, limit)
}

type ContactBody = { normal: number; tangent: number; speed: number; limit: number }

// The unit vector (nx, nz) points across the expected direction of travel.
// A negative age is a timeout while the bumper is still swinging clear.
type BumperExit = { nx: number; nz: number; age: number } & (
  | { kind: 'rail'; held: number; control: number; crawl: number; bend: number | null }
  | { kind: 'door'; held: number; control: number }
  | { kind: 'pass'; x: number; z: number; narrow: number | null; strength: number }
)
const CONTACT_GRACE = 3 * PHYSICS_STEP
const passLimit = (age: number) => 1 - smooth(0.5, 1.05, age)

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
  rearSlip = 0
  /** Signed tread speeds for wheel rotation and motion blur. */
  frontWheelSpeed = 0
  rearWheelSpeed = 0
  frontTravel = 0
  rearTravel = 0
  throttle = 0
  boost = 1
  /** Normalized nitro flow drives the sound, camera and exhaust together. */
  boostFlow = 0
  roll = 0
  pitch = 0
  braking = false

  private pressure = 0
  private bumperTime = 0
  private bumperSide = 0
  private crawlDrive = 0
  private curbTime = 0
  private exit: BumperExit | null = null
  private recovering = false
  private breakaway = 0
  private driftEntryTime = 0
  private driftWindow = 0
  private loadAccel = 0
  private rack = 0
  private ebrake = 0
  private shiftTime = 0
  private reverseWait = 0.2
  private rechargeTime = 0
  private rollSpeed = 0
  private pitchSpeed = 0

  get boosting() {
    return this.boostFlow > 0
  }
  get speed() {
    return Math.hypot(this.vx, this.vz)
  }
  get forwardSpeed() {
    return this.vx * Math.sin(this.yaw) - this.vz * Math.cos(this.yaw)
  }

  /** Scored sideslip, excluding reverse, parking manoeuvres and spin-outs. */
  get driftAngle() {
    const forward = this.forwardSpeed
    if (this.recovering || forward <= 6 || this.speed <= 9) return 0
    const lateral = this.vx * Math.cos(this.yaw) + this.vz * Math.sin(this.yaw)
    const angle = Math.atan2(Math.abs(lateral), forward)
    return angle > 0.17 && angle < 1.22 ? angle : 0
  }

  reset(x: number, z: number, yaw: number) {
    Object.assign(this, new Car(), { x, z, yaw })
  }

  /** Repeated nose pressure is distinct from a moving impact. Only a driver
   * steering under power at a crawl can start a supported turn. */
  private blockedBumper(nx: number, nz: number, front: number, side: number, body?: ContactBody) {
    const axis = body?.normal ?? 0
    const speed = this.speed
    // Contact normals rotate around a rounded bumper. Ease in support
    // as the impact becomes more square and the two cars slow down.
    const oncoming = smooth(0.5, 0.7, axis) * smooth(0.2, 0.4, -front)
    // Once the wheels have chosen a direction from rest, the front tires
    // can work against an off-centre bumper. A glancing scrape should roll.
    const square = !body && this.exit?.kind === 'rail' && front < -0.65
    if (!body && !square && front < 0 && side * this.steer < -0.16 && (this.curbTime > 0 || speed < 3.5)) {
      this.curbTime = CONTACT_GRACE
    }
    if (front >= -0.65 && !oncoming) return
    this.bumperTime = CONTACT_GRACE
    // A stopped door can oppose the turn just like an oncoming bumper.
    this.bumperSide = body || square ? side : 0
    if (this.exit?.kind === 'pass' && body) this.exit.age = -1.6
    if (this.exit || !this.crawlDrive || Math.abs(this.steer) <= 0.04) return

    const pinned = speed < 1 && (side * this.steer >= -0.01 || speed < 0.4)
    if (!body) {
      if (pinned) this.exit = { kind: 'rail', nx, nz, age: 0, held: 1, control: 0, crawl: 0, bend: null }
      return
    }
    // The normal rotates around a bumper. For a stopped vehicle, unwind
    // parallel to its lane even when the contact is near the end of a door.
    const lateralX = axis * nz + body.tangent * nx
    const lateralZ = -axis * nx + body.tangent * nz
    const along = front * axis - side * body.tangent
    if (pinned && Math.abs(axis) < 0.5 && Math.abs(along) < 0.7) {
      const outward = Math.sign(body.tangent)
      this.exit = {
        kind: 'door',
        nx: outward * lateralX,
        nz: outward * lateralZ,
        age: 0,
        held: 1,
        control: 0,
      }
    } else {
      const strength = oncoming * smooth(0.7, 0.9, -along) * (1 - smooth(1.15, 1.8, speed))
      if (!strength) return
      this.exit = {
        kind: 'pass',
        nx: lateralX,
        nz: lateralZ,
        x: this.x,
        z: this.z,
        narrow: null,
        strength,
        age: -1.6,
      }
    }
  }

  /** The arm is signed distance along the chassis. A moving body can exchange
   * momentum along one axis, expressed here in the contact's normal/tangent basis. */
  collide(nx: number, nz: number, restitution = 0.13, arm = 0, body?: ContactBody) {
    const sin = Math.sin(this.yaw),
      cos = Math.cos(this.yaw)
    const front = nx * sin - nz * cos,
      side = nx * cos + nz * sin
    const axis = body?.normal ?? 0
    // Parallel panels share the load along the whole side. Keep the full
    // lever arm when a bumper hits an end of the car or crosses its path.
    const lever = arm * side * smooth(0, 0.16, Math.max(Math.abs(front), Math.abs(axis)))
    const incoming = axis * (body?.speed ?? 0) - this.vx * nx - this.vz * nz - lever * this.yawRate
    if (incoming <= 0) return 0
    if (incoming > DRIFT_BREAK_IMPACT) {
      this.recovering = true
      // A low-speed curb brush can be part of the same tight pass.
      if (body || incoming > 8 || this.exit?.kind !== 'pass') this.exit = null
    }
    if (arm > 0 && incoming < 0.5 && (!body || (body.speed < 0.5 && axis > -0.5))) {
      this.blockedBumper(nx, nz, front, side, body)
    }
    // Keep glancing scrapes quiet. A square hit needs a little more clearance
    // to turn the wheels and pull away, even after a high-speed crash.
    const rebound = 1.35 + 1.25 * smooth(0.9, 1, Math.abs(front))
    const separation = incoming + Math.min(rebound, restitution * Math.max(0, incoming - 0.8))
    const inverseMass = 1 + axis * axis
    const rotational = (lever * lever) / INERTIA
    let impulse = separation / (inverseMass + rotational)
    // When rotation closes the gap, a traffic car that runs out of room
    // to slow down must arrest the rest of that spin at the contact.
    if (body && lever * this.yawRate < 0 && axis * impulse > body.speed) {
      impulse = (separation - axis * body.speed) / (1 + rotational)
    }
    const damping = Math.exp(-0.045 * incoming)
    const limit = Math.max(0.84, Math.abs(this.yawRate) * damping)
    const spin = clamp((this.yawRate + (lever * impulse) / INERTIA) * damping, -limit, limit)
    // Re-solve the normal constraint after limiting spin and the other
    // body's travel. A stopped car cannot be shoved backwards along its path.
    let normalImpulse = separation - lever * (spin - this.yawRate)
    this.yawRate = spin
    if (body) {
      const change = clamp(
        (-axis * normalImpulse) / inverseMass,
        -body.speed,
        Math.max(0, body.limit - body.speed),
      )
      body.speed += change
      normalImpulse += axis * change
    }
    // Scrub tangential slip without dragging a slower car along or reversing it.
    const tangent = this.vz * nx - this.vx * nz
    const slip = tangent - (body ? body.speed * body.tangent : 0)
    const drag = 0.11 * normalImpulse
    const friction = clamp(clamp(slip, -drag, drag), Math.min(0, tangent), Math.max(0, tangent))
    this.vx += normalImpulse * nx + friction * nz
    this.vz += normalImpulse * nz - friction * nx
    const kick = Math.min(0.9, 0.04 * normalImpulse)
    this.pitchSpeed += front * kick
    this.rollSpeed += side * kick
    return incoming
  }

  /** Pedals, torque delivery, gear selection and nitrous. Positive force drives forward. */
  private powertrain(dt: number, input: DriveInput, u: number, speed: number) {
    // Nitro is a full accelerator request too, even while reversing or
    // rebounding. Only the nitrous itself is gated by direction and charge.
    const gas = input.boost ? 1 : clamp(input.throttle, 0, 1)
    const pedal = clamp(input.brake, 0, 1)
    const lock = input.handbrake
    this.ebrake = approach(this.ebrake, +lock, lock ? 23 : 12, dt)

    // Select reverse only after an intentional hold at rest. A sideways slide
    // or a brief pause on the brakes at a junction must not shift the gearbox.
    if (this.gear > 0) {
      // Give a driver braking from speed time to release the pedal. A fresh
      // press at rest or after bouncing backwards is a quicker parking shift.
      if (pedal <= 0.05 || gas >= 0.05 || lock) this.reverseWait = 0.2
      else if (speed >= 0.18) {
        // Preserve the full grace period through a skid, even if the
        // chassis rotates past sideways before the car comes to rest.
        this.reverseWait = Math.max(this.reverseWait, u < -0.5 * speed ? 0.2 : 0.45)
      } else this.reverseWait -= dt
      if (this.reverseWait <= 1e-10) {
        this.gear = -1
        this.shiftTime = this.pressure = this.throttle = 0
      }
    } else if (u > 0.18 || (speed < 0.18 && (gas > 0.05 || pedal < 0.05))) {
      // A rear impact can push the car forwards while reverse is engaged.
      // Restore normal pedal directions as soon as it rolls forwards.
      this.gear = 1
      this.reverseWait = 0.2
      this.pressure = this.throttle = 0
    }
    const reverse = this.gear < 0
    const brake = reverse ? gas : pedal
    // Let the driver blend triggers through a bend. A firm brake still cuts
    // power immediately, even with the accelerator held down.
    const available = 1 - smooth(0.025, 0.32, brake)
    this.braking = brake > 0.05 || lock
    const power = (reverse ? pedal : gas) * available
    this.pressure = approach(this.pressure, brake, brake > this.pressure ? 47 : 30, dt)
    this.throttle = Math.min(available, approach(this.throttle, power, 32, dt))

    // A little clutch slip prevents hunting between gears in a long drift.
    const kmh = Math.max(0, u + 0.6 * this.breakaway * (speed - u)) * 3.6
    this.shiftTime = Math.max(0, this.shiftTime - dt)
    // An impact can shed several ratios' worth of speed in one tick. Select
    // the right lower gear immediately and interrupt torque only once.
    while (this.gear > 1 && kmh < GEAR_KMH[this.gear - 1] * 0.79) {
      this.gear--
      this.shiftTime = 0.085
    }
    if (!reverse && !this.shiftTime && this.gear < 6 && kmh > GEAR_KMH[this.gear]) {
      this.gear++
      this.shiftTime = 0.135
    }
    const wheelRpm = SHIFT * (reverse ? Math.max(0, -u * 3.6) / 51 : kmh / GEAR_KMH[this.gear])
    const clutch = IDLE + this.throttle * (1940 + 1880 * this.ebrake)
    const targetRpm = Math.min(7950, Math.max(clutch, wheelRpm) + this.rearSlip * this.throttle * 560)
    this.rpm = approach(this.rpm, targetRpm, this.shiftTime ? 23 : 12, dt)

    // Taper nitro along with engine torque when the driver overlaps the triggers.
    const ready = input.boost && !reverse && !lock && u >= -0.5 && this.boost > (this.boosting ? 0 : 0.12)
    const injection = ready ? 1 - smooth(0.025, 0.2, brake) : 0
    this.boostFlow = Math.min(injection, approach(this.boostFlow, injection, 21, dt))
    if (this.boosting) {
      this.rechargeTime = 1.2
    } else {
      this.rechargeTime = Math.max(0, this.rechargeTime - dt)
      const regen = this.rechargeTime ? 0 : 0.045 + 0.105 * smooth(0.16, 0.5, this.driftAngle)
      this.boost = Math.min(1, this.boost + regen * dt)
    }
    const torque = 0.91 + 0.09 * Math.sin((Math.PI * this.rpm) / SHIFT)
    const drive = reverse ? -5.8 * (1 - smooth(10, 14, speed)) : DRIVE[this.gear] * torque
    const engaged = 1 - 0.87 * smooth(0, 0.078, this.shiftTime)
    return drive * this.throttle * engaged
  }

  /** Unwind a stalled turn with tire forces alone. Keep steering through a
   * brake tap and release the assist when parked, reversing or clear. */
  private exitSteer(input: DriveInput, dt: number, u: number) {
    const turn = clamp(input.steer, -1, 1)
    const exit = this.exit
    if (!exit) return turn
    const sin = Math.sin(this.yaw),
      cos = Math.cos(this.yaw)
    let front = exit.nx * sin - exit.nz * cos
    const side = exit.nx * cos + exit.nz * sin
    if (exit.kind === 'rail') {
      // On a rounded corner the barrier can point straight into the next
      // block. Check the lane just once, after the driver has chosen a side.
      // A spot 5 m off the rail should be within 3.4 m of the street centre.
      if (exit.bend === null && front > -0.9) {
        const ahead = 35 * Math.sign(side)
        const x = this.x + ahead * exit.nz + 5 * exit.nx
        const z = this.z - ahead * exit.nx + 5 * exit.nz
        // The initial turn takes roughly 12 m. Spread the extra
        // clearance over the remaining 23 m and cap the correction at 37°.
        exit.bend = clamp((clearance({ x, z }) - 3.4) / 23, 0, 0.6)
      }
      if (exit.bend) front = front * Math.sqrt(1 - exit.bend ** 2) - Math.abs(side) * exit.bend
    }
    // Give the tires time to unwind a late release while momentum still
    // carries the car across the road. Following a bend doesn't count as
    // crossing it. A driver who keeps turning can still complete a U-turn.
    const rail = exit.kind === 'rail'
    const acrossRoad = rail ? exit.nx * this.vx + exit.nz * this.vz - u * (exit.bend ?? 0) : 0
    const crossing = smooth(1.5, 4.5, acrossRoad) * smooth(0.5, 0.95, exit.age)
    exit.age += dt * clamp(u / 5, 0.25, 1) * (1 - 0.75 * crossing)
    const arc = rail ? 1 - smooth(0.87, 0.98, front) : 1 - smooth(0.65, 0.85, front)
    const guide = smooth(0, 0.75, u) * (1 - 0.4 * Math.max(this.pressure, this.ebrake))
    const stopped = this.gear < 0 || (input.handbrake && u < 0.18)
    const finished = exit.kind === 'pass' ? side <= 0 : arc === 0
    if (stopped || finished || exit.age >= 2.1) {
      this.exit = null
      return turn
    }
    if (exit.kind === 'pass') {
      // Leave room for the bumper before straightening. The driver picks
      // the side. A correction in the same direction keeps the full unwind.
      const dx = this.x - exit.x,
        dz = this.z - exit.z
      const offset = dx * exit.nx + dz * exit.nz
      const across = Math.abs(offset)
      // Once the driver picks a side, sample the room one lane over.
      if (across <= 0.3) exit.narrow = null
      else if (exit.narrow === null) {
        const lane = 5 * Math.sign(offset)
        const edge = clearance({ x: exit.x + lane * exit.nx, z: exit.z + lane * exit.nz })
        exit.narrow = smooth(5, 7, edge)
      }
      if (Math.hypot(dx, dz) >= 4.3 || across >= 3.35) exit.age = Math.max(0, exit.age)
      // A glancing pass can carry the car all the way past the bumper
      // without a full lane change. Unwind along the street in that case.
      const past = smooth(3.8, 5.5, Math.abs(dx * exit.nz - dz * exit.nx))
      const target = Math.sign(offset) * 0.72 * (1 - smooth(1.7, 2.7, across)) * (1 - past)
      const align = clamp(4 * (target - front) - 0.2 * this.yawRate, -1, 1)
      // Keep the initial turn responsive. Taper the wheel as the nose
      // sweeps toward a nearby curb so there is room to straighten.
      const narrow = (exit.narrow ?? 0) * smooth(1, 1.7, u)
      const ease =
        smooth(0.28 + 0.22 * narrow, 0.8 - 0.18 * narrow, Math.abs(front)) *
        passLimit(exit.age - 0.3 * narrow)
      const held = turn * (1 - (0.55 + 0.28 * narrow) * ease * smooth(0, 0.1, front * turn))
      const helping = align * turn > 0 && front * turn < 0
      const override = helping ? Math.abs(turn) : smooth(0, 0.24, Math.abs(turn))
      const follow = clamp(held + align * (1 - override), -1, 1)
      const assist =
        Math.max(past, smooth(0.3, 0.8, across)) * smooth(0, 0.45, side) * (1 - smooth(1.35, 1.95, exit.age))
      return turn + (follow - turn) * assist * guide * exit.strength
    }

    // Ease into parallel. A held wheel keeps turning with at least half
    // its travel, and recovers full lock within a second.
    if (this.bumperTime > 0) exit.age = -1.5
    // Count down the last 30 degrees continuously. Brushing parallel for a
    // single tick should not change the line through the rest of the exit.
    exit.age = Math.max(exit.age, Math.min(0, 3 * front))
    const dir = Math.sign(side)
    const request = turn * dir
    const target = 0.18 * (1 - smooth(0.15, 1, exit.age))
    const error = 6 * (target - front) - 0.2 * this.yawRate * dir
    const align = clamp(error, -1, 0.8)
    const ease = smooth(-0.3, 0, front) * (1 - smooth(0.28, 0.73, exit.age))
    const held = request * (1 - 0.5 * ease * request)

    // Blend out the original hold over 100 ms. A momentary stick bounce
    // must neither restart the turn nor cancel the return to straight.
    const keep = Math.min(exit.held, smooth(0.06, 0.12, request))
    if (front > -0.65) exit.held = Math.max(keep, exit.held - 10 * dt)

    // Small corrections work with the unwind until the nose is parallel.
    // Once aligned, a fresh turn chooses a new heading and retires the assist.
    const released = 1 - exit.held
    exit.control = Math.max(exit.control, released * (1 - smooth(0.09, 0.2, Math.abs(front))))
    // After a late release the wheel can still be at full opposite lock.
    // Shift the desired heading with the stick before limiting wheel travel.
    // A light input then eases the correction instead of dropping it at once.
    const intoTurn = rail && request > 0
    const range = intoTurn ? 0.25 : 0.06
    const override = released * smooth(0, 0.05 + range * (1 - exit.control), Math.abs(request))
    const unwind =
      intoTurn && align < 0 ? clamp(error + (8 * released * request) / (0.4 + request), -1, 0) : align
    exit.age += 1.5 * dt * exit.control * smooth(0.15, 0.28, -request * align)
    const manual =
      request * align > 0
        ? Math.sign(request) * Math.max(Math.abs(request), Math.abs(align))
        : request + (1 - request * request) * (1 - override) * unwind
    let follow = manual + (clamp(align, held, request) - manual) * keep
    const assist = smooth(-0.9, -0.45, front) * arc * (1 - smooth(1.9, 2.1, exit.age))
    if (rail) {
      // Ease power before the opposite curb is inside the turning circle.
      // Soften a renewed partial input into the arc while retaining full
      // lock and countersteer. Speed and heading change through tire forces.
      exit.crawl = smooth(2.75, 4.75, acrossRoad) * assist
      if (follow > 0) follow *= 1 - 0.46 * released * smooth(0.25, 0.9, front) * (1 - follow * follow)
    }
    return turn + (follow * dir - turn) * assist * guide
  }

  private steering(dt: number, input: DriveInput, speed: number, u: number, beta: number) {
    const turn = this.exitSteer(input, dt, u)
    // Rate-limit digital inputs, with fast centring and faster opposite lock.
    // The angle falls with speed so the same tap still fits a lane on the coast.
    const fast = smooth(8, 48, speed)
    // Keep the opposite-lock rate through centre when unwinding across a
    // lane. Unlike a head-on pass, a rail or door can be left in either
    // direction, so project travel along the surface to get the turn sign.
    const exit = this.exit
    let unwind = 0
    if (exit) {
      const across = exit.nx * this.vx + exit.nz * this.vz
      const along = exit.kind === 'pass' ? 1 : (exit.nz * this.vx - exit.nx * this.vz) / Math.max(1, speed)
      unwind = smooth(0.5, 2.5, -across * turn * along) * (exit.kind === 'pass' ? exit.strength : 1)
    }
    const narrow = exit?.kind === 'pass' ? (exit.narrow ?? 0) : 0
    const rise = 4.7 + (3.7 + 4.6 * narrow) * unwind - 1.65 * fast
    // Split a change of direction at centre. Use only the remaining time
    // to turn the other way, even for very small analog corrections.
    if (this.rack * turn < 0) {
      const rate = 8.4 + 4.6 * smooth(0, 0.2, Math.abs(turn))
      const crossing = Math.abs(this.rack) / rate
      if (crossing < dt) this.rack = clamp(turn, -rise * (dt - crossing), rise * (dt - crossing))
      else this.rack += Math.sign(turn) * rate * dt
    } else {
      const rate = Math.abs(turn) < Math.abs(this.rack) ? 8.4 : rise
      this.rack += clamp(turn - this.rack, -rate * dt, rate * dt)
    }
    const lock = Math.min(
      0.535 + (0.035 + 0.18 * narrow) * unwind,
      Math.atan(43 / (speed * speed + 5)) + 0.025 + 0.087 / (1 + speed / 21),
    )

    // The handbrake breaks rear traction. With power and steering held it
    // takes longer to hook up. Lift, straighten or brake to end the slide.
    const rolling = smooth(5, 12, u)
    // Steering assistance alone cannot start or extend a handbrake flick.
    const wheel = Math.abs(input.steer)
    const demand = rolling * smooth(0.03, 0.47, wheel)
    // A brief pull can arrive a poll before the stick clears its dead zone.
    // Allow up to 125 ms to turn, without holding the actual brake down.
    if (input.handbrake) this.driftWindow = 0.125 * smooth(0.44, 0.56, this.ebrake)
    const remaining = 0.1 - this.driftEntryTime
    if (!rolling || input.brake >= 0.1 || remaining <= 1e-9) this.driftWindow = 0
    const entering = input.handbrake || this.driftWindow > dt * 0.5
    if (!input.handbrake) this.driftWindow = Math.max(0, this.driftWindow - dt)
    // Spend the 100 ms entry allowance more slowly near stick centre.
    this.driftEntryTime = entering ? this.driftEntryTime + dt * Math.min(1, 4 * wheel) : 0
    const entry = entering ? demand : 0
    const hold = smooth(0.02, 0.55, Math.abs(this.rack))
    // Sustain an established powered slide, without creating one from
    // throttle alone. Lifting or unwinding restores grip.
    const carry =
      0.39 * smooth(0.14, 0.26, this.breakaway) * hold * rolling * smooth(0.26, 0.89, this.throttle)
    const recovery = 0.71 + 1.7 * (1 - this.throttle) + 5.2 * (1 - hold) + 4 * this.pressure
    // A gradual turn can use the last part of the allowance mid-tick.
    const attack = input.handbrake ? 14 : 14 * clamp(remaining / dt, 0, 1)
    const transient = approach(this.breakaway, entry, entry > this.breakaway ? attack : recovery, dt)
    this.breakaway = Math.max(transient, Math.min(this.breakaway, carry))
    const drift = this.breakaway * rolling
    const counter = smooth(0.075, 0.36, Math.abs(beta)) * smooth(8, 14, u)
    // A locked rear axle needs strong help when stopping straight. On
    // the service brake leave enough yaw authority for an evasive tap.
    const steady = Math.max(this.ebrake * (1 - hold), 0.38 * this.pressure) * smooth(3, 8, u)
    const maxLock = Math.max(0.57, lock)
    this.steer = clamp(
      this.rack * (lock + 0.045 * drift) - beta * Math.max(0.72 * counter, steady),
      -maxLock,
      maxLock,
    )
    return { drift, steady }
  }

  /** Advance one fixed simulation step. Forces are accelerations in m/s². */
  step(dt: number, input: DriveInput, grip = 1) {
    grip = clamp(grip, 0.25, 1.15)
    const sin = Math.sin(this.yaw),
      cos = Math.cos(this.yaw)
    const u = this.vx * sin - this.vz * cos
    const v = this.vx * cos + this.vz * sin
    const speed = Math.hypot(u, v)
    const beta = Math.atan2(-v, Math.max(1, u))
    // A rebound is not a new drift. Re-arm scoring and nitro once the tires
    // line up with the road again, independent of the render frame rate.
    if (speed < 6 || Math.abs(v) < 0.12 * u) this.recovering = false
    const motor = this.powertrain(dt, input, u, speed)
    const { drift, steady } = this.steering(dt, input, speed, u, beta)

    // Each axle has one grip budget. Under braking, load moves forward over
    // a short suspension stroke. Wheelspin and locked rears use rear grip.
    const g = 15.1 * grip
    const frontLoad = clamp(REAR / WHEELBASE - 0.0105 * this.loadAccel, 0.39, 0.67)
    const frontMax = g * frontLoad,
      rearMax = g * (1 - frontLoad)
    // Power can turn the rear wheels against a held handbrake, but the
    // rear axle must still drag. Release it to carry speed through a slide.
    const lock = this.ebrake * (1 - 0.5 * drift * this.throttle)
    let serviceBrake = this.pressure * 13.4 * grip
    const handBrake = lock * 6.2 * grip
    // Disengage the clutch near idle so light trigger pressure can creep.
    const coast = (1 - this.throttle) * (0.78 + (0.38 * this.rpm) / SHIFT) * smooth(0, 3.5, speed)
    const rolling = 0.25 + (1 - Math.min(grip, 1)) * (2 + speed * 0.19)
    const drag = rolling + coast + 0.00037 * speed * speed

    // Contact velocities include the yaw motion of each axle. Front tire
    // forces are computed in the steered wheel frame, then rotated back.
    const cs = Math.cos(this.steer),
      sn = Math.sin(this.steer)
    const frontV = v + FRONT * this.yawRate,
      rearV = v - REAR * this.yawRate
    const frontU = u * cs + frontV * sn
    const alphaF = Math.atan2(u * sn - frontV * cs, Math.max(3, Math.abs(frontU)))
    const alphaR = -Math.atan2(rearV, Math.max(3, Math.abs(u)))
    const frontDemand = Math.tanh(11.4 * alphaF)
    const rearDemand = Math.tanh(14 * alphaR) * (1 - 0.71 * lock - 0.16 * drift)
    // Reserve steering authority at full brake (ABS), and feed torque back
    // in progressively as lateral demand drops on the exit (traction control).
    const corner = smooth(0.52, 0.99, Math.abs(frontDemand)) * smooth(8, 16, speed)
    const turnDemand = corner * (1 - smooth(0.04, 0.42, drift))
    const trim = 1 - 0.72 * turnDemand
    // Feed power back in as the turn opens up or the nose clears traffic.
    let crawl = this.exit?.kind === 'rail' ? this.exit.crawl : 0
    if (this.exit?.kind === 'pass') {
      // Keep the car at low speed a fraction longer next to a curb.
      const exit = this.exit
      const narrow = exit.narrow ?? 0
      const limit = passLimit(exit.age - 0.1 * narrow) * exit.strength
      crawl = smooth(3.4 - 0.9 * narrow, 5.4 - 0.9 * narrow, speed) * limit

      // Give the driver time to unwind without steering against a held
      // wheel. Bleed off crossing speed only while turning into a close curb.
      const inward = input.steer * (exit.nx * sin - exit.nz * cos)
      if (narrow && limit && inward > 0) {
        const across = Math.abs(exit.nx * this.vx + exit.nz * this.vz)
        const edge = smooth(6.5, 7.6, clearance(this))
        const trimBrake = narrow * limit * smooth(0, 0.15, inward) * edge * smooth(1, 1.7, across)
        serviceBrake = Math.max(serviceBrake, 6.5 * grip * trimBrake)
        if (trimBrake > 0.1) this.braking = true
        crawl += (1 - crawl) * trimBrake
      }
    }
    if (this.exit?.kind === 'door') {
      const inward = this.exit.nz * cos - this.exit.nx * sin
      crawl = smooth(5, 7, speed) * smooth(0.3, 0.66, inward)
    }
    const delivery = (1 - 0.9 * lock) * Math.min(1, grip * 1.18) * (1 - crawl)
    const nitro =
      this.boostFlow * NITRO_FORCE * (1 - smooth(85, 89.4, speed)) * delivery * (1 - 0.5 * turnDemand)
    const drive = motor * trim * delivery + nitro
    // Project braking onto each wheel's rolling direction. When sliding
    // broadside the tires need their grip laterally, even if u changes sign.
    const frontBrake = (serviceBrake * frontLoad * frontU) / Math.max(1, Math.hypot(u, frontV))
    const rearBrake = ((serviceBrake * (1 - frontLoad) + handBrake) * u) / Math.max(1, Math.hypot(u, rearV))
    const frontDrive = drive * 0.39
    const reqF = frontDrive - frontBrake
    const reqR = drive - frontDrive - rearBrake
    // A boosted drift can trade some cornering grip for drive. Both axes
    // still share the same tire limit, so the line opens up under power.
    const priority = Math.max(this.pressure, this.boostFlow * 0.35 * smooth(0.04, 0.22, drift))
    const xf = tireLongitudinal(reqF, frontMax, frontDemand, priority)
    const xr = tireLongitudinal(reqR, rearMax, rearDemand, priority)
    // Meter the requested nitro flow and the useful thrust separately.
    // A saturated axle uses less charge than a straight-line pull.
    if (this.boosting) {
      const clipped = Math.max(0, reqF - xf) + Math.max(0, reqR - xr)
      const fraction = clamp((nitro - clipped) / NITRO_FORCE, 0, 1)
      this.boost = Math.max(0, this.boost - (dt / 4.2) * (0.4 * this.boostFlow + 0.6 * fraction))
    }
    const frontGrip = Math.sqrt(Math.max(0, frontMax ** 2 - xf ** 2))
    const yf = frontGrip * frontDemand
    const yr = Math.sqrt(Math.max(0, rearMax ** 2 - xr ** 2)) * rearDemand
    const frontLat = yf * cs + xf * sn
    const fx = xf * cs - yf * sn + xr - (drag * u) / Math.max(1, speed)
    const fy = frontLat + yr - (drag * v) / Math.max(1, speed)
    const tireMoment = (FRONT * frontLat - REAR * yr) / INERTIA

    // Stability control damps excess sideslip through yaw torque only. During
    // a drift, the driver sets the angle. Momentum still decides the path.
    const trackRate = (u * fy - v * fx) / Math.max(16, speed * speed)
    const powered = 0.73 + 0.27 * this.throttle
    // Trail braking lets the nose turn into the corner. A centred wheel
    // always asks for zero slip, independent of the brake pressure.
    const targetBeta =
      this.rack * (0.03 + 0.12 * this.pressure + 0.61 * drift * powered * (1 - 0.47 * smooth(28, 74, speed)))
    const assist = Math.max(0.91 * drift, steady, smooth(0.046, 0.18, Math.abs(beta)) * smooth(7, 13, u))
    const targetRate = trackRate + clamp(4.6 * (targetBeta - beta), -1.54, 1.54)
    const moment = tireMoment - (0.36 + 0.026 * speed) * this.yawRate
    const yawAcc = moment * (1 - assist) + (targetRate - this.yawRate) * 10 * assist
    const maxRate = 1.52 + 0.43 * drift
    const dynamicRate = clamp(this.yawRate + yawAcc * dt, -maxRate, maxRate)

    // Blend to a rolling bicycle at parking speeds and in reverse. Keep the
    // components along and across its path separate so a broadside push
    // scrubs off sideways without launching the car forward or backward.
    const moving = smooth(3, 8, speed) * (1 - smooth(0.4, 0.93, -u / Math.max(speed, 1)))
    let nextU = u + fx * dt
    let nextV = v + fy * dt
    let nextRate = dynamicRate
    // Use the net forward drive at the tires, independent of the brake
    // light switch. A parked car cannot pivot just by turning the wheel.
    const wantsDrive = !input.handbrake && (input.throttle > 0 || input.boost)
    this.crawlDrive = wantsDrive && moving < 1 ? smooth(0, 1.5, drive - serviceBrake - handBrake) : 0
    if (moving < 1) {
      // A pinned front tire scrubs along the rail. Follow the rear axle
      // and let the contact torque align the chassis with the curb.
      const sliding = this.curbTime > 0 && input.steer * this.steer > 0
      const curb = sliding ? this.crawlDrive * (1 - smooth(2.5, 6, speed)) : 0
      const angle = Math.atan((REAR / WHEELBASE) * Math.tan(this.steer)) * (1 - curb)
      const along = Math.cos(angle),
        across = Math.sin(angle)
      const rollingU = u * along + v * across
      const rollingV = v * along - u * across
      // When caught on the wrong corner of a bumper, unload the forward
      // push and use the front tires' remaining grip to turn instead.
      const support = this.bumperTime > 0 ? this.crawlDrive : 0
      const brace = support * smooth(0, 0.013, -this.bumperSide * sn) * (1 - smooth(0.5, 1.5, speed))
      const driven = rollingU + drive * (1 - 0.75 * brace) * dt
      const brakeStep = (serviceBrake + handBrake) * dt
      const requested = driven - clamp(driven, -brakeStep, brakeStep)
      const push = clamp(requested - rollingU, -g * dt, g * dt)
      const remaining = Math.sqrt(Math.max(0, (g * dt) ** 2 - push * push))
      const tangent = rollingU + push
      const lateralSlip = rollingV - clamp(rollingV, -remaining, remaining)
      const parked = input.handbrake && speed < 0.1
      const scale = parked
        ? 0
        : Math.max(0, 1 - (drag * dt) / Math.max(1e-6, Math.hypot(tangent, lateralSlip)))
      const slowU = (tangent * along - lateralSlip * across) * scale
      const slowV = (tangent * across + lateralSlip * along) * scale
      const limit = Math.min(1.45, (0.87 * remaining) / (dt * Math.max(speed, 0.01)))
      const rollingRate = clamp((rollingU * across) / REAR, -limit, limit)
      // A blocked bumper prevents rolling, but the front tires still pull
      // sideways under power. Let that torque turn the car at a crawl.
      // Redirect at most the unloaded drive force, bounded by front grip.
      const reserve = Math.min(frontGrip * cs, 0.75 * Math.abs(drive))
      const pull = support * Math.max(0, xf) * sn + brace * clamp(4 * drive * sn, -reserve, reserve)
      const pivot = smooth(0, 0.5, Math.abs(pull)) * (1 - smooth(0.5, 3, speed))
      const slowRate =
        approach(this.yawRate, rollingRate, 22 - 19 * Math.max(pivot, curb), dt) +
        (FRONT * pull * pivot * dt) / INERTIA
      nextRate = slowRate + (dynamicRate - slowRate) * moving

      nextU = nextU * moving + slowU * (1 - moving)
      nextV = nextV * moving + slowV * (1 - moving)
    }
    this.bumperTime = Math.max(0, this.bumperTime - dt)
    this.curbTime = Math.max(0, this.curbTime - dt)
    this.yawRate = nextRate
    this.vx = nextU * sin + nextV * cos
    this.vz = -nextU * cos + nextV * sin
    this.yaw += this.yawRate * dt
    this.x += this.vx * dt
    this.z += this.vz * dt

    const lateral = (nextV - v) / dt
    const longitudinal = (nextU - u) / dt
    this.loadAccel = approach(this.loadAccel, longitudinal, 12, dt)
    this.suspension(dt, longitudinal, lateral)

    this.frontWheelSpeed = frontU
    this.rearWheelSpeed = u * (1 - lock) * (1 + 0.16 * drift * this.throttle)
    this.frontTravel += this.frontWheelSpeed * dt
    this.rearTravel += this.rearWheelSpeed * dt
    const scrub = smooth(3.5, 11, speed)
    const rear = Math.max(smooth(0.09, 0.39, Math.abs(alphaR)), this.ebrake * 0.9) * scrub
    const front = smooth(0.115, 0.34, Math.abs(alphaF)) * 0.58 * scrub
    this.rearSlip = approach(this.rearSlip, rear, rear > this.rearSlip ? 17 : 7, dt)
    // Hear the tires approaching their limit before there is enough true
    // slip for smoke or skid marks. Straight cruising stays quiet.
    const load = Math.max(Math.hypot(xf, yf) / frontMax, Math.hypot(xr, yr) / rearMax)
    const demand = Math.max(this.pressure, Math.abs(frontDemand), Math.abs(rearDemand))
    const slip = Math.max(front, rear, 0.32 * smooth(0.67, 0.99, load) * demand * scrub)
    this.slip = approach(this.slip, slip, slip > this.slip ? 17 : 7, dt)
  }

  private suspension(dt: number, fx: number, fy: number) {
    const lean = fy * 0.0025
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

const poseFields = [
  'x',
  'z',
  'yaw',
  'yawRate',
  'roll',
  'pitch',
  'steer',
  'frontTravel',
  'rearTravel',
] as const

/** Render between two solved poses. In particular a 144 Hz display must not
 * repeat every sixth camera position or predict a path through a barrier.
 * Race timing, contacts and input always use the original simulation car. */
export class CarFrame {
  private previous = new Car()
  private display = new Car()

  capture(car: Car) {
    for (const field of poseFields) this.previous[field] = car[field]
  }

  sample(car: Car, remainder: number) {
    const pose = Object.assign(this.display, car)
    const t = clamp(remainder / PHYSICS_STEP, 0, 1)
    // The simulator keeps yaw and tread travel continuous across revolutions.
    for (const field of poseFields) {
      const from = this.previous[field]
      pose[field] = from + (car[field] - from) * t
    }
    return pose
  }
}
