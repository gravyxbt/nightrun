// Anonymous end-to-end verification for an already published static build.
// This only reads the public files and never triggers a deployment.
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const base = new URL(process.env.NIGHTRUN_URL || 'https://nightrun-shinsei.vercel.app/')
const root = resolve(process.argv[2] || 'dist')
const files = (await readdir(root, { recursive: true, withFileTypes: true })).filter((f) => f.isFile())
const paths = files.map((f) =>
  resolve(f.parentPath, f.name)
    .slice(root.length + 1)
    .replaceAll('\\', '/'),
)
for (const name of ['index.html', 'NIGHTRUN.html', 'models/coupe.glb', 'textures/asphalt.webp']) {
  assert.ok(paths.includes(name), 'Missing local build file ' + name)
}
let bytes = 0
async function verify(name, url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(45000) })
  assert.equal(response.status, 200, name + ' failed to load')
  const local = await readFile(resolve(root, name))
  const live = Buffer.from(await response.arrayBuffer())
  assert.ok(live.equals(local), 'Public bytes differ from the local build for ' + name)
  if (name.startsWith('assets/')) {
    assert.match(response.headers.get('cache-control') || '', /immutable/, 'Expected long cache for ' + name)
  }
  if (name.endsWith('.html')) {
    assert.match(response.headers.get('content-type') || '', /text\/html/)
  }
  bytes += live.length
}
for (let i = 0; i < paths.length; i += 4) {
  await Promise.all(
    paths.slice(i, i + 4).map((name) => verify(name, new URL(name === 'index.html' ? '' : name, base))),
  )
}
console.log(paths.length, 'public files match the build,', bytes, 'bytes verified.')
const html = await readFile(resolve(root, 'index.html'), 'utf8')
const cover = html.match(/property="og:image" content="([^"]+)"/)?.[1]
assert.ok(cover, 'Missing social preview')
const image = new URL(cover, base)
assert.equal(image.origin, base.origin, 'Preview should use the public game site')
await verify('nightrun.jpg', image)
console.log('Social preview verified.')
