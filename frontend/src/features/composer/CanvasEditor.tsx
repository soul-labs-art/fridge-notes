import { type CSSProperties, type KeyboardEvent, type PointerEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { Catalog, Sticker } from '../../api/types'
import { useComposer } from '../../store/composer'
import { DrawingLayer } from '../fridge/DrawingLayer'
import { CANVAS } from '../fridge/drawing'
import { fontFor } from '../fridge/fonts'
import { buildPalette, inkHex, paperHex } from '../fridge/palette'
import { PAPER_SHAPES, safeRect } from '../fridge/paperShapes'
import { StickerImage } from '../fridge/Sticker'
import { CANVAS_ID, capture, onCanvas } from './canvas'
import { ERASER_RADIUS, NUDGE, type Point, SCALE_STEP, TURN, clamp, pixelGap } from './draft'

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
  const paper = useComposer((s) => s.paper)
  const paperShape = useComposer((s) => s.paperShape)
  const strokes = useComposer((s) => s.strokes)
  const shapes = useComposer((s) => s.shapes)
  const stickers = useComposer((s) => s.stickers)
  const selection = useComposer((s) => s.selection)
  const gesture = useRef<'pen' | 'eraser' | 'text' | null>(null)
  const lastErase = useRef<Point>([0, 0])
  const [ring, setRing] = useState<Point | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const shape = Object.hasOwn(PAPER_SHAPES, paperShape) ? PAPER_SHAPES[paperShape] : undefined
  const selectedIndex = selection?.kind === 'sticker' ? selection.index : -1
  const selected = stickers[selectedIndex]

  const eraseTo = (to: Point) => {
    const from = lastErase.current
    const steps = Math.max(1, Math.ceil(pixelGap(from, to) / (ERASER_RADIUS / 2)))
    for (let i = 1; i <= steps; i++) {
      const p: Point = [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps]
      useComposer.getState().erase(p, limits)
    }
    lastErase.current = to
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    // Stickers stop their own presses, and text is edited in place: the tools never act on them.
    if (event.button > 0 || (event.target as Element).closest('textarea')) return
    const p = inside(onCanvas(event.clientX, event.clientY))
    if (!p) return
    const state = useComposer.getState()
    capture(event.currentTarget, event.pointerId)
    switch (state.tool) {
      case 'pen':
        event.preventDefault()
        gesture.current = state.startStroke(p, limits) ? 'pen' : null
        break
      case 'eraser':
        event.preventDefault()
        gesture.current = 'eraser'
        lastErase.current = p
        state.erase(p, limits)
        break
      case 'text':
        event.preventDefault()
        gesture.current = 'text'
        state.placeText(p)
        break
      case 'stamp':
        state.stamp(p, limits)
        break
      default:
        state.select(null)
    }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const p = inside(onCanvas(event.clientX, event.clientY))
    if (!p) return
    if (tool === 'eraser') setRing(p)
    if (gesture.current === 'pen') useComposer.getState().extendStroke(p, limits)
    else if (gesture.current === 'eraser') eraseTo(p)
    else if (gesture.current === 'text') useComposer.getState().placeText(p)
  }

  const onPointerEnd = () => {
    if (gesture.current === 'eraser') useComposer.getState().endErase()
    if (gesture.current === 'text') root.current?.querySelector('textarea')?.focus()
    gesture.current = null
  }

  // Keyboard users stamp the armed shape in the middle of the note, then move on with the stickers' own controls.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget && event.key === 'Enter' && tool === 'stamp') {
      event.preventDefault()
      useComposer.getState().stamp([0.5, 0.5], limits)
    }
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
      onKeyDown={onKeyDown}
    >
      <div className={shape ? 'cv__shadow cv__shadow--shaped' : 'cv__shadow'}>
        <div
          className="cv__paper"
          data-paper-shape={shape ? paperShape : undefined}
          style={shape ? { clipPath: shape.clip } : undefined}
        >
          <DrawingLayer className="cv__draw" strokes={strokes} shapes={shapes} palette={palette} />
          <TextBlock catalog={catalog} palette={palette} />
          {stickers.map((sticker, index) => (
            <StickerItem key={index} index={index} sticker={sticker} selected={index === selectedIndex} />
          ))}
        </div>
      </div>
      {selected && <ScaleHandle index={selectedIndex} sticker={selected} />}
      {ring && tool === 'eraser' && (
        <i
          className="cv__ring"
          aria-hidden="true"
          style={{ left: pct(ring[0]), top: pct(ring[1]), width: ERASER_RADIUS * 2, height: ERASER_RADIUS * 2 }}
        />
      )}
    </div>
  )
}

