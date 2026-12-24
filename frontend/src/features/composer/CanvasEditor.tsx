import { type CSSProperties, type KeyboardEvent, type PointerEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Move } from 'pixelarticons/react/Move.js'
import { Reload } from 'pixelarticons/react/Reload.js'
import { Trash } from 'pixelarticons/react/Trash.js'

import type { Catalog, DrawingShape, NoteText, Sticker } from '../../api/types'
import { useComposer } from '../../store/composer'
import { DrawingLayer } from '../fridge/DrawingLayer'
import { CANVAS, shapeLabelKey } from '../fridge/drawing'
import { fitCanvasText, fontFor, textBoxWidth } from '../fridge/fonts'
import { buildPalette, inkHex, paperHex } from '../fridge/palette'
import { PAPER_SHAPES, safeRect } from '../fridge/paperShapes'
import { StickerImage } from '../fridge/Sticker'
import { CANVAS_ID, capture, onCanvas } from './canvas'
import { eraserRadius, MIN_TEXT_WIDTH, NUDGE, type Point, SCALE_STEP, STAMP_SIZE, TURN, clamp, pixelGap, roomFor } from './draft'
import { FontPicker, Swatches } from './FormatControls'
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
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null)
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
          style={shape ? { clipPath: `url(#paper-${paperShape})` } : undefined}
        >
          <DrawingLayer className="cv__draw" strokes={strokes} shapes={shapes} palette={palette} />
          <TextBlocks catalog={catalog} palette={palette} overlay={overlay} />
          {shapes.map((item, index) => (
            <CanvasObject key={index} index={index} item={item} selected={selection?.kind === 'shape' && index === selection.index} />
          ))}
          {stickers.map((sticker, index) => (
            <CanvasObject key={index} index={index} item={sticker} selected={selection?.kind === 'sticker' && index === selection.index} />
          ))}
        </div>
      </div>
      <div ref={setOverlay} className="cv__overlays" />
      {selectedObject && selection && selection.kind !== 'text' && (
        <ObjectHandles key={`${selection.kind}-${selection.index}`} index={selection.index} item={selectedObject} />
      )}
      {selectedObject && <RemoveSelection className="cv__remove--object" />}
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

function TextBlocks({ catalog, palette, overlay }: { catalog: Catalog; palette: ReturnType<typeof buildPalette>; overlay: HTMLDivElement | null }) {
  const count = useComposer((s) => s.texts.length)
  return Array.from({ length: count }, (_, index) => (
    <TextBlock key={index} index={index} count={count} catalog={catalog} palette={palette} overlay={overlay} />
  ))
}

/** Canvas px an arrow moves a box from its handle (Shift: more). The textarea keeps every key for typing. */
const TEXT_STEP = { small: 4, large: 16 }
/** Degrees a press of an arrow turns the box from its rotate handle. */
const HANDLE_TURN = 5

