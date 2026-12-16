// Runs the real renderer and simulation through Tower Rush in a fresh browser.
// Inject inputs, never vehicle position, telemetry or performance samples.
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const dir = resolve(process.argv[2] || '.playtest/drive')
mkdirSync(dir, { recursive: true })
const root = resolve(process.argv[3] || '.')
const server = await createServer({
  root,
  configFile: resolve(root, 'vite.config.ts'),
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  logLevel: 'error',
})
await server.listen()
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  headless: true,
  args: ['--enable-gpu', '--enable-unsafe-swiftshader'],
})
const width = Number(process.env.WIDTH) || 1280
const height = Number(process.env.HEIGHT) || 800
const errors = []
try {
  const page = await browser.newPage({ viewport: { width, height } })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(-1100))
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.ready)
  console.log(
    await page.evaluate(() => ({
      readyMs: Math.round(performance.now()),
      quality: view.quality,
      detail: [view.renderer.domElement.width, view.renderer.domElement.height],
    })),
  )
  await page.keyboard.press('m')
  await page.keyboard.press('Enter')
  await page.evaluate(async () => {
    const { Path, clamp, distance, angleDiff, heading, direction, plus, forward } =
      await import('/src/world.ts')
    const race = game.race
    const path = new Path(race.route.points),
      limits = []
    for (let s = 0; s < path.length + 4; s += 3) {
      const a = path.at(s - 8),
        b = path.at(s),
        c = path.at(s + 8)
      const turn = angleDiff(heading(direction(a, b)), heading(direction(b, c)))
      limits.push(Math.min(70, Math.sqrt(80 / Math.max(0.0001, Math.abs(turn)))))
    }
    for (let i = limits.length - 2; i >= 0; i--)
      limits[i] = Math.min(limits[i], Math.sqrt(limits[i + 1] ** 2 + 2 * 8.7 * 3))
    let progress = 0
    window.intervals = []
    window.longFrames = []
    window.scales = []
    const resize = view.resize.bind(view)
    view.resize = () => {
      resize()
      scales.push({
        at: +race.time.toFixed(2),
        quality: +view.quality.toFixed(3),
        samples: view.fx.target.samples,
      })
    }
    let last = performance.now()
    game.controls.read = () => {
      const now = performance.now()
      if (race.time > 0 && !game.panel) {
        intervals.push(now - last)
        if (now - last > 42) {
          longFrames.push({
            at: +race.time.toFixed(2),
            ms: +(now - last).toFixed(1),
            gate: race.next,
            height: view.fx.target.height,
            draws: view.renderer.info.render.calls,
          })
        }
      }
      last = now
      let best = distance(car, path.at(progress)),
        nearest = progress
      for (let d = -2; d <= 10; d += 0.25) {
        const err = distance(car, path.at(progress + d))
        if (err < best) {
          best = err
          nearest = progress + d
        }
      }
      progress = clamp(nearest, 0, path.length)
      const look = progress + 6 + car.speed * 0.45,
        target = path.at(look)
      const aim = plus(target, forward(target.yaw), Math.max(0, look - path.length))
      const angle = angleDiff(heading(direction(car, aim)), car.yaw)
      const error = (limits[Math.floor((progress + 3) / 3)] ?? 72) - car.speed
      return {
        throttle: clamp(error * 3 + 0.2),
        brake: clamp(-error * 1.2),
        steer: clamp(angle * 4.8 - car.yawRate * 0.15, -1, 1),
        handbrake: false,
        boost: false,
      }
    }
  })
  const seconds = Number(process.env.DRIVE_SECONDS) || 0
  await page.waitForFunction((s) => game.panel === 'finish' || (s > 0 && game.race.time > s), seconds, {
    timeout: 90000,
  })
  const report = await page.evaluate(() => {
    const frames = intervals.length
    const ms = intervals.reduce((a, b) => a + b, 0)
    const percentile = (q) => +intervals[Math.round((frames - 1) * q)].toFixed(2)
    intervals.sort((a, b) => a - b)
    return {
      place: game.race.place,
      seconds: +game.race.time.toFixed(3),
      gates: game.race.next,
      complete: game.race.finished,
      best: game.settings.best[0],
      frames,
      fps: +((1000 * frames) / ms).toFixed(2),
      medianMs: percentile(0.5),
      p95Ms: percentile(0.95),
      p99Ms: percentile(0.99),
      maxMs: percentile(1),
      scales,
      over42: longFrames.length,
      longest: longFrames.sort((a, b) => b.ms - a.ms).slice(0, 5),
      quality: view.quality,
      renderResolution: [view.fx.target.width, view.fx.target.height],
      outputResolution: [view.renderer.domElement.width, view.renderer.domElement.height],
    }
  })
  console.log(report)
  if (!seconds) {
    assert.ok(report.complete)
    assert.equal(report.gates, 10)
    assert.equal(report.place, 1)
    assert.ok(report.best > 0)
  }
  await page.waitForTimeout(380)
  await page.screenshot({ path: resolve(dir, 'result.jpg'), quality: 95 })
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
