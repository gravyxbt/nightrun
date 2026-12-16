import * as T from 'three'
import type { Parking } from './parking.ts'
import type { City } from './city.ts'
import { blocks, distance, HW, inset, lerp } from './world.ts'

// Bake the static fixtures from their actual placements into one world-space
// irradiance map. This keeps the cost independent of how many windows are lit.
export function streetLightField(city: City, parking: Parking) {
  const size = 2048
  const px = size / 2304
  const data = new Uint8ClampedArray(size * size * 4)
  for (let i = 3; i < data.length; i += 4) data[i] = 255

  // Compact falloff with zero first derivative at the boundary. Alpha stores
  // soft contact shadows cast by objects at sidewalk height.
  function stamp(x: number, z: number, radius: number, color: number, energy: number, occlusion = 0) {
    const u = x * px + size / 2 - 0.5
    const v = z * px + size / 2 - 0.5
    const spread = radius * px,
      invR2 = 1 / (spread * spread)
    const left = Math.max(0, Math.ceil(u - spread)),
      right = Math.min(size - 1, u + spread)
    const top = Math.max(0, Math.ceil(v - spread)),
      bottom = Math.min(size - 1, v + spread)
    const r = (color >> 16) * energy
    const g = ((color >> 8) & 255) * energy
    const b = (color & 255) * energy
    for (let j = top; j <= bottom; j++) {
      const h = 1 - (j - v) * (j - v) * invR2
      let index = (j * size + left) * 4
      for (let i = left; i <= right; i++, index += 4) {
        const a = h - (i - u) * (i - u) * invR2
        if (a <= 0) continue
        const intensity = a * a * a
        data[index] += intensity * r
        data[index + 1] += intensity * g
        data[index + 2] += intensity * b
        data[index + 3] *= 1 - intensity * occlusion
      }
    }
  }

  for (const { x, y, z, color, size, strength } of city.lights) {
    if (y > 25) continue
    if (color === 0x95ccff) {
      // Cut-off street lamps over each side of a carriageway.
      stamp(x, z, 13.6, 0x94bcff, 0.34)
      stamp(x, z, 7.9, 0xe1f3ff, 0.245)
    } else if (y < 6.5) stamp(x, z, 6.7, color, 0.17)
    else {
      const radius = Math.min(22, y * 0.47 + size * 0.5 + 5.2)
      stamp(x, z, radius, color, strength * 1.36 * Math.min(1, 11 / y))
    }
  }
  const windowTints = [
    0x58dfff, 0xff8536, 0xce54ff, 0x92cfff, 0xff5733, 0x408bff, 0x37517a, 0xffad5d, 0xff2386, 0x65e8bc,
    0x648ac6, 0xbbd7ff, 0xff9861, 0xffc372, 0x658dff, 0x37dcca,
  ]
  for (const [name, batch] of Object.entries(city.list)) {
    if (name.startsWith('Block')) {
      for (const b of batch.data) {
        const m = b.matrix.elements
        const i = b.spec[1]
        for (const offset of [-5, 0, 5]) {
          // Three pools along the glazing, with a dark wall contact line.
          const x = b.x + offset * m[0],
            z = b.z + offset * m[2]
          stamp(x + m[8] * 0.9, z + m[10] * 0.9, 8.7, windowTints[i % windowTints.length], 0.245)
          stamp(x, z, 4.8, 0, 0, 0.33)
        }
      }
    } else if (name === 'Tree') {
      for (const { x, z } of batch.data) {
        stamp(x, z, 4.4, 0, 0, 0.55)
        stamp(x, z, 1.8, 0, 0, 0.6)
      }
    } else if (
      [
        'Lamp',
        'Guard',
        'Bollard',
        'Crosslight',
        'Vending',
        'Kiosk',
        'StreetPost',
        'Menu',
        'CycleStand',
        'Cabinet',
        'Bench',
      ].includes(name)
    ) {
      for (const { x, z } of batch.data) stamp(x, z, 1.85, 0, 0, 0.54)
    }
  }
  for (const { x, z, yaw } of parking.cars) {
    for (const along of [-1.34, 0, 1.34])
      stamp(x + along * Math.sin(yaw), z - along * Math.cos(yaw), 2.32, 0, 0, 0.91)
  }
  // The shadow runs along the whole wave wall, even between lamp posts.
  const coast = inset(blocks.find((b) => b.sea)!.outline, HW + 0.37)
  coast.forEach((a, i) => {
    const b = coast[(i + 1) % coast.length]
    const steps = Math.ceil(distance(a, b) / 1.15)
    for (let j = 0; j < steps; j++) {
      const p = lerp(a, b, j / steps)
      stamp(p.x, p.z, 2.9, 0, 0, 0.29)
    }
  })
  stamp(-24.6, -132, 57, 0xff5725, 0.73)
  const field = new T.DataTexture(new Uint8Array(data.buffer), size, size, T.RGBAFormat)
  field.magFilter = T.LinearFilter
  field.minFilter = T.LinearMipmapLinearFilter
  field.generateMipmaps = true
  field.needsUpdate = true
  return field
}
