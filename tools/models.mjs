import { existsSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const mac = '/Applications/Blender.app/Contents/MacOS/Blender'
const blender = process.env.BLENDER || (existsSync(mac) ? mac : 'blender')
for (const target of ['car', 'city', 'gantry', 'trees', 'bay', 'traffic', 'rivals', 'promenade']) {
  const result = spawnSync(
    blender,
    [
      '--background',
      '--factory-startup',
      '--python-exit-code',
      '1',
      '--python',
      resolve('tools/build_' + target + '.py'),
    ],
    { stdio: 'inherit' },
  )
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status || 1)
}
