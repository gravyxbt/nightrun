// Capture consistent gameplay perspectives from the developer build for art review.
// Use a clean local server so a live edit cannot restart the capture run.
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { resolve } from 'node:path'
import { mkdirSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const dir = resolve(process.argv[2] || '.playtest/graphics')
mkdirSync(dir, { recursive: true })
const root = resolve(process.argv[3] || '.')
const server = await createServer({
  root,
  configFile: resolve(root, 'vite.config.ts'),
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  logLevel: 'error',
})
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  headless: true,
  args: ['--enable-gpu', '--enable-unsafe-swiftshader'],
})
const errors = []
const poses = {}
const width = Number(process.env.WIDTH) || 1600
const height = Number(process.env.HEIGHT) || 940
const choices = process.env.SHOTS?.split(',')
const has = (name) => !choices || choices.includes(name)
async function open(phone = false) {
  const p = await browser.newPage(
    phone
      ? {
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
          deviceScaleFactor: 2,
        }
      : { viewport: { width, height } },
  )
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall')) {
      console.warn(m.text().slice(-1300))
      if (m.type() === 'error') errors.push(m.text())
    }
  })
  const start = phone ? 'start-phone' : 'start'
  if (has(start)) {
    // Hold one real resource while recording the loading frame.
    let release
    const gate = new Promise((done) => (release = done))
    await p.route('**/models/bay.glb', async (route) => {
      await gate
      await route.continue()
    })
    await p.goto(url, { waitUntil: 'domcontentloaded' })
    await p.waitForFunction(() => document.querySelector('#loading svg'))
    await p.evaluate(() => document.fonts.ready)
    await p.waitForTimeout(460)
    await p.screenshot({ type: 'jpeg', quality: 96, path: resolve(dir, start + '.jpg') })
    release()
  } else await p.goto(url)
  await p.waitForFunction(() => window.ready && !document.querySelector('#loading'), null, { timeout: 45000 })
  await p.evaluate(async () => {
    await document.fonts.ready
    // Keep quality consistent across a sequence of screenshot encodes, which
    // can block frames long enough to trigger the adaptive resolution budget.
    game.adapt = () => {}
    game.traffic = new game.traffic.constructor()
    game.traffic.step = () => 0
    if (view.graphics) {
      view.graphics('Ultra')
      game.hud.graphics = game.settings.graphics = 'Ultra'
    }
  })
  return p
}
async function capture(page, name) {
  if (!has(name)) return
  await page.waitForTimeout(350)
  const pose = await page.evaluate(() => {
    const { player, camera, renderer } = view
    const valid =
      player.root.visible &&
      [player.rolling, car.frontTravel, car.rearTravel].every(
        (value) => value === undefined || Number.isFinite(value),
      ) &&
      player.shell.matrixWorld.elements.every(Number.isFinite) &&
      camera.matrixWorld.elements.every(Number.isFinite) &&
      !renderer.getContext().isContextLost() &&
      renderer.getContext().getError() === 0
    if (!valid) return null
    return [car.x, car.z, car.yaw, car.speed, view.mode, view.orbit].map((n) => +n.toFixed(5))
  })
  assert.ok(pose, 'Invalid car transform or WebGL state at ' + name)
  poses[name] = pose
  const path = resolve(dir, name + '.jpg')
  await page.screenshot({ type: 'jpeg', quality: 96, path })
  console.log(
    name,
    await page.evaluate(() => ({
      quality: window.view.quality,
      draws: view.renderer.info.render.calls,
      tris: view.renderer.info.render.triangles,
    })),
  )
}
try {
  const page = await open()
  const show = async (name, opts = {}) => {
    if (!has(name)) return
    await page.evaluate(
      async ({
        x,
        z,
        yaw = 0,
        orbit = 0,
        hood = false,
        paint = 0,
        garage = false,
        traffic = false,
        coast = false,
      }) => {
        const { SPAWN, direction, heading, roads, lerp, clearance, HW } = await import('/src/world.ts')
        let pos = x === undefined ? SPAWN : { x, z, yaw }
        if (coast) {
          const path = roads.find((e) => e.from === 'o0-1' && e.to === 'o0-2').path
          pos = { ...lerp(path[6], path[7], 0.5), yaw: heading(direction(path[6], path[7])) }
        }
        if (clearance(pos) > HW - 2.4)
          throw new Error('Camera setup places the coupe outside the road at ' + JSON.stringify(pos))
        game.pause(null)
        game.teleport(pos)
        game.paint(paint)
        view.mode = hood ? 2 : 0
        view.field = hood ? 68 : 55
        if (garage) game.pause('garage')
        view.orbit = orbit
        game.orbitPointer = -1
        if (traffic) {
          game.traffic.cars.forEach((c, i) => {
            if (i < 3) {
              c.x = [-7.4, -2.6, 2.6][i]
              c.z = [59, 51, 55][i]
              c.yaw = i === 2 ? Math.PI : 0
              c.kind = i
            }
          })
          game.traffic.step = () => 0
        }
        game.dirty = true
      },
      opts,
    )
    await capture(page, name)
  }
  await capture(page, 'avenue')
  await show('garage', { garage: true })
  await show('front', { garage: true, orbit: Math.PI, paint: 1 })
  await show('downtown', { x: -2.6, z: 32 })
  await show('tower', { x: -2.6, z: -47 })
  await show('side', { x: -2.6, z: 46, orbit: -1.13, paint: 4 })
  await show('hood', { hood: true })
  await show('bayshore', { coast: true })
  await show('harbor', { coast: true, orbit: 1.37 })
  await show('bridge', { x: -58, z: -962, yaw: -0.92 })
  await show('south', { x: 0, z: 944, yaw: Math.PI })
  await show('express', { x: 955, z: -20, yaw: -0.04 })
  await show('wheel', { x: -69, z: 931, yaw: 2.45 })
  await show('port', { x: -649, z: -1014, yaw: -0.73 })
  await show('west', { x: -944, z: 0, yaw: -Math.PI / 2 })
  await show('sunset', { x: -754, z: 1014, yaw: -1.83 })
  await show('trees', { x: 3, z: -140, yaw: -0.9 })
  await show('passing', { x: -2.6, z: 61.5, yaw: 0.35, hood: true, traffic: true })
  await show('traffic', { traffic: true })
  if (has('pause')) {
    await page.keyboard.press('Escape')
    await capture(page, 'pause')
    await page.keyboard.press('Escape')
  }
  if (has('map')) {
    await page.keyboard.press('m')
    await capture(page, 'map')
    await page.keyboard.press('Escape')
  }
  const stages = ['nitro', 'rush', 'rolling', 'drift', 'spray', 'sweep']
  if (['gate', 'race', 'lineup', ...stages].some(has)) {
    await page.evaluate(async () => {
      window.advanceFrame = game.tick
      game.tick = () => {}
      await new Promise((done) => requestAnimationFrame(done))
      game.orbitPointer = null
      game.paint(0)
      view.mode = 0
      view.field = 55
      window.advanceUntilCapture = (count) => {
        game.accumulator = 0.000001
        const start = game.lastFrame
        for (let n = 1; n <= count; n++) advanceFrame(start + (n * 1000) / 60)
      }
    })
  }
  if (has('gate')) {
    await page.evaluate(() => {
      game.orbitPointer = null
      game.startRace(0)
      const g = game.race.route.gates[0]
      game.teleport({ x: g.x - Math.sin(g.yaw) * 26, z: g.z + Math.cos(g.yaw) * 26, yaw: g.yaw })
      game.race.time = 4.75
      advanceUntilCapture(21)
    })
    await capture(page, 'gate')
  }
  for (const [name, course] of [
    ['race', 0],
    ['lineup', 2],
  ]) {
    if (!has(name)) continue
    await page.evaluate((index) => {
      view.mode = index === 0 ? 0 : 1
      view.field = index === 0 ? 55 : 59
      game.startRace(index)
      game.race.time = -0.075
      advanceUntilCapture(index === 0 ? 21 : 45)
    }, course)
    await capture(page, name)
  }
  if (stages.some(has)) {
    // Run identical input traces at 60 Hz in each build. The browser still
    // runs the actual race, 120 Hz physics, HUD, camera and effects for each
    // frame. Stop time while encoding, so a faster GPU gets the same pose.
    await page.evaluate(async () => {
      window.driveCapture = (from, to, slide = false) => {
        let frame = 0
        const t = game.lastFrame
        game.controls.read = () => ({
          throttle: 1,
          brake: 0,
          steer: slide && frame > 150 ? 1 : 0,
          handbrake: slide && frame > 150 && frame <= 192,
          boost: slide ? frame <= 150 : frame <= 222,
        })
        for (frame = from + 1; frame <= to; frame++) advanceFrame(t + ((frame - from) * 1000) / 60)
      }
      let seed = 1783
      Math.random = () => (seed = Math.imul(48271, seed) >>> 0) / 4294967296
      game.orbitPointer = null
      game.paint(0)
      view.mode = 0
      view.field = 55
      game.startRace(0)
      game.race.time = 0
      game.accumulator = 0.000001
    })
    if (['nitro', 'rush', 'spray', 'sweep'].some(has)) {
      await page.evaluate(() => driveCapture(0, 136))
      await capture(page, 'nitro')
      if (['rush', 'spray', 'sweep'].some(has)) {
        await page.evaluate(() => driveCapture(136, 222))
        await capture(page, 'rush')
        if (has('spray') || has('sweep')) {
          await page.evaluate(() => driveCapture(222, 251))
          await capture(page, 'spray')
          if (has('sweep')) {
            await page.evaluate(() => {
              game.orbitPointer = -1
              view.orbit = -0.73
              driveCapture(251, 268)
            })
            await capture(page, 'sweep')
          }
        }
      }
    }
    if (has('rolling') || has('drift')) {
      await page.evaluate(async () => {
        const { SPAWN } = await import('/src/world.ts')
        game.race = null
        game.traffic = new game.traffic.constructor()
        game.teleport(SPAWN)
        game.paint(4)
        game.accumulator = 0.000001
        game.orbitPointer = -1
        view.mode = 0
        view.field = 55
        view.orbit = -1.18
        driveCapture(0, 122, true)
      })
      await capture(page, 'rolling')
      if (has('drift')) {
        await page.evaluate(() => {
          view.orbit = -0.245
          driveCapture(122, 207, true)
        })
        await capture(page, 'drift')
      }
    }
  }
  await page.close()
  if (['phone', 'landscape', 'start-phone', 'garage-phone', 'tablet'].some(has)) {
    const mobile = await open(true)
    await capture(mobile, 'phone')
    await mobile.setViewportSize({ width: 852, height: 393 })
    await capture(mobile, 'landscape')
    if (has('garage-phone') || has('tablet')) {
      await mobile.setViewportSize({ width: 390, height: 844 })
      await mobile.evaluate(() => game.pause('garage'))
      await capture(mobile, 'garage-phone')
      await mobile.setViewportSize({ width: 768, height: 1024 })
      await capture(mobile, 'tablet')
    }
  }
  assert.deepEqual(errors, [])
  if (!choices) writeFileSync(resolve(dir, 'poses.json'), JSON.stringify(poses, null, 2) + '\n')
} finally {
  await browser.close()
  await server.close()
}
