import { type CSSProperties, type AnimationEvent, memo, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import type { Note, NoteText as NoteTextBox } from '../../api/types'
import { useFridgeView } from '../../store/fridgeView'
import { useReport } from '../../store/report'
import type { Leaving } from '../../store/realtime'
import { UI_SCALE } from '../../ui/scale'
import { type Side, type Wear, ageLabel, fadeOf, hash, lifeFraction, peelOf, sagOf, wearOf } from './ageing'
import { DrawingLayer } from './DrawingLayer'
import { fitCanvasText, fontFor, textBoxWidth } from './fonts'
import { CANVAS } from './drawing'
import { noteHalfSize } from './geometry'
import { LikeAction } from './LikeAction'
import { type Palette, inkHex, paperHex } from './palette'
import { paperShapeOf, safeRect } from './paperShapes'
import { stickerSource } from './stickerLabels'
import { StickerImage } from './Sticker'
import { useReveal } from './useReveal'
import { DOOR } from './view'
import { Flag } from 'pixelarticons/react/Flag.js'
import { Share } from 'pixelarticons/react/Share.js'
import { useShare } from '../share/share'

const MAGNETS = ['#e0453a', '#2f6fd0', '#f4c95d', '#3a9d5d']

type Vars = CSSProperties & Record<`--${string}`, string | number>

/** Normalised floats from the server (float32) are rounded for display, never compared raw. */
const pct = (v: number) => `${Math.round(v * 10000) / 100}%`
const num = (v: number) => Math.round(v * 100) / 100

/** One text box of a note: it hangs from its corner and turns about it (S23). On a shape it shrinks to fit the silhouette. */
function NoteText({ text, palette, fit, right }: { text: NoteTextBox; palette: Palette; fit: number; right: number }) {
  const box = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    const el = box.current
    if (!fit || !el) return
    const { fontSize, fontFamily } = fontFor(text.font, text.size)
    const refit = () => {
      // A short line above another box should not wrap over it when font metrics vary.
      el.style.whiteSpace = ''
      if (fit < fontSize * 1.18 * 2 && !text.body.includes('\n')) {
        el.style.whiteSpace = 'pre'
        const size = Math.min(fontSize, Math.floor(fit / 1.18))
        for (let candidate = size; candidate >= fontSize * 0.75; candidate--) {
          el.style.fontSize = `${candidate}px`
          if (el.scrollWidth <= el.clientWidth) return
        }
        el.style.whiteSpace = ''
      }
      fitCanvasText(el, fontSize, fit, 9)
    }
    refit()
    // A cold render may lay out with a fallback font that wraps at different widths.
    let current = true
    void document.fonts?.load(`${fontSize}px ${fontFamily}`, text.body).then(() => {
      if (current) refit()
    }).catch(() => undefined)
    return () => { current = false }
  }, [fit, text])
  return (
    <p
      ref={box}
      className="note__text"
      style={
        {
          ...fontFor(text.font, text.size),
          left: pct(text.x),
          top: pct(text.y),
          width: pct(textBoxWidth(text, right)),
          transform: `rotate(${num(text.rotation ?? 0)}deg)`,
          transformOrigin: '0 0',
          '--ink': inkHex(palette, text.color),
        } as Vars
      }
    >
      {text.body}
    </p>
  )
}

/**
 * What was written and drawn on a note. Tracing the strokes is the costly part of a note and depends on nothing else, so
 * a language switch, the clock's minute or revealing the note leaves it alone. Its language is the author's, unknown:
 * `lang=""` says so, and keeps the page's language from redoing its text.
 */