function TextBlock({ catalog, palette }: { catalog: Catalog; palette: ReturnType<typeof buildPalette> }) {
  const { t } = useTranslation()
  const text = useComposer((s) => s.text)
  const paperShape = useComposer((s) => s.paperShape)
  const ref = useRef<HTMLTextAreaElement>(null)
  const previous = useRef(text.body)
  const [, , right, bottom] = safeRect(paperShape)

  // The box grows with the text. The font size is fixed by the catalog font, so text that no longer fits inside the
  // silhouette is refused (the previous text comes back) instead of being clipped.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    const room = (bottom - text.y) * CANVAS.h
    if (el.scrollHeight > room + 1 && text.body.length > previous.current.length) {
      useComposer.getState().setBody(previous.current)
      return
    }
    el.style.height = `${el.scrollHeight}px`
    previous.current = text.body
  }, [text.body, text.y, text.font, bottom])

  const style: Vars = {
    left: pct(text.x),
    top: pct(text.y),
    right: pct(1 - right),
    '--ink': inkHex(palette, text.color),
    ...fontFor(text.font),
  }

  return (
    <div className="cv__text" style={style}>
      <textarea
        ref={ref}
        rows={1}
        aria-label={t('composer.text')}
        placeholder={t('composer.placeholder')}
        maxLength={catalog.limits.text_max}
        value={text.body}
        onChange={(event) => useComposer.getState().setBody(event.target.value)}
        onFocus={() => useComposer.getState().select({ kind: 'text' })}
      />
    </div>
  )
}

function StickerItem({ index, sticker, selected }: { index: number; sticker: Sticker; selected: boolean }) {
  const imgId = useId()
  const drag = useRef<{ from: Point; start: Sticker; moved: boolean } | null>(null)

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button > 0) return
    event.stopPropagation()
    const from = onCanvas(event.clientX, event.clientY)
    useComposer.getState().select({ kind: 'sticker', index })
    event.currentTarget.focus()
    capture(event.currentTarget, event.pointerId)
    drag.current = from && { from, start: sticker, moved: false }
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
    state.patchSticker(index, { x: d.start.x + p[0] - d.from[0], y: d.start.y + p[1] - d.from[1] }, false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return
    const state = useComposer.getState()
    const step = event.shiftKey ? NUDGE.large : NUDGE.small
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    state.select({ kind: 'sticker', index })
    if (Object.hasOwn(moves, event.key)) state.patchSticker(index, { x: sticker.x + moves[event.key][0], y: sticker.y + moves[event.key][1] })
    else if (event.key === '[') state.patchSticker(index, { rotation: sticker.rotation - TURN })
    else if (event.key === ']') state.patchSticker(index, { rotation: sticker.rotation + TURN })
    else if (event.key === '+' || event.key === '=') state.patchSticker(index, { scale: sticker.scale + SCALE_STEP })
    else if (event.key === '-' || event.key === '_') state.patchSticker(index, { scale: sticker.scale - SCALE_STEP })
    else if (event.key === 'Delete' || event.key === 'Backspace') {
      state.removeSelection()
      document.getElementById(CANVAS_ID)?.focus()
    } else return
    event.preventDefault()
  }

  const style: Vars = {
    left: pct(sticker.x),
    top: pct(sticker.y),
    transform: `translate(-50%, -50%) rotate(${sticker.rotation}deg) scale(${sticker.scale})`,
  }

  return (
    <div
      className={selected ? 'obj obj--selected' : 'obj'}
      role="group"
      aria-labelledby={imgId}
      tabIndex={0}
      data-sticker={sticker.id}
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={onKeyDown}
      onFocus={() => useComposer.getState().select({ kind: 'sticker', index })}
    >
      <StickerImage id={sticker.id} imgId={imgId} />
    </div>
  )
}

/** Drag the corner of the selected sticker to turn and resize it around its centre. */
function ScaleHandle({ index, sticker }: { index: number; sticker: Sticker }) {
  const drag = useRef<{ centre: Point; d0: number; a0: number; scale: number; rotation: number; moved: boolean } | null>(null)
  const angle = ((sticker.rotation + 45) * Math.PI) / 180
  const reach = (STICKER_PX / 2) * sticker.scale * Math.SQRT2
  const left = clamp(sticker.x * CANVAS.w + Math.cos(angle) * reach, 12, CANVAS.w - 12)
  const top = clamp(sticker.y * CANVAS.h + Math.sin(angle) * reach, 12, CANVAS.h - 12)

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
    const centre: Point = [sticker.x * CANVAS.w, sticker.y * CANVAS.h]
    const { d, a } = polar(p, centre)
    capture(event.currentTarget, event.pointerId)
    drag.current = { centre, d0: Math.max(d, 8), a0: a, scale: sticker.scale, rotation: sticker.rotation, moved: false }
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
    state.patchSticker(index, { scale: (g.scale * d) / g.d0, rotation: g.rotation + a - g.a0 }, false)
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