function TextBlock({ index, count, catalog, palette, overlay }: { index: number; count: number; catalog: Catalog; palette: ReturnType<typeof buildPalette>; overlay: HTMLDivElement | null }) {
  const { t } = useTranslation()
  const text = useComposer((s) => s.texts[index])
  const room = useComposer((s) => roomFor(s.texts, index, catalog.limits))
  const paperShape = useComposer((s) => s.paperShape)
  const selecting = useComposer((s) => s.tool === 'select')
  const canMove = useComposer((s) => s.tool === 'select' || s.tool === 'text')
  const isSelected = useComposer((s) => s.selection?.kind === 'text' && s.selection.index === index)
  const [editing, setEditing] = useState(false)
  const [height, setHeight] = useState(24)
  const ref = useRef<HTMLTextAreaElement>(null)
  const drag = useRef<{ pointer: number; point: Point; x: number; y: number } | null>(null)
  const faceDrag = useRef<{ pointer: number; point: Point; x: number; y: number; moved: boolean } | null>(null)
  const lastTap = useRef<{ point: Point; time: number } | null>(null)
  const turn = useRef<{ pointer: number; from: number; rotation: number } | null>(null)
  const [left, top, right, bottom] = safeRect(paperShape)
  const size = text ? fontFor(text.font, text.size).fontSize : 0
  const font = text?.font
  const { x, y, body } = text ?? { x: 0, y: 0, body: '' }
  const width = text ? textBoxWidth(text, right) : 0

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const height = fitCanvasText(el, size, (bottom - top) * CANVAS.h, paperShape === 'square' ? size : 9)
    setHeight(height)
    const highestBottom = Math.max(top, bottom - height / CANVAS.h)
    if (y > highestBottom + 0.0001) useComposer.getState().moveText(index, [x, highestBottom], height)
  }, [index, body, x, y, width, font, size, top, bottom, paperShape])

  if (!text) return null

  const style: Vars = {
    left: pct(text.x),
    top: pct(text.y),
    width: pct(width),
    transform: `rotate(${text.rotation}deg)`,
    transformOrigin: '0 0',
    '--ink': inkHex(palette, text.color),
    ...fontFor(text.font, text.size),
  }
  const select = () => useComposer.getState().select({ kind: 'text', index })
  const movable = selecting && !!body.trim() && !editing
  const editText = () => {
    select()
    if (document.activeElement === ref.current) ref.current?.blur()
    flushSync(() => setEditing(true))
    ref.current?.focus({ preventScroll: true })
  }
  const nudgeOrTurn = (event: KeyboardEvent) => {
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
  }
  /** The angle of the pointer about the box's corner, in degrees (canvas px, so the page's scale does not matter). */
  const angleOf = (point: Point) => (Math.atan2((point[1] - text.y) * CANVAS.h, (point[0] - text.x) * CANVAS.w) * 180) / Math.PI

  return (
    <div className={`cv__text${isSelected ? ' cv__text--selected' : ''}${movable ? ' cv__text--movable' : ''}`} style={style}>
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
          onKeyDown={nudgeOrTurn}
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
      {canMove && isSelected && (
        <>
          <TransformHandle className="cv__text-size" label={t('composer.resizeText')} kind="resize"
            anchor={[text.x * CANVAS.w, text.y * CANVAS.h]} value={size} step={2}
            onChange={(next) => useComposer.getState().resizeText(index, next)} />
          {([-1, 1] as const).map((side) => <TextWidthHandle key={side} index={index} side={side} width={width}
            box={text} left={left} right={right} />)}
          {overlay && createPortal(<TextFormat catalog={catalog} index={index} text={text} size={size} width={width} height={height} />, overlay)}
        </>
      )}
      <textarea
        ref={ref}
        rows={1}
        aria-label={count === 1 ? t('composer.text') : t('composer.textOf', { n: index + 1, count })}
        placeholder={t('composer.placeholder')}
        maxLength={room}
        readOnly={!canMove || movable}
        value={text.body}
        onChange={(event) => useComposer.getState().setBody(index, event.target.value, catalog.limits)}
        onFocus={() => {
          select()
          if (!body.trim() || !selecting) setEditing(true)
        }}
        onBlur={() => setEditing(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && editing) {
            event.stopPropagation()
            setEditing(false)
            return
          }
          if (!movable || event.ctrlKey || event.metaKey || event.altKey) return
          if (event.key === 'Enter' || (event.key.length === 1 && event.key !== '[' && event.key !== ']')) {
            event.preventDefault()
            if (event.key !== 'Enter') useComposer.getState().setBody(index, event.key, catalog.limits)
            editText()
          } else nudgeOrTurn(event)
        }}
        onPointerDown={(event) => {
          if (!movable || event.button !== 0 || faceDrag.current) return
          const point = onCanvas(event.clientX, event.clientY)
          if (!point) return
          event.preventDefault()
          event.stopPropagation()
          select()
          capture(event.currentTarget, event.pointerId)
          faceDrag.current = { pointer: event.pointerId, point, x: text.x, y: text.y, moved: false }
        }}
        onPointerMove={(event) => {
          const start = faceDrag.current
          if (!start || start.pointer !== event.pointerId) return
          const point = onCanvas(event.clientX, event.clientY)
          if (!point || (!start.moved && pixelGap(point, start.point) < 8)) return
          start.moved = true
          lastTap.current = null
          useComposer.getState().placeText(index, [
            start.x + point[0] - start.point[0], start.y + point[1] - start.point[1],
          ], ref.current?.scrollHeight)
        }}
        onPointerUp={(event) => {
          const start = faceDrag.current
          if (!start || start.pointer !== event.pointerId) return
          faceDrag.current = null
          if (start.moved) return
          const previous = lastTap.current
          if (previous && event.timeStamp - previous.time < 350 && pixelGap(start.point, previous.point) < 24) {
            lastTap.current = null
            editText()
          } else {
            lastTap.current = { point: start.point, time: event.timeStamp }
            event.currentTarget.focus({ preventScroll: true })
          }
        }}
        onPointerCancel={() => { faceDrag.current = null; lastTap.current = null }}
        onLostPointerCapture={() => { faceDrag.current = null }}
      />
    </div>
  )
}