const NoteCanvas = memo(function NoteCanvas({ note, palette }: { note: Note; palette: Palette }) {
  const shape = paperShapeOf(note.paper_shape)
  const [, safeTop, right, safeBottom] = safeRect(note.paper_shape)
  const textSpace = (text: NoteTextBox) => {
    if (!shape) return 0
    const end = text.x + textBoxWidth(text, right)
    let height = safeBottom - safeTop
    for (const other of note.texts) {
      if (other.y > text.y && other.x < end && other.x + textBoxWidth(other, right) > text.x) {
        height = Math.min(height, other.y - text.y)
      }
    }
    return height * CANVAS.h
  }
  return (
    <div className="note__canvas" lang="" aria-hidden="true">
      <DrawingLayer className="note__draw" strokes={note.drawing.strokes} shapes={note.drawing.shapes} palette={palette} />
      {note.texts.map((text, i) =>
        text.body.trim() ? (
          <NoteText key={i} text={text} palette={palette} fit={textSpace(text)} right={right} />
        ) : null,
      )}
      {note.stickers.filter((s) => stickerSource(s.id)).map((s, i) => (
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
  )
})

const CURL_TO: Record<Side, string> = { top: 'to bottom', right: 'to left', bottom: 'to top', left: 'to right' }

/** The paper's wear as stacked CSS gradients: stains and rubbed patches, a curled edge, a darkened rim (top to bottom). */
function wearBackground({ spots, curl, edge }: Wear): string {
  const layers = spots.map(({ kind, x, y, r, alpha }) => {
    const at = `ellipse ${r}% ${r}% at ${x}% ${y}%`
    if (kind === 'ring') {
      return `radial-gradient(${at}, transparent 55%, rgba(110,70,26,${alpha}) 63%, rgba(110,70,26,${num(alpha * 0.35)}) 82%, transparent 100%)`
    }
    if (kind === 'blot') return `radial-gradient(${at}, rgba(120,82,34,${alpha}), rgba(120,82,34,${num(alpha * 0.5)}) 55%, transparent 100%)`
    return `radial-gradient(${at}, rgba(255,255,255,${num(alpha * 1.4)}), rgba(255,255,255,${num(alpha * 0.6)}) 60%, transparent 100%)`
  })
  if (curl) {
    const to = CURL_TO[curl.side]
    const w = num(2 + curl.amount * 5)
    layers.push(
      `linear-gradient(${to}, rgba(255,255,255,${num(curl.amount * 0.55)}), rgba(255,255,255,0) ${w}%)`,
      `linear-gradient(${to}, transparent ${w}%, rgba(0,0,0,${num(curl.amount * 0.14)}) ${num(w * 1.5)}%, transparent ${num(w * 3)}%)`,
    )
  }
  if (edge > 0) layers.push(`radial-gradient(ellipse closest-side, transparent 62%, rgba(140,98,38,${num(edge * 0.32)}))`)
  return layers.join(', ')
}

/**
 * The wrinkles, stains and scuffed rim of an old paper, under the ink so text, drawings and stickers stay legible.
 * It lies inside the paper, so a shaped note's silhouette clips it. Nothing is mounted until the paper shows any wear.
 */
const NoteWear = memo(function NoteWear({ wear }: { wear: Wear }) {
  if (!wear.creases.length && !wear.spots.length && !wear.curl && wear.edge === 0) return null
  const lines = wear.creases
  const light = Math.max(0, ...lines.map((c) => c.alpha)) * 1.4
  return (
    <div className="note__wear" aria-hidden="true" style={{ backgroundImage: wearBackground(wear) }}>
      {lines.length > 0 && (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
          <path
            d={lines.map((c) => `M${c.x1} ${c.y1}L${c.x2} ${c.y2}`).join('')}
            transform="translate(0.8 0.8)"
            stroke="#fff"
            strokeOpacity={num(light)}
            vectorEffect="non-scaling-stroke"
          />
          {lines.map((c, i) => (
            <line
              key={i}
              x1={c.x1}
              y1={c.y1}
              x2={c.x2}
              y2={c.y2}
              stroke="#58401a"
              strokeOpacity={c.alpha}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>
      )}
    </div>
  )
})

/**
 * How this note lets go: it turns off to its own side, drifts a little and drops past the bottom of the door (every
 * note, wherever it hangs, leaves the door). Fixed by its id, so nothing about it is known before it falls.
 */
function fallVars(id: string, y: number): Vars {
  const h = hash(id)
  const side = h % 3 === 0 ? -1 : 1
  return {
    '--drop': `${Math.round((1 - y) * DOOR.h + 360)}px`,
    '--spin': `${side * (18 + (h >> 3) % 17)}deg`,
    '--drift': `${side * (16 + (h >> 5) % 41)}px`,
  }
}

interface Props {
  note: Note
  /** Position in the z-ordered list, used as stacking order. */
  rank: number
  now: number
  palette: Palette
  /** Set while the note plays its exit animation: it falls off the fridge or fades away. */
  leaving?: Leaving
  /** Called when that animation ends. */
  onGone?: (id: string) => void
  /** A memory: the note offers no actions. */
  readOnly?: boolean
  /** Cards and placement previews paint the note without interactive controls. */
  staticNote?: boolean
}

export const NoteView = memo(function NoteView({ note, rank, now, palette, leaving, onGone, readOnly, staticNote }: Props) {
  const { t } = useTranslation()
  const root = useRef<HTMLElement>(null)
  const reveal = useReveal(root, staticNote || leaving ? null : note.id)
  const reported = useReport((s) => s.reported.includes(note.id))
  const life = lifeFraction(note, now)
  const shape = paperShapeOf(note.paper_shape)
  const age = ageLabel(note, now)
  const hasDrawing = note.drawing.strokes.length > 0 || note.drawing.shapes.length > 0
  const hasStickers = note.stickers.length > 0
  // Every box counts: the note is named after all of them, in order.
  const body = note.texts.map((box) => box.body.trim()).filter(Boolean).join(' ')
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
  const wear = wearOf(note.id, life, { shaped: shape !== undefined, taped: !magnet })

  const style: Vars = {
    left: pct(note.x),
    top: pct(note.y),
    '--r': `${num(note.rotation)}deg`,
    '--z': shape ? `calc(${rank + 2} + var(--shaped-layer, 0))` : rank + 2,
    '--age': life.toFixed(2),
    '--fade': fadeOf(life).toFixed(2),
    '--peel': peelOf(life).toFixed(2),
    ...(wear.fold ? { '--fold': wear.fold.size } : {}),
    '--sag': `${((hash(note.id) % 2 ? 1 : -1) * sagOf(life)).toFixed(2)}deg`,
    ...(leaving === 'fall' ? fallVars(note.id, note.y) : {}),
    '--paper': paperHex(palette, note.paper),
    '--note-layout-zoom': `calc(${UI_SCALE} / var(--ui-scale, 1))`,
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

  const onAnimationEnd = (event: AnimationEvent) => {
    if (leaving && event.target === event.currentTarget) onGone?.(note.id)
  }

  return (
    <article
      ref={root}
      className={`note ${shape ? 'note--shaped' : 'note--square'}${leaving ? ` note--${leaving}` : ''}`}
      style={style}
      tabIndex={staticNote ? undefined : leaving ? -1 : 0}
      aria-label={name}
      data-fold={wear.fold?.corner}
      data-revealed={(!staticNote && reveal.revealed) || undefined}
      data-tap-note={!staticNote && !leaving ? note.id : undefined}
      {...reveal.handlers}
      onFocus={(event) => {
        reveal.handlers.onFocus()
        if (event.target === event.currentTarget) revealOnFocus()
      }}
      onAnimationEnd={onAnimationEnd}
    >
      <div className="note__shadow">
        <div
          className="note__paper"
          data-paper-shape={shape ? note.paper_shape : undefined}
          style={shape ? { clipPath: `url(#paper-${note.paper_shape})` } : undefined}
        >
          <NoteWear wear={wear} />
          <NoteCanvas note={note} palette={palette} />
        </div>
      </div>
      {wear.fold && <i className="note__flap" aria-hidden="true" />}
      {magnet ? (
        <i className="note__magnet" aria-hidden="true" />
      ) : (
        <>
          <i className="note__tape note__tape--a" aria-hidden="true" />
          <i className="note__tape note__tape--b" aria-hidden="true" />
        </>
      )}
      {reveal.revealed && (
        <div className="note__foot">
          <time dateTime={note.created_at}>{t(`age.${age.unit}`, { n: age.n })}</time>
        </div>
      )}
      {reveal.revealed && !leaving && !staticNote && (
        <div className="note__actions">
          <LikeAction note={note} readOnly={readOnly} />
          <div className="note__end-actions">
            <button
              type="button"
              className="note__act"
              aria-label={t('share.note')}
              data-tip={t('share.note')}
              onClick={() => useShare.getState().open({ note: note.id }, root.current)}
            >
              <Share width={14} height={12} aria-hidden="true" focusable={false} />
            </button>
            {!readOnly && (
              <button
                type="button"
                className="note__act"
                aria-label={reported ? t('report.reported') : t('report.open')}
                data-tip={reported ? t('report.reported') : t('report.open')}
                disabled={reported}
                onClick={(event) => useReport.getState().ask(note.id, root.current ?? event.currentTarget)}
              >
                <Flag width={16} height={16} aria-hidden="true" focusable={false} />
              </button>
            )}
          </div>
        </div>
      )}
    </article>
  )
})
