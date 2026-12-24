/** Pure rules of the note being composed: limits, eraser, clamping and the NoteIn it becomes. */
import type { Catalog, DrawingShape, NoteIn, NoteText, Sticker, Stroke } from '../../api/types'
import { CANVAS } from '../fridge/drawing'
import { fontFor } from '../fridge/fonts'
import { safeRect } from '../fridge/paperShapes'
import { simplifyInk } from './ink'

export type Limits = Catalog['limits']
export type Point = readonly [number, number]

export interface Layers {
  strokes: Stroke[]
  shapes: DrawingShape[]
  stickers: Sticker[]
}

export interface Draft extends Layers {
  paper: string
  paperShape: string
  /** The text boxes, in order. Boxes with nothing in them are not sent. */
  texts: NoteText[]
}

/** The note on the fridge door: where it hangs and how it is tilted. */
export interface Door {
  x: number
  y: number
  rotation: number
}

export const DEFAULTS = { paper: 'yellow', paperShape: 'square', ink: 'black', font: 'caveat' } as const

export const EMPTY_LAYERS: Layers = { strokes: [], shapes: [], stickers: [] }

/** A note holds at most this many text boxes (the API's limit). */
export const TEXTS_MAX = 6

/** A new, empty text box. */
export const blankText = (color: string, font: string, x = 0.06, y = 0.08): NoteText => ({ body: '', x, y, rotation: 0, color, font })

/** Nothing to read: empty, spaces, or only characters that draw nothing (zero-width, control). The API refuses these. */
export const isBlank = (body: string) => /^[\p{Z}\p{C}\s]*$/u.test(body)

/** Characters used by all the boxes together: they share the note's text_max. */
export const totalChars = (texts: readonly NoteText[]) => texts.reduce((n, t) => n + t.body.length, 0)

/** What box `index` may still hold given the other boxes. */
export const roomFor = (texts: readonly NoteText[], index: number, limits: Pick<Limits, 'text_max'>) =>
  Math.max(0, limits.text_max - (totalChars(texts) - (texts[index]?.body.length ?? 0)))

export const eraserRadius = (brush: number) => brush * 2 + 2
/** Canvas px between two sampled points of a stroke: keeps the point budget for long lines. */
export const MIN_STEP = 3
export const STAMP_SIZE = 0.22
export const STICKER_SCALE = { min: 0.4, max: 3.5 } as const
/** Selected sticker steps, normalised to the note. */
export const NUDGE = { small: 0.02, large: 0.08 } as const
export const TURN = 10
export const SCALE_STEP = 0.1
/** Door steps, normalised to the door. */
export const DOOR_NUDGE = { small: 0.01, large: 0.05 } as const
export const DOOR_TURN = 3

const LINE_HEIGHT = 1.18
export const MIN_TEXT_WIDTH = 0.2

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
export const round4 = (v: number) => Math.round(v * 10000) / 10000
const round2 = (v: number) => Math.round(v * 100) / 100

/** Rotation kept within a half turn either way (the API accepts ±360). */
export const wrapDegrees = (deg: number) => round2(((((deg + 180) % 360) + 360) % 360) - 180)

export function pointsUsed(strokes: readonly Stroke[]): number {
  return strokes.reduce((n, s) => n + s.points.length, 0)
}

export function hasContent(draft: Draft): boolean {
  return draft.texts.some((t) => !isBlank(t.body)) || draft.strokes.length + draft.shapes.length + draft.stickers.length > 0
}

/** Text keeps inside the silhouette's safe box, with room for at least a line and a few letters. */
export function clampText(text: Pick<NoteText, 'x' | 'y' | 'font' | 'size'>, paperShape: string, measuredHeight = 0): { x: number; y: number } {
  const [x0, y0, x1, y1] = safeRect(paperShape)
  const line = Math.max(fontFor(text.font, text.size).fontSize * LINE_HEIGHT, measuredHeight) / CANVAS.h
  return {
    x: round4(clamp(text.x, x0, Math.max(x0, x1 - MIN_TEXT_WIDTH))),
    y: round4(clamp(text.y, y0, Math.max(y0, y1 - line))),
  }
}

export function moveSticker(s: Sticker, patch: Partial<Sticker>): Sticker {
  const next = { ...s, ...patch }
  return {
    ...next,
    x: round4(clamp(next.x, 0, 1)),
    y: round4(clamp(next.y, 0, 1)),
    rotation: wrapDegrees(next.rotation),
    scale: round2(clamp(next.scale, STICKER_SCALE.min, STICKER_SCALE.max)),
  }
}

