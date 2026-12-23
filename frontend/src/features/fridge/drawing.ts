/** Vector drawing layer of a note: strokes and predefined shapes, in the 360x368 note canvas. */
import { getStroke } from 'perfect-freehand'

export const CANVAS = { w: 360, h: 368 } as const
export const STROKE_WIDTH = 5

type Point = readonly [number, number]

const r2 = (n: number) => Math.round(n * 100) / 100
const line = (points: Point[]) => `M${points.map(([x, y]) => `${r2(x)} ${r2(y)}`).join('L')}`

const FREEHAND = { size: STROKE_WIDTH + 1, thinning: 0.5, smoothing: 0.5, streamline: 0.5, last: true }

/** Outline of a freehand stroke (perfect-freehand) through normalised points, as a closed path to fill. */
export function strokePath(points: readonly Point[], size = FREEHAND.size): string {
  const outline = getStroke(
    points.map(([x, y]) => [x * CANVAS.w, y * CANVAS.h]),
    { ...FREEHAND, size },
  )
  if (outline.length === 0) return ''
  let d = `M${r2(outline[0][0])} ${r2(outline[0][1])}`
  for (let i = 0; i < outline.length; i++) {
    const [x0, y0] = outline[i]
    const [x1, y1] = outline[(i + 1) % outline.length]
    d += `Q${r2(x0)} ${r2(y0)} ${r2((x0 + x1) / 2)} ${r2((y0 + y1) / 2)}`
  }
  return `${d}Z`
}

const TAU = Math.PI * 2
const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n: number): Point[] =>
  Array.from({ length: n + 1 }, (_, k) => {
    const a = a0 + ((a1 - a0) * k) / n
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as const
  })

/** Predefined shapes as polylines in a -1..1 box (same silhouettes as the design). */
const SHAPES: Record<string, () => Point[][]> = {
  heart: () => [
    Array.from({ length: 27 }, (_, k) => {
      const t = (k / 26) * TAU
      return [
        0.95 * Math.sin(t) ** 3,
        (-0.95 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))) / 16 + 0.08,
      ] as const
    }),
  ],
  star: () => [
    Array.from({ length: 11 }, (_, k) => {
      const radius = k % 2 ? 0.42 : 1
      const a = -Math.PI / 2 + (k * Math.PI) / 5
      return [0.95 * radius * Math.cos(a), 0.95 * radius * Math.sin(a) + 0.05] as const
    }),
  ],
  flower: () => [
    ...Array.from({ length: 5 }, (_, k) => {
      const a = -Math.PI / 2 + (k * TAU) / 5
      return arc(Math.cos(a) * 0.52, Math.sin(a) * 0.52, 0.36, 0.36, 0, TAU + 0.3, 12)
    }),
    arc(0, 0, 0.2, 0.2, 0, TAU + 0.3, 9),
  ],
  sun: () => [
    arc(0, 0, 0.45, 0.45, 0, TAU + 0.3, 14),
    ...Array.from({ length: 8 }, (_, k) => {
      const a = (k * Math.PI) / 4
      return [
        [Math.cos(a) * 0.68, Math.sin(a) * 0.68],
        [Math.cos(a) * 0.97, Math.sin(a) * 0.97],
      ] as Point[]
    }),
  ],
  cloud: () => [
    [
      [-0.75, 0.4], [-0.95, 0.15], [-0.75, -0.1], [-0.55, -0.4], [-0.2, -0.5], [0.05, -0.3],
      [0.3, -0.5], [0.65, -0.3], [0.7, 0], [0.95, 0.15], [0.8, 0.4], [-0.75, 0.4],
    ],
  ],
  arrow: () => [
    [[-0.95, 0], [0.7, 0.02]],
    [[0.3, -0.42], [0.95, 0], [0.3, 0.42]],
  ],
  circle: () => [arc(0, 0, 0.9, 0.86, -1.3, TAU - 0.9, 18)],
  smile: () => [
    arc(0, 0, 0.9, 0.9, 0, TAU + 0.3, 16),
    arc(-0.32, -0.25, 0.06, 0.06, 0, TAU, 5),
    arc(0.32, -0.25, 0.06, 0.06, 0, TAU, 5),
    arc(0, 0.05, 0.5, 0.45, 0.3, Math.PI - 0.3, 8),
  ],
}

/** Path of a predefined shape in unit coordinates, or null for a shape this client does not know. */
export function shapePath(name: string): string | null {
  const make = Object.hasOwn(SHAPES, name) ? SHAPES[name] : undefined
  return make ? make().map(line).join('') : null
}
