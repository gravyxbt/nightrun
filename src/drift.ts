import type { Car } from './physics.ts'
import { clamp } from './world.ts'

/** Reward distance at a real sideslip angle, with a short window to link slides. */
export class Drift {
  points = 0
  multiplier = 1
  duration = 0
  grace = 0
  reset() {
    this.points = this.duration = this.grace = 0
    this.multiplier = 1
  }
  step(car: Car, dt: number, impact: number) {
    if (impact > 3.6) {
      this.reset()
      return 0
    }
    const lateral = car.vx * Math.cos(car.yaw) + car.vz * Math.sin(car.yaw)
    const angle = Math.atan2(Math.abs(lateral), car.forwardSpeed)
    if (car.forwardSpeed > 6 && car.speed > 9 && angle > 0.17 && angle < 1.22) {
      this.duration += dt
      this.multiplier = 1 + Math.min(4, Math.floor(this.duration / 0.76))
      this.points += dt * car.speed * clamp((angle - 0.08) * 1.8) * 14 * this.multiplier
      this.grace = 0.85
    } else if (this.grace > 0) {
      this.grace -= dt
      if (this.grace <= 0) {
        const total = this.duration > 0.26 ? Math.floor(this.points) : 0
        this.reset()
        return total
      }
    }
    return 0
  }
}