function RemoveSelection({ className = '' }: { className?: string }) {
  const { t } = useTranslation()
  const label = t('composer.deleteSelection')
  return (
    <button type="button" className={`cv__remove ${className}`} aria-label={label} data-tip={label}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => {
        useComposer.getState().removeSelection()
        document.getElementById(CANVAS_ID)?.focus({ preventScroll: true })
      }}>
      <Trash width={16} height={16} aria-hidden="true" focusable={false} />
    </button>
  )
}

const FORMAT_WIDTH = 244
// 32px controls, two rows of 26px swatches, gaps and the paper border.
const FORMAT_HEIGHT = 104

function TextFormat({ catalog, index, text, size, width, height }: {
  catalog: Catalog; index: number; text: NoteText; size: number; width: number; height: number
}) {
  const { t } = useTranslation()
  const rotation = text.rotation * Math.PI / 180
  const boxTop = text.y * CANVAS.h
  const sideY = width * CANVAS.w * Math.sin(rotation)
  const heightY = height * Math.cos(rotation)
  const above = boxTop + Math.min(0, sideY) + Math.min(0, heightY) - FORMAT_HEIGHT - 20
  const below = boxTop + Math.max(0, sideY) + Math.max(0, heightY) + 18
  const top = above >= 4 ? above : clamp(below, 4, CANVAS.h - FORMAT_HEIGHT - 4)
  return (
    <div className="cv__format" role="group" aria-label={t('composer.textFormat')}
      data-font-list={top + 38 + 174 > CANVAS.h ? 'above' : undefined}
      style={{ left: clamp(text.x * CANVAS.w, 4, CANVAS.w - FORMAT_WIDTH - 4), top, width: FORMAT_WIDTH }}
      onPointerDown={(event) => event.stopPropagation()}>
      <div className="cv__format-controls">
        <FontPicker fonts={catalog.fonts} value={text.font} />
        <select aria-label={t('composer.textSize')} value={size}
          onChange={(event) => useComposer.getState().resizeText(index, Number(event.target.value))}>
          {Array.from({ length: 33 }, (_, i) => i + 16).map((step) => <option key={step}>{step}</option>)}
        </select>
        <RemoveSelection />
      </div>
      <Swatches items={catalog.inks} kind="ink" value={text.color} onChange={useComposer.getState().setInk} label={t('composer.textInk')} />
    </div>
  )
}

