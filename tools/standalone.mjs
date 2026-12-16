// Package the production build as a portable, offline file without fetches to file://.
import { copyFileSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { resolve, dirname, extname } from 'node:path'
const file = (path) => resolve('dist', path)
const mime = {
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
}
function asURI(path) {
  const type = mime[extname(path)]
  if (!type) throw Error('Unknown asset format ' + path)
  return 'data:' + type + ';base64,' + readFileSync(file(path)).toString('base64')
}
const files = {}
for (const folder of ['models', 'textures']) {
  for (const name of readdirSync(file(folder))) {
    if (name.startsWith('.')) continue
    const path = folder + '/' + name
    files[path] = asURI(path)
  }
}
let js = ''
const index = readFileSync(file('index.html'), 'utf-8')
let html = index
  .replace(/<script[^>]*src="([^"]+)"[^>]*><\/script>/g, (_tag, path) => {
    js += readFileSync(file(path), 'utf-8')
    return ''
  })
  .replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_tag, path) => {
    // Vite emits the two loading photographs next to the CSS. Only the
    // matching orientation is requested online. Embed both for file://.
    const css = readFileSync(file(path), 'utf-8').replace(
      /url\((['"]?)(?:\.\/)?(loading[-\w]+\.webp)\1\)/g,
      (_, _quote, image) => 'url(' + asURI(resolve(dirname(file(path)), image)) + ')',
    )
    if (/url\((?!["']?data:)/.test(css)) throw Error('A stylesheet contains an external asset')
    return '<style>' + css + '</style>'
  })
  .replace(/href="[^"]*mark\.svg"/, () => 'href="' + asURI('mark.svg') + '"')
if (!js || html.includes('src="./assets/') || !html.includes('@font-face'))
  throw Error('Unrecognized Vite build layout')
const licenses = ['three', '@fontsource/barlow', '@fontsource/barlow-condensed', '@fontsource/rajdhani']
  .map((pkg) => pkg + '\n' + readFileSync('node_modules/' + pkg + '/LICENSE', 'utf8'))
  .join('\n\n')
html = html.replace(
  '</body>',
  () =>
    '<script>window.nightrunFiles=' +
    JSON.stringify(files) +
    '</script>\n<script type="module">' +
    js.replace(/<\/script/gi, '<\\/script') +
    '</script>\n</body>',
)
html = html.replace('</html>', () => '<!--\n' + licenses.replaceAll('--', '—') + '\n-->\n</html>')
writeFileSync(file('NIGHTRUN.html'), html)
writeFileSync(file('THIRD_PARTY.txt'), licenses)
copyFileSync('assets/nightrun.jpg', file('nightrun.jpg'))
console.log('Offline game: dist/NIGHTRUN.html (' + (Buffer.byteLength(html) / 1048576).toFixed(1) + ' MiB)')
