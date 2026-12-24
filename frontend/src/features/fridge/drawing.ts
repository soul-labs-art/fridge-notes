/** Vector drawing layer of a note: strokes and predefined shapes, in the 360x368 note canvas. */
import { getStroke } from 'perfect-freehand'

import doodlePaths from './doodlePaths.json'
import d2Paths from './d2ShapePaths.json'

export const CANVAS = { w: 360, h: 368 } as const
export const STROKE_WIDTH = 5

type Point = readonly [number, number]

const r2 = (n: number) => Math.round(n * 100) / 100

const FREEHAND = { size: STROKE_WIDTH + 1, thinning: 0, smoothing: 0.7, streamline: 0.35, simulatePressure: false, last: true }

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

export function shapeGlyph(name: string): { path: string; viewBox: number } | null {
  if (Object.hasOwn(d2Paths, name)) return { path: d2Paths[name as keyof typeof d2Paths], viewBox: 24 }
  if (Object.hasOwn(doodlePaths, name)) return { path: doodlePaths[name as keyof typeof doodlePaths], viewBox: 48 }
  return null
}

export const shapeLabelKey = (name: string) => name.startsWith('d2-') ? name.slice(3) : name
