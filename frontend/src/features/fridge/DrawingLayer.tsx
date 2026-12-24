import type { DrawingShape, Stroke } from '../../api/types'
import { CANVAS, STROKE_WIDTH, shapeGlyph, strokePath } from './drawing'
import { type Palette, inkHex } from './palette'

const r2 = (n: number) => Math.round(n * 100) / 100

interface Props {
  strokes: readonly Stroke[]
  shapes: readonly DrawingShape[]
  palette: Palette
  className: string
}

/** Vector layer of a note (predefined shapes under freehand strokes), shared by the fridge and the composer. */
export function DrawingLayer({ strokes, shapes, palette, className }: Props) {
  return (
    <svg className={className} viewBox={`0 0 ${CANVAS.w} ${CANVAS.h}`} aria-hidden="true">
      {shapes.map((s, i) => {
        const glyph = shapeGlyph(s.shape)
        if (!glyph) return null
        const scale = (s.size * CANVAS.w) / glyph.viewBox
        const center = glyph.viewBox / 2
        return (
          <path
            key={`shape-${i}`}
            data-shape={s.shape}
            d={glyph.path}
            transform={`translate(${r2(s.x * CANVAS.w)} ${r2(s.y * CANVAS.h)}) rotate(${r2(s.rotation)}) scale(${scale}) translate(${-center} ${-center})`}
            fill="none"
            stroke={inkHex(palette, s.color)}
            strokeWidth={STROKE_WIDTH / scale}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )
      })}
      {strokes.map((stroke, i) => {
        const color = inkHex(palette, stroke.color)
        // perfect-freehand returns the outline of the stroke: it is filled, and a hairline keeps thin ends visible.
        return (
          <path
            key={`stroke-${i}`}
            d={strokePath(stroke.points, stroke.size)}
            fill={color}
            stroke={color}
            strokeWidth={1}
            strokeLinejoin="round"
          />
        )
      })}
    </svg>
  )
}