function TextWidthHandle({ index, side, box, width, left, right }: {
  index: number; side: -1 | 1; box: NoteText; width: number; left: number; right: number
}) {
  const { t } = useTranslation()
  const drag = useRef<{ pointer: number; from: Point; x: number; y: number; width: number } | null>(null)
  const angle = box.rotation * Math.PI / 180
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const adjust = (start: { x: number; y: number; width: number }, delta: number) => {
    const state = useComposer.getState()
    if (side === 1) {
      state.setTextFrame(index, start.x, start.y, start.width + delta)
      return
    }
    const shift = clamp(delta, left - start.x, start.width - MIN_TEXT_WIDTH)
    state.setTextFrame(index, Math.min(right - MIN_TEXT_WIDTH, start.x + shift * cos),
      start.y + shift * sin * CANVAS.w / CANVAS.h, start.width - shift)
  }
  const stop = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointer === event.pointerId) drag.current = null
  }

  return (
    <button type="button" className={`cv__text-width cv__text-width--${side < 0 ? 'left' : 'right'}`}
      aria-label={t(side < 0 ? 'composer.textWidthLeft' : 'composer.textWidthRight')}
      onPointerDown={(event) => {
        event.stopPropagation()
        if (event.button !== 0 || drag.current) return
        const from = canvasPixels(event)
        if (!from) return
        event.currentTarget.focus({ preventScroll: true })
        capture(event.currentTarget, event.pointerId)
        drag.current = { pointer: event.pointerId, from, x: box.x, y: box.y, width }
      }}
      onPointerMove={(event) => {
        const start = drag.current
        const point = canvasPixels(event)
        if (!start || start.pointer !== event.pointerId || !point) return
        const delta = ((point[0] - start.from[0]) * cos + (point[1] - start.from[1]) * sin) / CANVAS.w
        if (Math.abs(delta) > 0.01 || box.width !== undefined) adjust(start, delta)
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        adjust({ ...box, width }, (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 0.05 : 0.015))
      }}
    />
  )
}

type NoteObject = Sticker | DrawingShape

function CanvasObject({ index, item, selected }: { index: number; item: NoteObject; selected: boolean }) {
  const { t } = useTranslation()
  const imgId = useId()
  const drag = useRef<{ pointer: number; from: Point; start: Point; moved: boolean } | null>(null)
  const isSticker = 'id' in item
  const selection = { kind: isSticker ? 'sticker' : 'shape', index } as const

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button > 0 || drag.current) return
    event.stopPropagation()
    const from = onCanvas(event.clientX, event.clientY)
    useComposer.getState().select(selection)
    event.currentTarget.focus({ preventScroll: true })
    capture(event.currentTarget, event.pointerId)
    drag.current = from && { pointer: event.pointerId, from, start: [item.x, item.y], moved: false }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    const p = onCanvas(event.clientX, event.clientY)
    if (!d || d.pointer !== event.pointerId || !p) return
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
      aria-label={isSticker ? undefined : t(`shapes.${shapeLabelKey(item.shape)}`, { defaultValue: item.shape })}
      tabIndex={0}
      data-sticker={isSticker ? item.id : undefined}
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onLostPointerCapture={() => (drag.current = null)}
      onKeyDown={onKeyDown}
      onFocus={() => useComposer.getState().select(selection)}
    >
      {isSticker && <StickerImage id={item.id} imgId={imgId} />}
    </div>
  )
}

