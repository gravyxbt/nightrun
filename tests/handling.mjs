import assert from 'node:assert/strict'

// Replay the first junction on the finished game. Only drive through the controls
// and read the instruments. Keep the animation clock independent of GPU load.
async function replay(openGame, device, frameTicks) {
  const touch = device === 'touch'
  const page = await openGame(
    touch
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 960, height: 600 } },
  )
  const keys = { throttle: 'w', brake: 's', right: 'd', handbrake: 'Space', boost: 'Shift' }
  const points = await page.evaluate(async (device) => {
    const raf = window.requestAnimationFrame.bind(window)
    let queue = []
    window.requestAnimationFrame = (cb) => queue.push(cb)
    let now = await new Promise((resolve) => raf(resolve))
    // Input timestamps must share the clock used by the simulation.
    for (const name of [
      'keydown',
      'keyup',
      'pointerdown',
      'pointermove',
      'pointerup',
      'lostpointercapture',
    ]) {
      window.addEventListener(name, (e) => Object.defineProperty(e, 'timeStamp', { value: now }), true)
    }
    if (device === 'pad') {
      const buttons = Array.from({ length: 17 }, () => ({ value: 0, pressed: false }))
      const pad = { connected: true, mapping: 'standard', axes: [0, 0], buttons }
      Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] })
      window.holdPad = (names) => {
        pad.axes[0] = +names.includes('right')
        for (const [key, id] of Object.entries({ throttle: 7, brake: 6, handbrake: 1, boost: 0 })) {
          buttons[id].pressed = names.includes(key)
          buttons[id].value = +buttons[id].pressed
        }
      }
    }
    window.advance = ([ticks, period]) => {
      for (let i = 0; i < ticks; i += period) {
        now += (Math.min(period, ticks - i) * 1000) / 120
        const pending = queue
        queue = []
        for (const callback of pending) callback(now)
      }
      const el = (id) => document.getElementById(id)
      return {
        speed: +el('speed').textContent,
        gear: el('gear').textContent,
        drift: el('drift').hidden ? null : el('drift').textContent,
        best: JSON.parse(localStorage.getItem('nightrun:1') || '{}').driftBest,
      }
    }
    return Object.fromEntries(
      [...document.querySelectorAll('[data-drive]')].map((el) => {
        const rect = el.getBoundingClientRect()
        return [el.dataset.drive, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }]
      }),
    )
  }, device)
  const cdp = touch ? await page.context().newCDPSession(page) : null
  const trace = []
  let last = []
  async function hold(names, ticks) {
    if (touch) {
      const fingers = names.map((key, id) => ({ id, ...points[key] }))
      if (last.length !== names.length) {
        if (last.length) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        if (names.length)
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers })
      } else if (names.some((key, i) => last[i] !== key)) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers })
      }
      const held = await page
        .locator('.pedal.held')
        .evaluateAll((els) => els.map((el) => el.dataset.drive).sort())
      assert.deepEqual(held, [...names].sort())
    } else if (device === 'pad') {
      await page.evaluate((names) => window.holdPad(names), names)
    } else {
      for (const k of last) if (!names.includes(k)) await page.keyboard.up(keys[k])
      for (const k of names) if (!last.includes(k)) await page.keyboard.down(keys[k])
    }
    last = names
    trace.push(await page.evaluate((args) => window.advance(args), [ticks, frameTicks]))
  }
  // Reach 80 km/h, brake to 65, then flick the handbrake for 200 ms.
  await hold(['throttle'], 336)
  await hold(['brake'], 36)
  await hold([], 60)
  await hold(['right', 'handbrake'], 24)
  await hold(['right', 'throttle'], 72)
  await hold(['right', 'throttle'], 60)
  await hold(['throttle'], 180)
  // Keep accelerating through a road reset, then slide the gas thumb to nitro.
  await page.keyboard.press('r')
  await hold(['throttle'], 60)
  await hold(touch ? ['boost'] : ['throttle', 'boost'], 120)
  await page.close()
  return trace
}

export async function verifyHandling(openGame) {
  const keys = await replay(openGame, 'keyboard', 4)
  assert.ok(keys[0].speed >= 77 && keys[0].speed <= 83, 'Launch to 80 km/h')
  assert.ok(keys[4].drift && keys[5].drift, 'Hold the slide through the corner')
  assert.ok(!keys[6].drift && keys[6].best > 50 && keys[6].speed > 78, 'Bank on exit')
  assert.ok(keys[7].speed > 10 && keys[7].speed < 20, 'Keep accelerating after reset')
  assert.ok(keys[8].speed > 58, 'Deliver the full nitro launch')
  assert.deepEqual(await replay(openGame, 'touch', 6), keys)
  assert.deepEqual(await replay(openGame, 'pad', 2), keys)
  console.log('Matched drift, reset and nitro on keyboard, touch and controller at 30, 20 and 60 Hz.')
}
