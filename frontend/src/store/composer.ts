import { create } from 'zustand'

import type { ApiError } from '../api/client'
import type { DrawingShape, Sticker } from '../api/types'
import {
  DEFAULTS,
  type Door,
  type Draft,
  EMPTY_LAYERS,
  type Layers,
  type Limits,
  MIN_STEP,
  type Point,
  STAMP_SIZE,
  clamp,
  clampText,
  erase,
  eraserRadius,
  moveSticker,
  pixelGap,
  pointsUsed,
  round4,
  wrapDegrees,
} from '../features/composer/draft'
import { noteHalfSize } from '../features/fridge/geometry'
import { fontFor } from '../features/fridge/fonts'
import { PAPER_SHAPES } from '../features/fridge/paperShapes'
import { DOOR } from '../features/fridge/view'
import { useFridgeView } from './fridgeView'

export type Tool = 'select' | 'pen' | 'eraser' | 'text'
export const BRUSH_SIZES = [3, 6, 10] as const
type Brush = typeof BRUSH_SIZES[number]
export type Selection = { kind: 'text' } | { kind: 'sticker' | 'shape'; index: number } | null
type Phase = 'closed' | 'open' | 'placing'

const HISTORY_MAX = 100

interface ComposerState extends Draft {
  phase: Phase
  tool: Tool
  ink: string
  brush: Brush
  selection: Selection
  /** Layer snapshots before each action; the layers are immutable, so a snapshot is just references. */
  history: Layers[]
  erasing: boolean
  door: Door
  error: ApiError | null
  /** Seconds left of a rate limit; 0 when there is none. */
  retryIn: number
  submitting: boolean
  pinned: boolean
  /** The "New note" tab takes focus when the panel closes. */
  focusTab: boolean

  open: () => void
  close: () => void
  startPlacing: () => void
  cancelPlacing: () => void

  setTool: (tool: Tool) => void
  setInk: (key: string) => void
  setBrush: (brush: Brush) => void
  setPaper: (key: string) => void
  setPaperShape: (key: string) => void
  setFont: (key: string) => void
  setBody: (body: string) => void
  placeText: (p: Point, height?: number) => void
  select: (selection: Selection) => void

  startStroke: (p: Point, limits: Limits) => boolean
  extendStroke: (p: Point, limits: Limits) => void
  addShape: (shape: string, p: Point, limits: Limits) => boolean
  addSticker: (id: string, p: Point, limits: Limits) => boolean
  /** Sets a sticker's fields; `record` keeps an undo step (drags record once, through `checkpoint`). */
  patchSticker: (index: number, patch: Partial<Sticker>, record?: boolean) => void
  patchShape: (index: number, patch: Partial<DrawingShape>, record?: boolean) => void
  nudgeSelection: (dx: number, dy: number) => void
  turnSelection: (degrees: number) => void
  scaleSelection: (delta: number) => void
  removeSelection: () => void
  checkpoint: () => void
  erase: (p: Point, limits: Limits) => void
  endErase: () => void
  undo: () => void

  moveDoor: (x: number, y: number) => void
  nudgeDoor: (dx: number, dy: number) => void
  turnDoor: (degrees: number, max: number) => void

  setSubmitting: (submitting: boolean) => void
  fail: (error: ApiError) => void
  tick: () => void
  /** The server took the note: start over with an empty composer, closed. */
  done: () => void
  tabFocused: () => void
}

const fresh = (): Draft => ({
  paper: DEFAULTS.paper,
  paperShape: DEFAULTS.paperShape,
  text: { body: '', x: 0.06, y: 0.08, color: DEFAULTS.ink, font: DEFAULTS.font },
  ...EMPTY_LAYERS,
})

const layersOf = ({ strokes, shapes, stickers }: Layers): Layers => ({ strokes, shapes, stickers })
const recorded = (s: ComposerState) => ({ history: [...s.history, layersOf(s)].slice(-HISTORY_MAX) })
/** Editing the draft dismisses the last error, except a rate limit that is still counting down. */
const edited = (s: ComposerState) => (s.retryIn > 0 ? {} : { error: null })
const dab = (p: Point): [number, number] => [round4(p[0]), round4(p[1])]

/** Keeps the whole note on the door. */
function onDoor(x: number, y: number, shaped: boolean) {
  const half = noteHalfSize(shaped)
  const hx = half.w / DOOR.w
  const hy = half.h / DOOR.h
  return { x: round4(clamp(x, hx, 1 - hx)), y: round4(clamp(y, hy, 1 - hy)) }
}