function ObjectHandles({ index, item }: { index: number; item: NoteObject }) {
  const { t } = useTranslation()
  const isSticker = 'id' in item
  const size = isSticker ? STICKER_PX * item.scale : item.size * CANVAS.w
  const scale = isSticker ? item.scale : item.size
  const step = isSticker ? SCALE_STEP : SCALE_STEP * STAMP_SIZE
  const anchor: Point = [item.x * CANVAS.w, item.y * CANVAS.h]
  const handlePosition = (side: number, reach: number) => {
    const angle = (item.rotation + side) * Math.PI / 180
    return {
      left: clamp(anchor[0] + Math.cos(angle) * reach, 12, CANVAS.w - 12),
      top: clamp(anchor[1] + Math.sin(angle) * reach, 12, CANVAS.h - 12),
    }
  }

  const resize = (value: number, record: boolean) => {
    const state = useComposer.getState()
    if (isSticker) state.patchSticker(index, { scale: value }, record)
    else state.patchShape(index, { size: value }, record)
  }

  const rotate = (rotation: number, record: boolean) => {
    const state = useComposer.getState()
    if (isSticker) state.patchSticker(index, { rotation }, record)
    else state.patchShape(index, { rotation }, record)
  }

  const corner = Math.max(size / Math.SQRT2 + 3, 19)
  return (
    <>
      <TransformHandle kind="resize" label={t('composer.shrinkObject')} anchor={anchor} value={scale} step={-step}
        style={handlePosition(225, corner)} onChange={resize} />
      <TransformHandle kind="resize" label={t('composer.enlargeObject')} anchor={anchor} value={scale} step={step}
        style={handlePosition(45, corner)} onChange={resize} />
      <TransformHandle kind="rotate" label={t('composer.rotateObject')} anchor={anchor} value={item.rotation} step={TURN}
        style={handlePosition(item.y > 0.7 ? -90 : 90, Math.max(size / 2 + 27, 44))} onChange={rotate} />
    </>
  )
}

interface TransformHandleProps {
  kind: 'resize' | 'rotate'
  label: string
  anchor: Point
  value: number
  step: number
  onChange: (value: number, record: boolean) => void
  style?: CSSProperties
  className?: string
}

function canvasPixels(event: PointerEvent): Point | null {
  const point = onCanvas(event.clientX, event.clientY)
  return point && [point[0] * CANVAS.w, point[1] * CANVAS.h]
}

const distanceFrom = (point: Point, centre: Point) => Math.hypot(point[0] - centre[0], point[1] - centre[1])
const angleFrom = (point: Point, centre: Point) => Math.atan2(point[1] - centre[1], point[0] - centre[0])

/** Corner grips change size; the separate round grip changes angle. A tap or key press gives a small step. */
function TransformHandle({ kind, label, anchor, value, step, onChange, style, className = '' }: TransformHandleProps) {
  const drag = useRef<{ pointer: number; anchor: Point; from: Point; value: number } | null>(null)
  const moved = useRef(false)

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    event.stopPropagation()
    if (event.button > 0 || drag.current) return
    const from = canvasPixels(event)
    if (!from) return
    event.currentTarget.focus({ preventScroll: true })
    capture(event.currentTarget, event.pointerId)
    moved.current = false
    drag.current = { pointer: event.pointerId, anchor, from, value }
  }

  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const start = drag.current
    const point = canvasPixels(event)
    if (!start || start.pointer !== event.pointerId || !point) return
    if (!moved.current && distanceFrom(point, start.from) < 5) return
    const next = kind === 'resize'
      ? start.value * distanceFrom(point, start.anchor) / Math.max(8, distanceFrom(start.from, start.anchor))
      : start.value + (angleFrom(point, start.anchor) - angleFrom(start.from, start.anchor)) * 180 / Math.PI
    onChange(next, !moved.current)
    moved.current = true
  }

  const stop = (event: PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointer === event.pointerId) drag.current = null
  }

  return (
    <button
      type="button"
      className={`cv__handle cv__handle--${kind} ${className}`}
      aria-label={label}
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onClick={(event) => {
        if (!event.detail || !moved.current) onChange(value + step, true)
      }}
      onKeyDown={(event) => {
        const direction = event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1
          : event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : 0
        if (!direction) return
        event.preventDefault()
        onChange(value + direction * Math.abs(step), true)
      }}
    >
      {kind === 'rotate' && <Reload width={14} height={14} aria-hidden="true" focusable={false} />}
    </button>
  )
}
