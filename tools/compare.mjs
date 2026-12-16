// Package matched, unretouched game captures. The portable gallery embeds the
// original image bytes, so it can travel separately from a game build.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'

const [before, after, output] = process.argv.slice(2)
if (!before || !after || !output)
  throw Error('Expected original captures, new captures and destination .html')
const file = resolve(output)
const inline = process.argv.includes('--compact')
const poses = (dir) => JSON.parse(readFileSync(resolve(dir, 'poses.json'), 'utf8'))
assert.deepEqual(poses(before), poses(after), 'Vehicle positions or camera settings differ between runs')
mkdirSync(dirname(file), { recursive: true })
const scenes = [
  ['bridge', 'Bayshore Expressway', 'The suspension bridge, ferry and mountains at dusk.'],
  ['traffic', 'Shinsei District', 'The same traffic positions, viewed from behind the Kairi R.'],
  [
    'lineup',
    'Starting grid',
    'The Akane GT and Hayate RX alongside the Kairi R at the start of Bayshore Loop.',
  ],
  ['drift', 'Intersection drift', 'The same handbrake turn at 102 km/h.'],
  ['south', 'Minami Pier', 'The observation wheel, ferry terminal and container cranes.'],
  ['front', 'Crimson paint', 'The front of the Kairi R under the same streetlights.'],
  ['rush', 'Tower Rush', 'Nitro through the intersection at 160 km/h.'],
  ['spray', 'Tire spray', 'Running at 165 km/h just after releasing nitro.'],
  ['garage', 'Moonstone paint', 'Wheels, glass and bodywork in the garage.'],
  ['race', 'Tower Square', 'The two rival liveries at the start of Tower Rush.'],
  ['avenue', 'Neon avenue', 'The opening view of the hotel and commercial strip.'],
  ['trees', 'Under the tower', 'The steel supports, plaza trees and pavement around Tower Square.'],
  ['side', 'The ramen shop', 'Storefront depth, sidewalk figures, and reflections along the doors.'],
  ['passing', 'Passing traffic', 'The oncoming crossover and the hatchback ahead, viewed from the hood.'],
  ['hood', 'Hood camera', 'Vents, markings, headlight reach and reflections from behind the wheel.'],
  ['rolling', 'Rolling side view', 'Wheel motion and spray during a 97 km/h pass.'],
  ['gate', 'Race checkpoints', 'Following the racing line to the first gate in Tower Rush.'],
  ['harbor', 'Inland waterfront', 'The hotels and ferry buildings across from the seawall.'],
  ['map', 'City map', 'Tower Rush selected on the street network.'],
  ['phone', 'Portrait controls', 'The chase camera and touch layout at 390 × 844.'],
  ['start-phone', 'Portrait loading screen', 'The phone startup view.'],
  ['start', 'Starting the game', 'The loading screen while the bay model is downloading.'],
]
const groups = [
  ['City', 'avenue trees side harbor south bridge'],
  ['Cars', 'traffic lineup front garage passing hood'],
  ['Driving', 'drift rush spray rolling gate race'],
  ['Interface', 'map phone start-phone start'],
]
const filters = [['All', scenes.map(([key]) => key).join(' ')], ...groups]
  .map(
    ([label, keys], i) =>
      `<button type="button" data-scenes="${keys}" aria-pressed="${i === 0}">${label} <span>${keys.split(' ').length}</span></button>`,
  )
  .join('')
