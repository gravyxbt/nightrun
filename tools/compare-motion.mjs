// Encode the original frames side by side, with labels outside both game views.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import assert from 'node:assert/strict'

const [a, b, out = 'assets/NIGHTRUN-comparison.mp4'] = process.argv.slice(2)
if (!a || !b) throw Error('Expected the names of two captures made with capture-motion.mjs')
const root = resolve('.playtest/reel')
const trace = (tag) => JSON.parse(readFileSync(resolve(root, tag, 'run.json'), 'utf8'))
const before = trace(a)
assert.ok(before.length > 0, 'Empty driving trace')
assert.deepEqual(before, trace(b), 'Driving inputs produced different paths')
const frames = (tag) => ['-framerate', '30', '-i', resolve(root, tag, '%04d.jpg')]
const output = resolve(out)
mkdirSync(dirname(output), { recursive: true })
execFileSync(
  'ffmpeg',
  [
    '-loglevel',
    'error',
    '-y',
    ...frames(a),
    ...frames(b),
    '-loop',
    '1',
    '-framerate',
    '30',
    '-i',
    resolve(root, 'heading.png'),
    '-filter_complex',
    '[0:v][1:v]hstack=inputs=2:shortest=1[v];[2:v][v]vstack=inputs=2:shortest=1,scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p[out]',
    '-map',
    '[out]',
    '-an',
    '-c:v',
    'libx264',
    '-crf',
    '18',
    '-preset',
    'medium',
    '-color_range',
    'tv',
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-movflags',
    '+faststart',
    '-frames:v',
    String(before.length),
    output,
  ],
  { stdio: 'inherit' },
)
console.log(before.length, 'matched frames at 30 fps', output)
