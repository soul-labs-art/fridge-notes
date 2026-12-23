import { type CSSProperties, type KeyboardEvent, type PointerEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Move } from 'pixelarticons/react/Move.js'
import { Reload } from 'pixelarticons/react/Reload.js'

import type { Catalog, DrawingShape, Sticker } from '../../api/types'
import { useComposer } from '../../store/composer'
import { DrawingLayer } from '../fridge/DrawingLayer'
import { CANVAS } from '../fridge/drawing'
import { fitCanvasText, fontFor } from '../fridge/fonts'
import { buildPalette, inkHex, paperHex } from '../fridge/palette'
import { PAPER_SHAPES, safeRect } from '../fridge/paperShapes'
import { StickerImage } from '../fridge/Sticker'
import { CANVAS_ID, capture, onCanvas } from './canvas'
import { eraserRadius, NUDGE, type Point, SCALE_STEP, STAMP_SIZE, TURN, clamp, pixelGap, roomFor } from './draft'
import { filterInk } from './ink'

type Vars = CSSProperties & Record<`--${string}`, string | number>

const pct = (v: number) => `${Math.round(v * 10000) / 100}%`
const inside = (p: Point | null): Point | null => p && [clamp(p[0], 0, 1), clamp(p[1], 0, 1)]
/** Sticker artwork is 48 canvas px wide at scale 1. */
const STICKER_PX = 48

/** The note being written: one layered surface where drawing, text and stickers share the paper's silhouette (L19, L26). */
export function CanvasEditor({ catalog }: { catalog: Catalog }) {
  const { t } = useTranslation()
  const { limits } = catalog
  const palette = useMemo(() => buildPalette(catalog), [catalog])
  const tool = useComposer((s) => s.tool)
  const radius = useComposer((s) => eraserRadius(s.brush))
  const paper = useComposer((s) => s.paper)
  const paperShape = useComposer((s) => s.paperShape)
  const strokes = useComposer((s) => s.strokes)
  const shapes = useComposer((s) => s.shapes)
  const stickers = useComposer((s) => s.stickers)
  const selection = useComposer((s) => s.selection)
  const gesture = useRef<'pen' | 'eraser' | 'text' | null>(null)
  const pointer = useRef<number | null>(null)
  const ink = useRef<ReturnType<typeof filterInk> | null>(null)
  /** The text box the text tool is placing. */
  const writing = useRef(0)
  const lastErase = useRef<Point>([0, 0])
  const [ring, setRing] = useState<Point | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const shape = Object.hasOwn(PAPER_SHAPES, paperShape) ? PAPER_SHAPES[paperShape] : undefined
  const selectedShape = selection?.kind === 'shape' ? shapes[selection.index] : undefined
  const selectedSticker = selection?.kind === 'sticker' ? stickers[selection.index] : undefined
  const selectedObject = selectedShape ?? selectedSticker

  const eraseTo = (to: Point) => {
    const from = lastErase.current
    const steps = Math.max(1, Math.ceil(pixelGap(from, to) / (radius / 2)))
    for (let i = 1; i <= steps; i++) {
      const p: Point = [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]
      useComposer.getState().erase(p, limits)
    }
    lastErase.current = to
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    // Stickers stop their own presses, and text is edited in place: the tools never act on them.
    if (event.button > 0 || pointer.current !== null || (event.target as Element).closest('textarea')) return
    const p = inside(onCanvas(event.clientX, event.clientY))
    if (!p) return
    const state = useComposer.getState()
    capture(event.currentTarget, event.pointerId)
    switch (state.tool) {
      case 'pen':
        event.preventDefault()
        gesture.current = state.startStroke(p, limits) ? 'pen' : null
        ink.current = gesture.current ? filterInk(p, event.timeStamp) : null
        break
      case 'eraser':
        event.preventDefault()
        gesture.current = 'eraser'
        lastErase.current = p
        state.erase(p, limits)
        break
      case 'text': {
        event.preventDefault()
        const index = state.writeAt(p)
        gesture.current = index === null ? null : 'text'
        writing.current = index ?? 0
        break
      }
      default:
        state.select(null)
    }
    if (gesture.current) pointer.current = event.pointerId
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const p = inside(onCanvas(event.clientX, event.clientY))
    if (!p) return
    if (tool === 'eraser') setRing(p)
    if (pointer.current !== event.pointerId) return
    if (gesture.current === 'pen' && ink.current) useComposer.getState().extendStroke(ink.current(p, event.timeStamp), limits)
    else if (gesture.current === 'eraser') eraseTo(p)
    else if (gesture.current === 'text') useComposer.getState().placeText(writing.current, p)
  }

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (pointer.current !== event.pointerId) return
    if (gesture.current === 'pen' && event.type === 'pointerup') {
      const end = inside(onCanvas(event.clientX, event.clientY))
      if (end) useComposer.getState().extendStroke(end, limits)
    }
    if (gesture.current === 'eraser') useComposer.getState().endErase()
    if (gesture.current === 'text') root.current?.querySelectorAll('textarea')[writing.current]?.focus()
    gesture.current = null
    pointer.current = null
    ink.current = null
  }

  const style: Vars = { '--paper': paperHex(palette, paper) }

  return (
    <div
      id={CANVAS_ID}
      ref={root}
      role="group"
      aria-label={t('composer.canvas')}
      tabIndex={0}
      className={`cv cv--${tool}`}
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onPointerLeave={() => setRing(null)}
    >
      <div className={shape ? 'cv__shadow cv__shadow--shaped' : 'cv__shadow'}>
        <div
          className="cv__paper"
          data-paper-shape={shape ? paperShape : undefined}
          style={shape ? { clipPath: shape.clip } : undefined}
        >
          <DrawingLayer className="cv__draw" strokes={strokes} shapes={shapes} palette={palette} />
          <TextBlocks catalog={catalog} palette={palette} />
          {shapes.map((item, index) => (
            <CanvasObject key={index} index={index} item={item} selected={selection?.kind === 'shape' && index === selection.index} />
          ))}
          {stickers.map((sticker, index) => (
            <CanvasObject key={index} index={index} item={sticker} selected={selection?.kind === 'sticker' && index === selection.index} />
          ))}
        </div>
      </div>
      {selectedObject && selection && selection.kind !== 'text' && <ScaleHandle index={selection.index} item={selectedObject} />}
      {ring && tool === 'eraser' && (
        <i
          className="cv__ring"
          aria-hidden="true"
          style={{ left: pct(ring[0]), top: pct(ring[1]), width: radius * 2, height: radius * 2 }}
        />
      )}
    </div>
  )
}