function imagePath(dir, scene, version) {
  const jpg = resolve(dir, scene + '.jpg')
  if (!inline) return 'data:image/jpeg;base64,' + readFileSync(jpg).toString('base64')
  const webp = resolve(dirname(file), scene + '-' + version + '.webp')
  execFileSync('cwebp', ['-quiet', '-m', '5', '-q', '88', '-resize', '880', '0', jpg, '-o', webp])
  return webp
}
const cards = (inline ? scenes.slice(0, 6) : scenes)
  .map(
    ([name, title, description]) => `
<figure class="${name}">
  <figcaption>
    <strong>${title}</strong>
    <button type="button" aria-pressed="false" aria-label="Compare ${title} with the slider">
      <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2v16M2 10h5M5 7l-3 3 3 3M18 10h-5M15 7l3 3-3 3"/></svg><span>Slider</span>
    </button>
  </figcaption>
  <div class="pair">
    <span class="version">Before</span><span class="version">After</span>
    <img class="before" src="${imagePath(before, name, 'old')}" alt="${title} before" draggable="false">
    <img class="after" src="${imagePath(after, name, 'new')}" alt="${title} after" draggable="false">
    <span class="seam" aria-hidden="true"></span>
    <input type="range" min="0" max="100" value="50" aria-label="Reveal original ${title}">
  </div>
  ${inline ? '' : '<p>' + description + '</p>'}
</figure>`,
  )
  .join('')
