import { webkit } from 'playwright-core'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
mkdirSync('.playtest', { recursive: true })
const b = await webkit.launch()
try {
  const e = []
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } })
  p.on('pageerror', (x) => {
    e.push(x.message)
    console.log(x.message)
  })
  p.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) console.log(m.text().slice(-850))
    if (m.type() === 'error') e.push(m.text())
  })
  await p.goto(process.env.NIGHTRUN_URL || pathToFileURL(resolve('dist/NIGHTRUN.html')).href)
  await p.waitForFunction(() => window.ready && !document.querySelector('#loading'), null, { timeout: 40000 })
  await p.screenshot({ path: '.playtest/webkit-rc.jpg', quality: 94 })
  await p.keyboard.down('w')
  await p.waitForFunction(() => +document.querySelector('#speed').textContent >= 32)
  await p.keyboard.up('w')
  console.log('Speed', await p.locator('#speed').innerText())
  await p.keyboard.press('Escape')
  console.log('Options', await p.locator('.settings').innerText())
  for (const preset of ['Ultra', 'Fast', 'Auto']) {
    await p.locator('[data-act=graphics]').click()
    assert.equal(await p.locator('[data-act=graphics] b').innerText(), preset)
    await p.waitForTimeout(150)
    const [width, height, err] = await p.evaluate(() => {
      const gl = document.querySelector('#game').getContext('webgl2')
      return [gl.drawingBufferWidth, gl.drawingBufferHeight, gl.getError()]
    })
    assert.ok(width > 0 && height > 0)
    assert.equal(err, 0, 'WebGL failure in ' + preset)
    console.log('WebKit', preset, width, height)
  }
  await p.keyboard.press('Escape')
  await p.keyboard.press('m')
  await p.keyboard.press('Enter')
  await p.waitForFunction(() => document.querySelector('#checkpoint').innerText.includes('10'))
  await p.waitForFunction(() => document.querySelector('#game').getContext('webgl2').drawingBufferWidth > 0)
  assert.equal(await p.evaluate(() => document.querySelector('#game').getContext('webgl2').getError()), 0)
  assert.deepEqual(e, [])
} finally {
  await b.close()
}