const px = ([x, y]: Point): Point => [x * CANVAS.w, y * CANVAS.h]
const gap = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Distance in canvas px between two normalised points. */
export const pixelGap = (a: Point, b: Point) => gap(px(a), px(b))

function gapToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = dx * dx + dy * dy
  const t = len === 0 ? 0 : clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len, 0, 1)
  return gap(p, [a[0] + t * dx, a[1] + t * dy])
}

/**
 * Pieces of a stroke left after the eraser (centre `c`, radius `r`, canvas px) passes, or null when it misses.
 * Points under the eraser go and a segment it crosses is cut, so a stroke splits in two and never gains points.
 */
function eraseStroke(stroke: Stroke, c: Point, r: number): Stroke[] | null {
  const pts = stroke.points.map(px)
  const hit = pts.map((p) => gap(p, c) <= r)
  const cut = (i: number) => hit[i] || hit[i + 1] || gapToSegment(c, pts[i], pts[i + 1]) <= r
  const touched = hit.some(Boolean) || pts.slice(1).some((_, i) => cut(i))
  if (!touched) return null

  const pieces: Stroke['points'][] = []
  let run: Stroke['points'] = []
  const close = () => {
    if (run.length >= 2) pieces.push(run)
    run = []
  }
  stroke.points.forEach((point, i) => {
    if (hit[i]) return close()
    run.push(point)
    if (i + 1 < pts.length && cut(i)) close()
  })
  close()
  return pieces.map((points) => ({ ...stroke, points }))
}

/** A shape is touched when the eraser reaches the circle that holds it. */
function shapeTouched(shape: DrawingShape, c: Point, r: number): boolean {
  const reach = r + ((shape.size * CANVAS.w) / 2) * 0.85
  return gap(px([shape.x, shape.y]), c) <= reach
}

/**
 * One eraser dab at `c` (normalised): splits touched strokes, removes touched shapes.
 * Returns null when nothing was touched. Splitting can add strokes: past the cap the shortest fragments go.
 */
export function erase(layers: Layers, c: Point, limits: Limits, radius: number): Pick<Layers, 'strokes' | 'shapes'> | null {
  const centre = px(c)
  const fragments = new Set<Stroke>()
  let changed = false
  let strokes = layers.strokes.flatMap((stroke) => {
    const pieces = eraseStroke(stroke, centre, radius)
    if (!pieces) return [stroke]
    changed = true
    pieces.forEach((p) => fragments.add(p))
    return pieces
  })
  while (strokes.length > limits.strokes_max) {
    let shortest = -1
    strokes.forEach((s, i) => {
      if (fragments.has(s) && (shortest < 0 || s.points.length < strokes[shortest].points.length)) shortest = i
    })
    if (shortest < 0) break
    strokes = strokes.filter((_, i) => i !== shortest)
  }
  const shapes = layers.shapes.filter((s) => !shapeTouched(s, centre, radius))
  if (shapes.length !== layers.shapes.length) changed = true
  return changed ? { strokes, shapes } : null
}

const round = (points: Point[]) => points.map(([x, y]) => [round4(x), round4(y)] as [number, number])

/** The exact body the API accepts: catalog keys, normalised numbers, no extra keys. */
export function buildNoteIn(draft: Draft, door: Door): NoteIn {
  // The API refuses U+0000 in a body; a textarea can be made to hold one.
  const texts = draft.texts
    .map((text) => ({ ...text, body: text.body.replaceAll('\u0000', '').trim() }))
    .filter((text) => !isBlank(text.body))
    .slice(0, TEXTS_MAX)
    .map((text) => ({ ...text, x: round4(text.x), y: round4(text.y), rotation: wrapDegrees(text.rotation) }))
  return {
    paper: draft.paper,
    paper_shape: draft.paperShape,
    x: round4(door.x),
    y: round4(door.y),
    rotation: round2(door.rotation),
    texts,
    drawing: {
      strokes: draft.strokes.map((s) => ({ ...s, points: round(simplifyInk(s.points)) })),
      shapes: draft.shapes.map((s) => ({
        shape: s.shape,
        x: round4(s.x),
        y: round4(s.y),
        size: round4(s.size),
        rotation: round2(s.rotation),
        color: s.color,
      })),
    },
    stickers: draft.stickers.map((s) => ({ id: s.id, x: round4(s.x), y: round4(s.y), rotation: round2(s.rotation), scale: round2(s.scale) })),
  }
}