/** The centre of what the visitor is looking at, in door units. */
function viewCentre(): { x: number; y: number } {
  const { viewport, zoom, tx, ty } = useFridgeView.getState()
  return { x: ((viewport.w / 2 - tx) / zoom - DOOR.x) / DOOR.w, y: ((viewport.h / 2 - ty) / zoom - DOOR.y) / DOOR.h }
}

const isShaped = (paperShape: string) => Object.hasOwn(PAPER_SHAPES, paperShape)

export const useComposer = create<ComposerState>((set, get) => ({
  ...fresh(),
  phase: 'closed',
  tool: 'select',
  ink: DEFAULTS.ink,
  brush: 6,
  selection: null,
  history: [],
  erasing: false,
  door: { x: 0.5, y: 0.5, rotation: 0 },
  error: null,
  retryIn: 0,
  submitting: false,
  pinned: false,
  focusTab: false,

  open: () => set({ phase: 'open', pinned: false }),
  close: () => set({ phase: 'closed', focusTab: true }),
  startPlacing: () => {
    const { paperShape, door } = get()
    const centre = viewCentre()
    set({ phase: 'placing', selection: null, door: { ...onDoor(centre.x, centre.y, isShaped(paperShape)), rotation: door.rotation } })
  },
  cancelPlacing: () => set({ phase: 'open' }),

  setTool: (tool) => set((s) => ({ tool, selection: tool === 'select' || tool === 'text' ? s.selection : null })),
  setInk: (key) => {
    const s = get()
    set({ ...edited(s), ink: key, text: s.selection?.kind === 'text' ? { ...s.text, color: key } : s.text })
    if (s.selection?.kind === 'shape') get().patchShape(s.selection.index, { color: key })
  },
  setBrush: (brush) => set({ brush }),
  setPaper: (paper) => set((s) => ({ ...edited(s), paper })),
  setPaperShape: (paperShape) =>
    set((s) => ({ ...edited(s), paperShape, text: { ...s.text, ...clampText(s.text, paperShape) } })),
  setFont: (font) => set((s) => ({ ...edited(s), text: { ...s.text, font, ...clampText({ ...s.text, font }, s.paperShape) } })),
  setBody: (body) => set((s) => ({ ...edited(s), text: { ...s.text, body } })),
  placeText: ([x, y], height) =>
    set((s) => ({ ...edited(s), selection: { kind: 'text' }, text: { ...s.text, ...clampText({ ...s.text, x, y }, s.paperShape, height) } })),
  select: (selection) => set({ selection }),

  startStroke: (p, limits) => {
    const s = get()
    if (s.strokes.length >= limits.strokes_max || pointsUsed(s.strokes) >= limits.points_max) return false
    const stroke = { points: [dab(p)], color: s.ink, ...(s.brush === 6 ? {} : { size: s.brush }) }
    set({ ...edited(s), ...recorded(s), selection: null, strokes: [...s.strokes, stroke] })
    return true
  },
  extendStroke: (p, limits) => {
    const { strokes } = get()
    const last = strokes.at(-1)
    if (!last || pointsUsed(strokes) >= limits.points_max) return
    if (pixelGap(last.points[last.points.length - 1], p) < MIN_STEP) return
    set({ strokes: [...strokes.slice(0, -1), { ...last, points: [...last.points, dab(p)] }] })
  },
  addShape: (shape, p, limits) => {
    const s = get()
    // Shapes share the stroke cap on the server.
    if (s.shapes.length >= limits.strokes_max) return false
    const [x, y] = dab(p)
    set({
      ...edited(s),
      ...recorded(s),
      tool: 'select',
      shapes: [...s.shapes, { shape, x, y, size: STAMP_SIZE, rotation: 0, color: s.ink }],
      selection: { kind: 'shape', index: s.shapes.length },
    })
    return true
  },
  addSticker: (id, p, limits) => {
    const s = get()
    if (s.stickers.length >= limits.stickers_max) return false
    const [x, y] = dab(p)
    set({
      ...edited(s),
      ...recorded(s),
      tool: 'select',
      stickers: [...s.stickers, { id, x, y, rotation: 0, scale: 1 }],
      selection: { kind: 'sticker', index: s.stickers.length },
    })
    return true
  },
  patchSticker: (index, patch, record = true) => {
    const s = get()
    const target = s.stickers[index]
    if (!target) return
    set({ ...(record ? recorded(s) : null), stickers: s.stickers.map((st, i) => (i === index ? moveSticker(st, patch) : st)) })
  },
  patchShape: (index, patch, record = true) => {
    const s = get()
    const target = s.shapes[index]
    if (!target) return
    const next = { ...target, ...patch }
    const shape = {
      ...next,
      x: round4(clamp(next.x, 0, 1)),
      y: round4(clamp(next.y, 0, 1)),
      size: round4(clamp(next.size, STAMP_SIZE * 0.4, STAMP_SIZE * 3.5)),
      rotation: wrapDegrees(next.rotation),
    }
    set({ ...(record ? recorded(s) : null), shapes: s.shapes.map((item, i) => i === index ? shape : item) })
  },
  nudgeSelection: (dx, dy) => {
    const { selection, stickers, shapes, text, paperShape } = get()
    if (selection?.kind === 'sticker') {
      const s = stickers[selection.index]
      if (s) get().patchSticker(selection.index, { x: s.x + dx, y: s.y + dy })
    } else if (selection?.kind === 'shape') {
      const shape = shapes[selection.index]
      if (shape) get().patchShape(selection.index, { x: shape.x + dx, y: shape.y + dy })
    } else if (selection?.kind === 'text') {
      set({ text: { ...text, ...clampText({ ...text, x: text.x + dx, y: text.y + dy }, paperShape) } })
    }
  },
  turnSelection: (degrees) => {
    const { selection, stickers, shapes } = get()
    if (selection?.kind === 'sticker' && stickers[selection.index]) {
      get().patchSticker(selection.index, { rotation: stickers[selection.index].rotation + degrees })
    } else if (selection?.kind === 'shape' && shapes[selection.index]) {
      get().patchShape(selection.index, { rotation: shapes[selection.index].rotation + degrees })
    }
  },
  scaleSelection: (delta) => {
    const { selection, stickers, shapes, text, paperShape } = get()
    if (selection?.kind === 'sticker' && stickers[selection.index]) {
      get().patchSticker(selection.index, { scale: stickers[selection.index].scale + delta })
    } else if (selection?.kind === 'shape' && shapes[selection.index]) {
      get().patchShape(selection.index, { size: shapes[selection.index].size + delta * STAMP_SIZE })
    } else if (selection?.kind === 'text') {
      const size = clamp(fontFor(text.font, text.size).fontSize + Math.sign(delta) * 2, 16, 48)
      const resized = { ...text, size }
      set({ text: { ...resized, ...clampText(resized, paperShape) } })
    }
  },
  removeSelection: () =>
    set((s) => {
      const { selection } = s
      if (selection?.kind === 'sticker') return { ...recorded(s), selection: null, stickers: s.stickers.filter((_, i) => i !== selection.index) }
      if (selection?.kind === 'shape') return { ...recorded(s), selection: null, shapes: s.shapes.filter((_, i) => i !== selection.index) }
      return {}
    }),
  checkpoint: () => set((s) => recorded(s)),
  erase: (p, limits) => {
    const s = get()
    const result = erase(s, p, limits, eraserRadius(s.brush))
    if (!result) return
    // One erase pass is one undo step: the snapshot is taken at the first change of the pass.
    set({ ...edited(s), ...(s.erasing ? null : recorded(s)), ...result, erasing: true, selection: null })
  },
  endErase: () => set({ erasing: false }),
  undo: () =>
    set((s) => {
      const previous = s.history.at(-1)
      return previous ? { ...previous, history: s.history.slice(0, -1), selection: null, erasing: false } : {}
    }),

  moveDoor: (x, y) => set((s) => ({ door: { ...s.door, ...onDoor(x, y, isShaped(s.paperShape)) } })),
  nudgeDoor: (dx, dy) => get().moveDoor(get().door.x + dx, get().door.y + dy),
  turnDoor: (degrees, max) => set((s) => ({ door: { ...s.door, rotation: clamp(s.door.rotation + degrees, -max, max) } })),

  setSubmitting: (submitting) => set({ submitting }),
  fail: (error) =>
    set({ error, retryIn: error.code === 'rate_limited' && error.retryAfter ? Math.ceil(error.retryAfter) : 0 }),
  tick: () =>
    set((s) => (s.retryIn <= 1 ? { retryIn: 0, error: null } : { retryIn: s.retryIn - 1 })),
  done: () => set({ ...fresh(), phase: 'open', history: [], selection: null, tool: 'select', error: null, retryIn: 0, pinned: true, focusTab: false }),
  tabFocused: () => set({ focusTab: false }),
}))
