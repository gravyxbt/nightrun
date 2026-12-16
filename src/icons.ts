export const logo = `<svg class="wordmark" viewBox="0 0 293 32" fill="currentColor" aria-label="Nightrun">
  <path fill="#ff2266" d="M0 31 14 1h5L5 31zm10 0L24 1h8L18 31zm13 0L37 1h12L35 31z"/>
  <g transform="translate(51 1) skewX(-15)">
    <path d="M0 30V0h10l10 16V0h9v30H19L9 14v16zm33 0V0h10v30z"/>
    <path d="M47 5 52 0h25v7H57v16h11v-5h-7v-6h16v13l-5 5H47zm34 25V0h10v11h9V0h10v30h-10V18h-9v12zm32-30h30v8h-10v22h-10V8h-10z"/>
    <path fill-rule="evenodd" d="M146 30V0h24l5 5v11l-5 4 6 10h-11l-5-9h-4v9zm10-23v7h9V7zm23-7h10v23h9V0h10v25l-5 5h-19l-5-5zm33 30V0h10l10 16V0h9v30h-10l-10-16v16z"/>
  </g>
</svg>`
const symbols = {
  compass: '<path fill="currentColor" stroke="none" d="M12 1 21 22 12 18 3 22Z"/>',
  orbit:
    '<path d="M4 10C7 5 22 6 22 12S5 19 2 13m1-7 1 4 5-1"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
  stopwatch: '<path d="M10 2h4m-2 0v3m6 2 2-2m-8 8 3-4"/><circle cx="12" cy="13.5" r="8"/>',
  volume: '<path d="M11 4 5.7 8H2v8h3.7l5.3 4z"/><path d="M15 8q4 4 0 8m3.5-11.5q7.5 7.5 0 15"/>',
  mute: '<path d="M11 4 5.7 8H2v8h3.7l5.3 4zM16 9l6 6m0-6-6 6"/>',
  camera:
    '<path d="M3 7h4l1.7-2.7h6.6L17 7h4q1 0 1 1v10q0 1-1 1H3q-1 0-1-1V8q0-1 1-1Z"/><circle cx="12" cy="13" r="3.6"/>',
  pause: '<path fill="currentColor" stroke="none" d="M5.5 4h4.6v16H5.5zm8.4 0h4.6v16h-4.6z"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  play: '<path fill="currentColor" d="M6 4v16l13-8z"/>',
  retry: '<path d="M4 11a8 8 0 1 1 2 6M4 4v7h7"/>',
  map: '<path d="m2 6 7-3 6 3 7-3v15l-7 3-6-3-7 3zm7-3v15m6-12v15"/>',
  car: '<path d="M3 11l2.5-7h13l2.5 7m-18 0h18l1 2v6h-3v-2H5v2H2v-6zm2 3h2m10 0h2"/>',
  close: '<path d="m5 5 14 14M19 5 5 19"/>',
  check: '<path d="m4 12 5 5 11-11"/>',
  right: '<path d="m8 4 8 8-8 8"/>',
  left: '<path d="m16 4-8 8 8 8"/>',
  boost: '<path fill="currentColor" stroke="none" d="M11 1h9l-6 8h6L6 24l3-11H3z"/>',
  brake: '<path d="M6 4h12l2 16H4zm3 4-.5 8m6-8 .5 8"/>',
  bend: '<path d="M5 21v-9q0-5 5-5h10m-5-5 5 5-5 5" stroke-width="3"/>',
  gas: '<path d="m4 17 8-7 8 7M4 11l8-7 8 7"/>',
  drift: '<path d="M3 22q6-1 2-4-3-2 1-4m7 8q6-1 2-4-3-2 1-4M5 11l3-8 10 1 3 6-1 3-15-2zm2-4 12 1"/>',
  keyboard:
    '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.3m3.7 0h.3m3.7 0h.3m3.7 0h.3M6 12h.3m3.7 0h.3m3.7 0h.3m3.7 0h.3M8 15.5h8"/>',
  flag: '<path d="M4 21V3"/><path fill="currentColor" stroke="none" d="M4 3h16v12H4zm2 2v3h3V5zm6 0v3h3V5zM9 8v3h3V8zm6 0v3h3V8zm-9 3v3h3v-3zm6 0v3h3v-3z" fill-rule="evenodd"/>',
  expand: '<path d="M9 3H3v6m12-6h6v6M3 15v6h6m6 0h6v-6"/>',
}
export type IconName = keyof typeof symbols
export function icon(name: IconName, size = 22) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none" aria-hidden="true">${symbols[name]}</svg>`
}