function TextBlocks({ catalog, palette }: { catalog: Catalog; palette: ReturnType<typeof buildPalette> }) {
  const count = useComposer((s) => s.texts.length)
  return Array.from({ length: count }, (_, index) => (
    <TextBlock key={index} index={index} count={count} catalog={catalog} palette={palette} />
  ))
}

/** Canvas px an arrow moves a box from its handle (Shift: more). The textarea keeps every key for typing. */
const TEXT_STEP = { small: 4, large: 16 }
/** Degrees a press of an arrow turns the box from its rotate handle. */
const HANDLE_TURN = 5

function TextBlock({ index, count, catalog, palette }: { index: number; count: number; catalog: Catalog; palette: ReturnType<typeof buildPalette> }) {
  const { t } = useTranslation()
  const text = useComposer((s) => s.texts[index])
  const room = useComposer((s) => roomFor(s.texts, index, catalog.limits))
  const paperShape = useComposer((s) => s.paperShape)
  const canMove = useComposer((s) => s.tool === 'select' || s.tool === 'text')
  const isSelected = useComposer((s) => s.selection?.kind === 'text' && s.selection.index === index)
  const ref = useRef<HTMLTextAreaElement>(null)
  const drag = useRef<{ pointer: number; point: Point; x: number; y: number } | null>(null)
  const turn = useRef<{ pointer: number; from: number; rotation: number } | null>(null)
  const [, top, right, bottom] = safeRect(paperShape)
  const size = text ? fontFor(text.font, text.size).fontSize : 0
  const font = text?.font
  const { x, y, body } = text ?? { x: 0, y: 0, body: '' }

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const height = fitCanvasText(el, size, (bottom - top) * CANVAS.h, paperShape === 'square' ? size : 9)
    const highestBottom = Math.max(top, bottom - height / CANVAS.h)
    if (y > highestBottom + 0.0001) useComposer.getState().moveText(index, [x, highestBottom], height)
  }, [index, body, x, y, font, size, top, bottom, paperShape])

  if (!text) return null

  const style: Vars = {
    left: pct(text.x),
    top: pct(text.y),
    right: pct(1 - right),
    transform: `rotate(${text.rotation}deg)`,
    transformOrigin: '0 0',
    '--ink': inkHex(palette, text.color),
    ...fontFor(text.font, text.size),
  }
  const select = () => useComposer.getState().select({ kind: 'text', index })
  /** The angle of the pointer about the box's corner, in degrees (canvas px, so the page's scale does not matter). */
  const angleOf = (point: Point) => (Math.atan2((point[1] - text.y) * CANVAS.h, (point[0] - text.x) * CANVAS.w) * 180) / Math.PI

  return (
    <div className={`cv__text${isSelected ? ' cv__text--selected' : ''}`} style={style}>
      {canMove && (
        <button
          type="button"
          className="cv__text-handle"
          aria-label={t('composer.moveText')}
          data-tip={t('composer.moveTextTip')}
          onFocus={select}
          onPointerDown={(event) => {
            if (event.button > 0) return
            const point = onCanvas(event.clientX, event.clientY)
            if (!point) return
            event.stopPropagation()
            event.currentTarget.focus()
            capture(event.currentTarget, event.pointerId)
            drag.current = { pointer: event.pointerId, point, x: text.x, y: text.y }
          }}
          onPointerMove={(event) => {
            const start = drag.current
            if (!start || start.pointer !== event.pointerId) return
            const point = onCanvas(event.clientX, event.clientY)
            if (point) useComposer.getState().placeText(index, [
              start.x + point[0] - start.point[0], start.y + point[1] - start.point[1],
            ], ref.current?.scrollHeight)
          }}
          onLostPointerCapture={() => { drag.current = null }}
          onPointerUp={() => { drag.current = null }}
          onPointerCancel={() => { drag.current = null }}
          onKeyDown={(event) => {
            if (event.ctrlKey || event.metaKey || event.altKey) return
            const state = useComposer.getState()
            const offsets: Record<string, Point> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
            if (Object.hasOwn(offsets, event.key)) {
              const [dx, dy] = offsets[event.key]
              const step = event.shiftKey ? TEXT_STEP.large : TEXT_STEP.small
              state.moveText(index, [text.x + dx * step / CANVAS.w, text.y + dy * step / CANVAS.h])
            } else if (event.key === '[') state.rotateText(index, text.rotation - TURN)
            else if (event.key === ']') state.rotateText(index, text.rotation + TURN)
            else if (event.key === 'Delete' || event.key === 'Backspace') {
              state.removeText(index)
              document.getElementById(CANVAS_ID)?.focus()
            } else return
            event.preventDefault()
          }}
        >
          <Move width={14} height={14} aria-hidden="true" focusable={false} />
        </button>
      )}
      {canMove && isSelected && (
        <button
          type="button"
          className="cv__text-rotate"
          aria-label={t('composer.rotateText')}
          data-tip={t('composer.rotateText')}
          onPointerDown={(event) => {
            if (event.button > 0) return
            const point = onCanvas(event.clientX, event.clientY)
            if (!point) return
            event.stopPropagation()
            event.currentTarget.focus()
            capture(event.currentTarget, event.pointerId)
            turn.current = { pointer: event.pointerId, from: angleOf(point), rotation: text.rotation }
          }}
          onPointerMove={(event) => {
            const start = turn.current
            if (!start || start.pointer !== event.pointerId) return
            const point = onCanvas(event.clientX, event.clientY)
            if (point) useComposer.getState().rotateText(index, start.rotation + angleOf(point) - start.from)
          }}
          onLostPointerCapture={() => { turn.current = null }}
          onPointerUp={() => { turn.current = null }}
          onPointerCancel={() => { turn.current = null }}
          onKeyDown={(event) => {
            const by = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -HANDLE_TURN : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? HANDLE_TURN : 0
            if (!by) return
            event.preventDefault()
            useComposer.getState().rotateText(index, text.rotation + by)
          }}
        >
          <Reload width={14} height={14} aria-hidden="true" focusable={false} />
        </button>
      )}
      <textarea
        ref={ref}
        rows={1}
        aria-label={count === 1 ? t('composer.text') : t('composer.textOf', { n: index + 1, count })}
        placeholder={t('composer.placeholder')}
        maxLength={room}
        value={text.body}
        onChange={(event) => useComposer.getState().setBody(index, event.target.value, catalog.limits)}
        onFocus={select}
      />
    </div>
  )
}

