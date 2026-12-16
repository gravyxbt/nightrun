import { DRIFT_BREAK_IMPACT, type Car } from './physics.ts'
import { clamp } from './world.ts'

/** Reward distance at a real sideslip angle, with a short window to link slides. */
export class Drift {
  points = 0
  multiplier = 1
  private duration = 0
  private grace = 0

  // Show only whole points that will bank if the driver exits cleanly.
  get score() {
    return this.duration > 0.26 ? Math.floor(this.points) : 0
  }

  reset() {
    this.points = this.duration = this.grace = 0
    this.multiplier = 1
  }
  step(car: Car, dt: number, impact: number) {
    if (impact > DRIFT_BREAK_IMPACT) {
      this.reset()
      return 0
    }
    const angle = car.driftAngle
    if (angle > 0) {
      this.duration += dt
      this.multiplier = 1 + Math.min(4, Math.floor(this.duration / 0.76))
      this.points += dt * car.speed * clamp((angle - 0.08) * 1.8) * 14 * this.multiplier
      this.grace = 0.85
    } else if (this.grace > 0) {
      this.grace -= dt
      if (this.grace <= 0) {
        const total = this.score
        this.reset()
        return total
      }
    }
    return 0
  }
}