const standalone = `
:root{--background:#080d19;--foreground:#f0f6ff;--muted-foreground:#a3b6cb;--secondary:#192439;--border:#344259;--ring:#5cd8ef;--radius:12px;color-scheme:dark}
body{font:15px/1.55 system-ui,-apple-system,sans-serif;background:#080d19;color:var(--foreground)}
main{margin:auto;width:min(94%,2440px);padding:42px 0}
h1{font:950 italic clamp(28px,5vw,60px)/1.1 system-ui;letter-spacing:-.065em;margin:0}
h1 em{color:#ff2c68;margin-right:.15em}
header>p{max-width:72ch;line-height:1.55;margin:10px 0 32px;font-size:15px}
nav{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:25px}
nav button{font-size:14px;border-radius:20px;padding:7px 15px;min-height:36px}
nav span{font-variant-numeric:tabular-nums;color:var(--muted-foreground);margin-left:3px}
nav button[aria-pressed=true]{border-color:#7eeaff;background:#7eeaff;color:#0c1524}
nav button[aria-pressed=true] span{color:#1d475a}
@media(max-width:530px){header>p{margin-bottom:16px}main{padding-top:24px}nav{gap:5px}nav button{padding-inline:9px;font-size:13px}nav span{display:none}}
figcaption strong{font-size:clamp(18px,2.2vw,28px);letter-spacing:-.035em}
figure{margin-bottom:clamp(42px,5vw,75px)}
p{color:var(--muted-foreground);margin:10px 0 0}
.pair{width:100%}
figure.phone,figure.start-phone{max-width:1180px;margin-inline:auto}
figure.phone.open .pair,figure.start-phone.open .pair{max-width:640px;margin:auto}
figcaption button{font-size:14px;min-height:38px;padding-inline:14px}
`
const css = `
*{box-sizing:border-box}body,figure{margin:0}
main{color:var(--foreground);min-width:0}
figure+figure{margin-top:19px}
figcaption{display:flex;align-items:center;justify-content:space-between;gap:8px;line-height:1.25;margin-bottom:8px}
strong{font-weight:600;font-size:14px;letter-spacing:-.015em}
button{display:inline-flex;align-items:center;gap:6px;justify-content:center;padding:5px 9px;min-height:28px;border-radius:var(--radius,9px);border:1px solid var(--border);color:var(--foreground);background:transparent;font:inherit;font-size:12px;font-weight:500;cursor:pointer}
button:hover,button[aria-pressed=true]{background:var(--secondary)}
:focus-visible,.pair:has(input:focus-visible){outline:2px solid var(--ring);outline-offset:2px}
.pair{isolation:isolate;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));position:relative;gap:6px}
img{display:block;width:100%;height:auto;min-width:0;border-radius:var(--radius,8px)}
.version{display:flex;align-items:center;gap:7px;line-height:1.3;font-size:10px;font-weight:600;color:var(--muted-foreground);letter-spacing:.1em;text-transform:uppercase}
.version:after{content:'';height:1px;flex:1;background:var(--border)}
.version:nth-child(2){color:var(--foreground)}
.open .version{display:none}
.open .pair:before,.open .pair:after{z-index:2;position:absolute;top:33%;pointer-events:none;display:block;background:rgba(4,9,21,.82);color:#fff;border:1px solid #ffffff30;letter-spacing:.09em;font:650 10px/1.1 system-ui;text-transform:uppercase;padding:5px 7px}
.open .pair:before{content:'Before';left:0;border-radius:0 4px 4px 0;border-left:0}
.open .pair:after{content:'After';right:0;border-radius:4px 0 0 4px;border-right:0}
.seam,input{display:none}
.open .pair{grid-template-columns:1fr;--split:50%;cursor:ew-resize}
.open img{grid-area:1/1}
.open .before{z-index:1;clip-path:inset(0 calc(100% - var(--split)) 0 0)}
.open .seam{z-index:2;position:absolute;top:0;bottom:0;left:var(--split);width:2px;transform:translateX(-1px);background:white;display:block;box-shadow:0 0 4px #020916aa}
.seam:after{content:'↔';color:#121e2a;background:white;position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);border-radius:50%;width:32px;height:32px;display:grid;place-items:center;font:700 20px/1 system-ui;box-shadow:0 2px 10px #04081755}
.open input{display:block;position:absolute;z-index:3;inset:0;width:100%;height:100%;padding:0;margin:0;opacity:0;cursor:ew-resize;touch-action:pan-y}
@media(max-width:500px){.pair{gap:4px}.pair:before,.pair:after{font-size:8px;padding:4px}.pair:before,.pair:after{top:30%}.open .pair:before,.open .pair:after{top:10%}strong{font-size:13px}}
`
const controls = `
for(const choice of document.querySelectorAll('nav button')){
  choice.addEventListener('click',()=>{
    for(const other of document.querySelectorAll('nav button')) other.setAttribute('aria-pressed',String(other===choice))
    const keys=choice.dataset.scenes.split(' ')
    for(const f of document.querySelectorAll('figure')) f.hidden=!keys.some(key=>f.classList.contains(key))
  })
}
function toggle(figure,open){
  const button=figure.querySelector('button')
  button.setAttribute('aria-pressed',String(open))
  button.querySelector('span').textContent=open?'Side by side':'Slider'
  figure.classList.toggle('open',open)
}
for(const figure of document.querySelectorAll('figure')){
  const pair=figure.querySelector('.pair'), slider=figure.querySelector('input')
  slider.oninput=()=>pair.style.setProperty('--split',slider.value+'%')
  figure.querySelector('button').onclick=()=>{
    const open=!figure.classList.contains('open')
    toggle(figure,open)
    if(open){
      if(figure.closest('main').dataset.compact==='yes') {
        for (const other of document.querySelectorAll('figure.open'))if(other!==figure)toggle(other,false)
      }
      slider.focus({preventScroll:true})
    }
  }
  slider.onkeydown=e=>{
    if(e.key==='Escape'){toggle(figure,false);figure.querySelector('button').focus({preventScroll:true})}
  }
}
`
const title = inline
  ? ''
  : `<header><h1><em>///</em>NIGHTRUN</h1>
  <p>Both runs use the same locations and driving inputs. The updated game uses Ultra graphics. Select Slider to drag between versions, or use the arrow keys to adjust the split. Press Escape to return to the pair.</p></header>
  <nav aria-label="Filter screenshots">${filters}</nav>`
const gallery = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>NIGHTRUN · Before and after</title>
<style>${css}${inline ? '' : standalone}</style></head><body><main data-compact="${inline ? 'yes' : 'no'}">${title}${cards}</main><script>${controls}</script></body></html>`
writeFileSync(file, gallery)
console.log(file)
