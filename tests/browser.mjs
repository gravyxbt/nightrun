// Use the standalone file by default, or test a deployed build in a clean browser.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { verifyHandling } from './handling.mjs'

const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }),
  headless: true,
  args: ['--enable-gpu', '--enable-unsafe-swiftshader'],
})
const url = process.env.NIGHTRUN_URL || pathToFileURL(resolve('dist/NIGHTRUN.html')).href
const origin = new URL(url).origin
const errors = []
const dir = resolve('.playtest')
mkdirSync(dir, { recursive: true })
async function openGame(options) {
  const page = await browser.newPage(options)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(-600))
  })
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== origin)
      errors.push('Unexpected external asset ' + r.url())
  })
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  await page.goto(url)
  await page.waitForFunction(() => window.ready && !document.querySelector('#loading'), null, {
    timeout: 30000,
  })
  await page.evaluate(() => document.fonts.ready)
  return page
}
const snapshot = (page, name) => page.screenshot({ path: resolve(dir, name + '.png') })
try {
  const page = await openGame({ viewport: { width: 1440, height: 900 } })
  const k = page.keyboard
  const read = (key) => page.locator(key).textContent()
  const waitSpeed = (target) =>
    page.waitForFunction((t) => Number(document.getElementById('speed').textContent) >= t, target, {
      timeout: 12000,
    })
  const click = (act) =>
    page
      .locator('[data-act="' + act + '"]')
      .first()
      .click()
  await snapshot(page, 'release')
  assert.equal(await read('#speed'), '000')
  await k.down('w')
  await k.down('Shift')
  await waitSpeed(75)
  await snapshot(page, 'accelerate')
  await k.up('Shift')
  await k.up('w')
  await k.press('r')
  await page.waitForFunction(() => document.getElementById('speed').textContent === '000')
  await k.down('s')
  await page.waitForFunction(() => document.getElementById('gear').textContent === 'R')
  await k.up('s')
  await k.press('r')
  for (const text of ['Wide camera', 'Hood camera', 'Chase camera']) {
    await k.press('c')
    assert.equal(await read('#toast'), text)
  }
  await click('sound')
  assert.equal(await page.locator('[data-act="sound"]').getAttribute('aria-label'), 'Enable sound')
  await click('pause')
  assert.equal(await read('h1'), 'Paused')
  const presetLabel = '[data-act="graphics"] b'
  assert.equal(await read(presetLabel), 'Auto')
  for (const mode of ['Ultra', 'Fast']) {
    await click('graphics')
    assert.equal(await read(presetLabel), mode)
  }
  await click('units')
  await click('resume')
  await page.waitForFunction(() => document.getElementById('unit').textContent === 'MPH')
  await k.press('g')
  await page.getByRole('button', { name: 'Crimson', exact: true }).click()
  assert.equal(await read('#paint-name'), 'Crimson')
  await click('resume')
  await page.reload()
  await page.waitForFunction(() => window.ready)
  await k.press('Escape')
  assert.equal(await read(presetLabel), 'Fast')
  await click('graphics')
  assert.equal(await read(presetLabel), 'Auto')
  await click('resume')
  await k.press('g')
  assert.equal(await read('#paint-name'), 'Crimson')
  await page.getByRole('button', { name: 'Moonstone', exact: true }).click()
  await k.press('Escape')
  await k.press('h')
  assert.equal(await read('h1'), 'Controls')
  await k.press('Escape')
  await click('map')
  await page.getByRole('button', { name: /Harbor Run/ }).click()
  await click('gps')
  assert.match(await read('#toast'), /Harbor Run/)
  await k.press('m')
  await page.getByRole('button', { name: /Tower Rush/ }).click()
  await click('start')
  await k.down('ArrowUp')
  await waitSpeed(50)
  await page.waitForFunction(() => document.getElementById('checkpoint').textContent === '2 / 10', null, {
    timeout: 20000,
  })
  await snapshot(page, 'release-race')
  await k.up('ArrowUp')
  await k.press('Escape')
  const time = await read('#elapsed')
  await page.waitForTimeout(200)
  assert.equal(await read('#elapsed'), time)
  await click('retry')
  await page.waitForFunction(() => document.getElementById('checkpoint').textContent === '1 / 10')
  await k.press('Escape')
  await click('free')
  await page.locator('#racebar').waitFor({ state: 'hidden', timeout: 2000 })
  await page.evaluate(() => {
    const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false }))
    const pad = { connected: true, mapping: 'standard', axes: [0, 0], buttons }
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
    window.pressPad = async (index) => {
      for (const pressed of [true, false]) {
        buttons[index].pressed = pressed
        buttons[index].value = Number(pressed)
        await new Promise((done) => requestAnimationFrame(done))
      }
    }
  })
  const controller = (button) => page.evaluate((i) => window.pressPad(i), button)
  await controller(12)
  assert.equal(await read('h1'), 'City map')
  await controller(13)
  assert.match(await read('.race-option.selected'), /Harbor Run/)
  await controller(0)
  await page.waitForFunction(() => document.getElementById('checkpoint').textContent === '1 / 24')
  await controller(9)
  assert.equal(await read('h1'), 'Paused')
  await controller(1)
  assert.equal(await page.locator('#menu').isVisible(), false)
  await page.close()
  console.log(
    'Desktop launch, driving, reverse, camera, controls, settings, saved paint, GPS, racing and gamepad menus passed.',
  )

  const mobile = await openGame({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  })
  await snapshot(mobile, 'release-phone')
  const touch = await mobile.context().newCDPSession(mobile)
  const at = async (key, id) => {
    const box = await mobile.locator('[data-drive="' + key + '"]').boundingBox()
    assert.ok(box)
    return { id, x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const gas = await at('throttle', 1),
    nitro = await at('boost', 2),
    left = await at('left', 3)
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [gas, nitro, left] })
  await mobile.waitForFunction(() => document.querySelectorAll('.pedal.held').length === 3)
  await mobile.waitForFunction(() => Number(document.getElementById('speed').textContent) > 18)
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await mobile.waitForFunction(() => !document.querySelector('.pedal.held'))
  await mobile.locator('#mini').tap()
  assert.equal(await mobile.locator('h1').textContent(), 'City map')
  await mobile.setViewportSize({ width: 852, height: 393 })
  await mobile.waitForTimeout(300)
  await snapshot(mobile, 'release-landscape')
  await mobile.getByRole('button', { name: /Bayshore Loop/ }).tap()
  await mobile.locator('[data-act="start"]').tap()
  await mobile.waitForFunction(
    () => document.getElementById('location').textContent === 'Bayshore Expressway',
  )
  assert.equal(await mobile.locator('#checkpoint').textContent(), '1 / 49')
  await mobile.close()
  console.log('Phone, landscape map, multi-touch driving and coast race passed.')
  await verifyHandling(openGame)
  assert.deepEqual(errors, [])
  console.log('No external asset requests, page errors or WebGL errors.')
} finally {
  if (errors.length) console.error(errors.slice(0, 3))
  await browser.close()
}