type NoteObject = Sticker | DrawingShape

function CanvasObject({ index, item, selected }: { index: number; item: NoteObject; selected: boolean }) {
  const { t } = useTranslation()
  const imgId = useId()
  const drag = useRef<{ from: Point; start: Point; moved: boolean } | null>(null)
  const isSticker = 'id' in item
  const selection = { kind: isSticker ? 'sticker' : 'shape', index } as const

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button > 0) return
    event.stopPropagation()
    const from = onCanvas(event.clientX, event.clientY)
    useComposer.getState().select(selection)
    event.currentTarget.focus()
    capture(event.currentTarget, event.pointerId)
    drag.current = from && { from, start: [item.x, item.y], moved: false }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    const p = onCanvas(event.clientX, event.clientY)
    if (!d || !p) return
    const state = useComposer.getState()
    if (!d.moved) {
      d.moved = true
      state.checkpoint()
    }
    const patch = { x: d.start[0] + p[0] - d.from[0], y: d.start[1] + p[1] - d.from[1] }
    if (isSticker) state.patchSticker(index, patch, false)
    else state.patchShape(index, patch, false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return
    const state = useComposer.getState()
    const step = event.shiftKey ? NUDGE.large : NUDGE.small
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    state.select(selection)
    if (Object.hasOwn(moves, event.key)) state.nudgeSelection(...moves[event.key])
    else if (event.key === '[') state.turnSelection(-TURN)
    else if (event.key === ']') state.turnSelection(TURN)
    else if (event.key === '+' || event.key === '=') state.scaleSelection(SCALE_STEP)
    else if (event.key === '-' || event.key === '_') state.scaleSelection(-SCALE_STEP)
    else if (event.key === 'Delete' || event.key === 'Backspace') {
      state.removeSelection()
      document.getElementById(CANVAS_ID)?.focus()
    } else return
    event.preventDefault()
  }

  const style: Vars = {
    left: pct(item.x),
    top: pct(item.y),
    width: isSticker ? STICKER_PX : item.size * CANVAS.w,
    height: isSticker ? STICKER_PX : item.size * CANVAS.w,
    transform: `translate(-50%, -50%) rotate(${item.rotation}deg) scale(${isSticker ? item.scale : 1})`,
  }

  return (
    <div
      className={selected ? 'obj obj--selected' : 'obj'}
      role="group"
      aria-labelledby={isSticker ? imgId : undefined}
      aria-label={isSticker ? undefined : t(`shapes.${item.shape}`, { defaultValue: item.shape })}
      tabIndex={0}
      data-sticker={isSticker ? item.id : undefined}
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={onKeyDown}
      onFocus={() => useComposer.getState().select(selection)}
    >
      {isSticker && <StickerImage id={item.id} imgId={imgId} />}
    </div>
  )
}

