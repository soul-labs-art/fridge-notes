import { CANVAS } from '../fridge/drawing'
import type { Point } from './draft'

const frequency = (cutoff: number, seconds: number) => {
  const weight = 2 * Math.PI * cutoff * seconds
  return weight / (1 + weight)
}

/** One Euro filter in canvas pixels. Slow movements smooth out; fast strokes follow the pointer. */
export function filterInk(start: Point, timestamp: number) {
  let time = timestamp
  let raw = start
  let filtered = start
  let speed = 0
  return (point: Point, nextTime: number): Point => {
    const seconds = Math.max(1 / 240, (nextTime - time) / 1000)
    const distance = Math.hypot((point[0] - raw[0]) * CANVAS.w, (point[1] - raw[1]) * CANVAS.h)
    speed += frequency(2, seconds) * (distance / seconds - speed)
    const blend = frequency(2 + speed * 0.045, seconds)
    filtered = [
      filtered[0] + blend * (point[0] - filtered[0]),
      filtered[1] + blend * (point[1] - filtered[1]),
    ]
    time = nextTime
    raw = point
    return filtered
  }
}

/** Ramer–Douglas–Peucker at subpixel tolerance, preserving taps, endpoints and corners. */
export function simplifyInk(points: Point[]): Point[] {
  if (points.length <= 2) return points
  const end = points.length - 1
  const keep = new Set([0, end])
  const segments = [[0, end]]
  for (const [first, last] of segments) {
    const [x, y] = points[first]
    const dx = (points[last][0] - x) * CANVAS.w
    const dy = (points[last][1] - y) * CANVAS.h
    const lengthSquared = dx * dx + dy * dy
    let farthest = first
    let maxSquared = 0.8 ** 2
    for (let index = first + 1; index < last; index++) {
      const sx = (points[index][0] - x) * CANVAS.w
      const sy = (points[index][1] - y) * CANVAS.h
      const along = lengthSquared ? Math.max(0, Math.min(1, (sx * dx + sy * dy) / lengthSquared)) : 0
      const distanceSquared = (sx - along * dx) ** 2 + (sy - along * dy) ** 2
      if (distanceSquared > maxSquared) {
        maxSquared = distanceSquared
        farthest = index
      }
    }
    if (farthest > first) {
      keep.add(farthest)
      segments.push([first, farthest], [farthest, last])
    }
  }
  return points.filter((_, index) => keep.has(index))
}
