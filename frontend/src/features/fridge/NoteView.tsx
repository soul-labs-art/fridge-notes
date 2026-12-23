import { type CSSProperties, memo } from 'react'
import { useTranslation } from 'react-i18next'

import type { Note } from '../../api/types'
import { useFridgeView } from '../../store/fridgeView'
import { ageLabel, fadeOf, lifeFraction } from './ageing'
import { CANVAS, STROKE_WIDTH, shapePath, strokePath } from './drawing'
import { fontFor } from './fonts'
import { PAPER_SHAPES } from './paperShapes'
import { DOOR } from './view'

/** The note canvas is drawn at 360x368 and shown at this fraction of it on the door. */
export const NOTE_SCALE = 0.48
const FOOT = 24
const MAGNETS = ['#e0453a', '#2f6fd0', '#f4c95d', '#3a9d5d']

type Vars = CSSProperties & Record<`--${string}`, string | number>

/** Normalised floats from the server (float32) are rounded for display, never compared raw. */
const pct = (v: number) => `${Math.round(v * 10000) / 100}%`
const num = (v: number) => Math.round(v * 100) / 100

function hash(id: string): number {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h
}

interface Props {
  note: Note
  /** Position in the z-ordered list, used as stacking order. */
  rank: number
  now: number
}

export const NoteView = memo(function NoteView({ note, rank, now }: Props) {
  const { t } = useTranslation()
  const life = lifeFraction(note, now)
  const shape = PAPER_SHAPES[note.paper_shape]
  const age = ageLabel(note, now)
  const hasDrawing = note.drawing.strokes.length > 0 || note.drawing.shapes.length > 0
  const hasStickers = note.stickers.length > 0
  const body = note.text?.body.trim()
  const name =
    body ||
    (hasDrawing && hasStickers
      ? t('note.drawingStickers')
      : hasDrawing
        ? t('note.drawing')
        : hasStickers
          ? t('note.stickers')
          : t('note.blank'))

  const magnet = shape !== undefined || hash(note.id) % 2 === 0
  const [mx, my] = shape?.magnet ?? [50, 0]
  const text = note.text
  const safeRight = shape ? 1 - shape.safe[2] : 0.03

  const style: Vars = {
    left: pct(note.x),
    top: pct(note.y),
    '--r': `${num(note.rotation)}deg`,
    '--z': rank + 2,
    '--age': life.toFixed(2),
    '--fade': fadeOf(life).toFixed(2),
    '--paper': note.paper,
    '--mx': `${mx}%`,
    '--my': `${my}%`,
    '--magnet': MAGNETS[hash(note.id) % MAGNETS.length],
  }

  const revealOnFocus = () => {
    const halfW = (CANVAS.w * NOTE_SCALE) / 2
    const halfH = (CANVAS.h * NOTE_SCALE + (shape ? 0 : FOOT)) / 2
    const cx = DOOR.x + note.x * DOOR.w
    const cy = DOOR.y + note.y * DOOR.h
    useFridgeView.getState().reveal({ left: cx - halfW, right: cx + halfW, top: cy - halfH, bottom: cy + halfH })
  }

  return (
    <article
      className={`note ${shape ? 'note--shaped' : 'note--square'}`}
      style={style}
      tabIndex={0}
      aria-label={name}
      onFocus={revealOnFocus}
    >
      <div className="note__shadow">
        <div
          className="note__paper"
          data-paper-shape={shape ? note.paper_shape : undefined}
          style={shape ? { clipPath: shape.clip } : undefined}
        >
          <div className="note__canvas" aria-hidden="true">
            <svg className="note__draw" viewBox={`0 0 ${CANVAS.w} ${CANVAS.h}`}>
              {note.drawing.shapes.map((s, i) => {
                const d = shapePath(s.shape)
                if (!d) return null
                const scale = (s.size * CANVAS.w) / 2
                return (
                  <path
                    key={`shape-${i}`}
                    d={d}
                    transform={`translate(${num(s.x * CANVAS.w)} ${num(s.y * CANVAS.h)}) rotate(${num(s.rotation)}) scale(${num(scale)})`}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={STROKE_WIDTH / scale}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )
              })}
              {note.drawing.strokes.map((stroke, i) => (
                <path
                  key={`stroke-${i}`}
                  d={strokePath(stroke.points)}
                  fill="none"
                  stroke={stroke.color}
                  strokeWidth={STROKE_WIDTH}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </svg>
            {text && text.body && (
              <p
                className="note__text"
                style={
                  {
                    ...fontFor(text.font),
                    left: pct(text.x),
                    top: pct(text.y),
                    right: pct(safeRight),
                    '--ink': text.color,
                  } as Vars
                }
              >
                {text.body}
              </p>
            )}
            {note.stickers.map((s, i) => (
              // Neutral placeholder: T7 installs OpenMoji and draws the emoji for this hexcode.
              <span
                key={`${s.id}-${i}`}
                className="note__sticker"
                data-sticker={s.id}
                aria-hidden="true"
                style={{
                  left: pct(s.x),
                  top: pct(s.y),
                  transform: `translate(-50%, -50%) rotate(${num(s.rotation)}deg) scale(${num(s.scale)})`,
                }}
              />
            ))}
          </div>
        </div>
      </div>
      {magnet ? (
        <i className="note__magnet" aria-hidden="true" />
      ) : (
        <>
          <i className="note__tape note__tape--a" aria-hidden="true" />
          <i className="note__tape note__tape--b" aria-hidden="true" />
        </>
      )}
      <div className="note__foot">
        <time dateTime={note.created_at}>{t(`age.${age.unit}`, { n: age.n })}</time>
      </div>
    </article>
  )
})
