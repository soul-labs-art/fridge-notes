import { type CSSProperties, memo } from 'react'
import { useTranslation } from 'react-i18next'

import type { Note } from '../../api/types'
import { useFridgeView } from '../../store/fridgeView'
import { ageLabel, fadeOf, lifeFraction } from './ageing'
import { DrawingLayer } from './DrawingLayer'
import { fontFor } from './fonts'
import { noteHalfSize } from './geometry'
import { type Palette, inkHex, paperHex } from './palette'
import { PAPER_SHAPES, safeRect } from './paperShapes'
import { StickerImage } from './Sticker'
import { DOOR } from './view'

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
  palette: Palette
}

export const NoteView = memo(function NoteView({ note, rank, now, palette }: Props) {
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
  const safeRight = 1 - safeRect(note.paper_shape)[2]

  const style: Vars = {
    left: pct(note.x),
    top: pct(note.y),
    '--r': `${num(note.rotation)}deg`,
    '--z': rank + 2,
    '--age': life.toFixed(2),
    '--fade': fadeOf(life).toFixed(2),
    '--paper': paperHex(palette, note.paper),
    '--mx': `${mx}%`,
    '--my': `${my}%`,
    '--magnet': MAGNETS[hash(note.id) % MAGNETS.length],
  }

  const revealOnFocus = () => {
    const { w: halfW, h: halfH } = noteHalfSize(shape !== undefined)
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
            <DrawingLayer className="note__draw" strokes={note.drawing.strokes} shapes={note.drawing.shapes} palette={palette} />
            {text && text.body && (
              <p
                className="note__text"
                style={
                  {
                    ...fontFor(text.font),
                    left: pct(text.x),
                    top: pct(text.y),
                    right: pct(safeRight),
                    '--ink': inkHex(palette, text.color),
                  } as Vars
                }
              >
                {text.body}
              </p>
            )}
            {note.stickers.map((s, i) => (
              <span
                key={`${s.id}-${i}`}
                className="note__sticker"
                data-sticker={s.id}
                style={{
                  left: pct(s.x),
                  top: pct(s.y),
                  transform: `translate(-50%, -50%) rotate(${num(s.rotation)}deg) scale(${num(s.scale)})`,
                }}
              >
                <StickerImage id={s.id} />
              </span>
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
