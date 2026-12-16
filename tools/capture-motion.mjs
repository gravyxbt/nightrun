// Capture the bay, a nitro launch and a slide at the same 30 fps in both builds.
// Only the frame clock and control inputs are scripted during each take.
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const [tag, app = '.'] = process.argv.slice(2)
if (!tag || !/^[a-z0-9_-]+$/i.test(tag)) throw Error('Expected a capture name and an optional game directory')
const root = resolve(app)
const path = resolve('.playtest/reel', tag)
mkdirSync(path, { recursive: true })
const server = await createServer({
  root,
  configFile: resolve(root, 'vite.config.ts'),
  server: { host: '127.0.0.1', watch: null, port: 0, hmr: false },
  logLevel: 'error',
})
await server.listen()
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  headless: true,
  args: ['--enable-gpu', '--enable-unsafe-swiftshader'],
})
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1152, height: 678 } })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.waitForFunction(() => window.ready && !document.getElementById('loading'))
  await page.evaluate(async () => {
    await document.fonts.ready
    game.adapt = () => {}
    if (view.graphics) view.graphics('Ultra')
    const { SPAWN, clearance } = await import('/src/world.ts')
    const { uTime } = await import('/src/assets.ts')
    const tick = game.tick
    game.tick = () => {}
    await new Promise((done) => requestAnimationFrame(done))
    let frames = 0
    let seed = 0x5cd9c3
    Math.random = () => (seed = Math.imul(48271, seed) >>> 0) / 4294967296
    let t = game.lastFrame
    window.clip = (scene, begin, end) => {
      if (begin === 0) {
        game.race = null
        game.pause(null)
        game.traffic = new game.traffic.constructor()
        game.teleport(scene === 'bay' ? { x: -58, z: -962, yaw: -0.92 } : SPAWN)
        view.mode = 0
        view.field = 55
        game.started = false
        game.paint(scene === 'slide' ? 4 : 0)
        game.orbitPointer = -1
        if (scene === 'launch') {
          game.startRace(0)
          game.race.time = -0.68
        }
        uTime.value = 0
        game.accumulator = 0.000001
      }
      let frame = 0
      const launch = scene === 'launch',
        slide = scene === 'slide'
      game.controls.read = () => ({
        throttle: slide || launch ? 1 : 0,
        brake: 0,
        steer: slide && frame > 150 ? 1 : 0,
        handbrake: slide && frame > 150 && frame <= 192,
        boost: launch || (slide && frame <= 150),
      })
      for (frame = begin + 1; frame <= end; frame++) {
        if (scene === 'bay') view.orbit = 0.45 * Math.cos(Math.min(1, (frame - 1) / 167) * Math.PI)
        if (slide)
          view.orbit =
            -0.125 - 0.88 * (0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, (frame - 71) / 100))))
        tick(t + (++frames * 1000) / 60)
      }
      if (clearance(car) > 9.4) throw Error('Outside street')
      return [scene, end, car.x, car.z, car.yaw, car.speed].map((a) =>
        typeof a === 'number' ? +a.toFixed(4) : a,
      )
    }
  })
  let frame = 0
  const positions = []
  for (const [scene, start, stop] of [
    ['bay', 0, 168],
    ['launch', 0, 262],
    ['slide', 78, 220],
  ]) {
    if (start) await page.evaluate(([scene, end]) => clip(scene, 0, end), [scene, start])
    for (let i = start; i < stop; i += 2) {
      const state = await page.evaluate(([scene, f]) => clip(scene, f, f + 2), [scene, i])
      positions.push(state)
      await page.screenshot({
        path: path + '/' + String(++frame).padStart(4, '0') + '.jpg',
        type: 'jpeg',
        quality: 96,
      })
    }
    console.log(frame, scene, positions.at(-1))
  }
  assert.deepEqual(errors, [])
  writeFileSync(path + '/run.json', JSON.stringify(positions))
  await page.close()
  const label = await browser.newPage({ viewport: { width: 2304, height: 62 } })
  await label.setContent(
    `<style>body{margin:0;background:#070c1a;color:#eff5ff;display:flex;letter-spacing:3px;font:700 23px/1 Arial,sans-serif}div{display:flex;width:50%;align-items:center;justify-content:space-between;padding:0 28px;height:62px}em{letter-spacing:-.5px;font:italic 900 24px 'Arial Black'}em:before {content:'///';color:#ff2067;margin-right:6px;letter-spacing:1px}b{font:inherit;color:#c4d3e7}div+div b {color:#6ceefa}</style><div><em>NIGHTRUN</em><b>BEFORE</b></div><div><em>NIGHTRUN</em><b>AFTER</b></div>`,
  )
  await label.screenshot({ path: resolve('.playtest/reel/heading.png') })
} finally {
  await browser.close()
  await server.close()
}