/** Drag the corner of the selected object to turn and resize it around its centre. */
function ScaleHandle({ index, item }: { index: number; item: NoteObject }) {
  const drag = useRef<{ centre: Point; d0: number; a0: number; scale: number; rotation: number; moved: boolean } | null>(null)
  const isSticker = 'id' in item
  const scale = isSticker ? item.scale : item.size / STAMP_SIZE
  const angle = ((item.rotation + 45) * Math.PI) / 180
  const size = isSticker ? STICKER_PX : STAMP_SIZE * CANVAS.w
  const reach = size / 2 * scale * Math.SQRT2
  const left = clamp(item.x * CANVAS.w + Math.cos(angle) * reach, 12, CANVAS.w - 12)
  const top = clamp(item.y * CANVAS.h + Math.sin(angle) * reach, 12, CANVAS.h - 12)

  const toPx = (event: PointerEvent): Point | null => {
    const p = onCanvas(event.clientX, event.clientY)
    return p && [p[0] * CANVAS.w, p[1] * CANVAS.h]
  }
  const polar = (p: Point, c: Point) => ({ d: Math.hypot(p[0] - c[0], p[1] - c[1]), a: (Math.atan2(p[1] - c[1], p[0] - c[0]) * 180) / Math.PI })

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button > 0) return
    event.stopPropagation()
    event.preventDefault()
    const p = toPx(event)
    if (!p) return
    const centre: Point = [item.x * CANVAS.w, item.y * CANVAS.h]
    const { d, a } = polar(p, centre)
    capture(event.currentTarget, event.pointerId)
    drag.current = { centre, d0: Math.max(d, 8), a0: a, scale, rotation: item.rotation, moved: false }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const g = drag.current
    const p = toPx(event)
    if (!g || !p) return
    const state = useComposer.getState()
    if (!g.moved) {
      g.moved = true
      state.checkpoint()
    }
    const { d, a } = polar(p, g.centre)
    const scaled = (g.scale * d) / g.d0
    const rotation = g.rotation + a - g.a0
    if (isSticker) state.patchSticker(index, { scale: scaled, rotation }, false)
    else state.patchShape(index, { size: scaled * STAMP_SIZE, rotation }, false)
  }

  return (
    <div
      className="cv__handle"
      aria-hidden="true"
      style={{ left, top }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
    />
  )
}
