import { nodes, roads, direction, clamp, distance, plus, type Point, type Street } from './world.ts'

interface Snap {
  road: Street
  index: number
  p: Point
  dist: number
}
function snap(p: Point) {
  let best: Snap | undefined
  for (const road of roads)
    for (let i = 1; i < road.path.length; i++) {
      const a = road.path[i - 1],
        b = road.path[i],
        u = direction(a, b)
      const q = plus(a, u, clamp((p.x - a.x) * u.x + (p.z - a.z) * u.z, 0, distance(a, b)))
      const d = distance(p, q)
      if (!best || d < best.dist) best = { road, index: i, p: q, dist: d }
    }
  return best!
}
function length(path: Point[]) {
  let d = 0
  for (let i = 1; i < path.length; i++) d += distance(path[i - 1], path[i])
  return d
}
function pieces(s: Snap) {
  const { p, road, index } = s
  return [
    [p, ...road.path.slice(0, index).reverse()],
    [p, ...road.path.slice(index)],
  ]
}
// Route from the nearest points on two edges. The first and last streets
// are split so a destination along the current block never forces a U-turn.
export function routeTo(player: Point, target: Point) {
  const a = snap(player),
    b = snap(target),
    from = pieces(a),
    to = pieces(b)
  if (a.road === b.road) {
    const middle = a.road.path.slice(Math.min(a.index, b.index), Math.max(a.index, b.index))
    return [a.p, ...(a.index < b.index ? middle : middle.reverse()), b.p]
  }
  const open = new Set(Object.keys(nodes))
  const best = new Map<string, number>(),
    paths = new Map<string, Point[]>()
  for (const [i, id] of [a.road.from, a.road.to].entries()) {
    best.set(id, length(from[i]))
    paths.set(id, from[i])
  }
  while (open.size) {
    let smallest = Infinity,
      n = ''
    for (const k of open) {
      const d = best.get(k) ?? Infinity
      if (d < smallest) {
        smallest = d
        n = k
      }
    }
    if (!n) break
    open.delete(n)
    if (!open.has(b.road.from) && !open.has(b.road.to)) break
    for (const edge of nodes[n].ways) {
      const d = smallest + length(edge.path)
      if (d >= (best.get(edge.to) ?? Infinity)) continue
      paths.set(edge.to, [...paths.get(n)!, ...edge.path.slice(1)])
      best.set(edge.to, d)
    }
  }
  const i = best.get(b.road.from)! + length(to[0]) < best.get(b.road.to)! + length(to[1]) ? 0 : 1
  return [...paths.get(i ? b.road.to : b.road.from)!, ...to[i].reverse().slice(1)]
}
