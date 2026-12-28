import { useQuery } from '@tanstack/react-query'
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError, getShareView } from '../../api/client'
import { useCatalog, useVisitors } from '../../api/queries'
import type { Note, NotesResponse } from '../../api/types'
import { Cutout } from '../../components/Cutout'
import { BenchIcon, FridgeIcon } from '../../components/pixelIcons'
import { FridgeBackdrop } from '../fridge/FridgeBackdrop'
import { FridgeMagnets } from '../fridge/FridgeMagnets'
import { ageLabel } from '../fridge/ageing'
import { CANVAS } from '../fridge/drawing'
import { fontFor } from '../fridge/fonts'
import { NOTE_SCALE } from '../fridge/geometry'
import { NoteView } from '../fridge/NoteView'
import { buildPalette, paperHex, type Palette } from '../fridge/palette'
import { DOOR, WORLD } from '../fridge/view'
import { shareQuery, type ShareFormat, type ShareTarget } from './share'

interface Props {
  target: ShareTarget
  /** The renderer picks a format; a link opened in a browser fits the window. */
  format?: ShareFormat
  slug?: string
  render?: boolean
}

/** A card older than this is a memory: the fridge is shown in sepia, as on the canvas. */
const MEMORY_AFTER_MS = 10 * 60_000
/** The fruit magnet each `data-magnet` key shows (the mapping `collage.css` draws). */
const MAGNET_FRUIT: Record<string, string> = { red: 'orange', blue: 'kiwi', gold: 'orange', green: 'kiwi' }
const NOTE_ID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i

const fitWindow = (): ShareFormat => {
  const ratio = window.innerWidth / window.innerHeight
  return ratio < 0.8 ? 'story' : ratio < 1.25 ? 'square' : 'wide'
}

/**
 * The fonts the card paints besides the notes' handwriting: the brand title (`--font-brand`) and the 98.css face of the
 * panels (`--font-w98`, regular and bold). Asked for by name because `fonts.ready` only knows fonts already in use.
 */
const CARD_FONTS = ['900 24px "Courier New"', '400 12px "Pixelated MS Sans Serif"', '700 12px "Pixelated MS Sans Serif"']

const nextFrame = () =>
  new Promise<void>((resolve) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => resolve()) : setTimeout(resolve, 16)))

const decoded = (image: HTMLImageElement) => (typeof image.decode === 'function' ? image.decode() : Promise.resolve()).catch(() => undefined)

/**
 * True once the card can be photographed: the data is in and laid out, the fonts the notes use are loaded and every
 * image, `<img>` or CSS background, has decoded. The renderer waits for it (`data-ready`).
 */
function useReady(root: React.RefObject<HTMLElement | null>, enabled: boolean, notes: Note[] | undefined) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!enabled || !root.current) return
    const card = root.current
    let cancelled = false
    void (async () => {
      const fonts = typeof document !== 'undefined' ? document.fonts : undefined
      const used = new Set((notes ?? []).flatMap((note) => note.texts.map((text) => text.font)))
      // Decode the CSS backgrounds this card actually paints, once per image.
      const backgrounds = new Set(['/collage/kitchen.webp', '/collage/fasteners/tape.webp'])
      if (card.querySelector('.fridge')) backgrounds.add('/collage/fridge.webp')
      if (card.querySelector('.note--shaped .note__foot')) backgrounds.add('/collage/kraft.webp')
      if (card.querySelector('.note__flap')) backgrounds.add('/collage/paper/aged-clean.webp')
      for (const texture of card.querySelectorAll<HTMLElement>('.note__tex[data-map]')) {
        backgrounds.add(`/collage/paper/${texture.dataset.map}.webp`)
      }
      for (const magnet of card.querySelectorAll<HTMLElement>('.note__magnet[data-magnet]')) {
        backgrounds.add(`/collage/fasteners/fruit-${MAGNET_FRUIT[magnet.dataset.magnet!]}.webp`)
      }
      const css = [...backgrounds].map((url) => {
        const image = new Image()
        image.src = url
        return decoded(image)
      })
      await Promise.all([
        ...css,
        ...[...card.querySelectorAll('img')].map(decoded),
        ...[...used].map((slug) => fonts?.load(`24px ${fontFor(slug).fontFamily}`).catch(() => undefined)),
        ...CARD_FONTS.map((font) => fonts?.load(font).catch(() => undefined)),
      ])
      // The layout also uses interface fonts and may load a different subset for a note.
      await nextFrame()
      await fonts?.ready
      // Let the text boxes refit with their loaded fonts before taking the screenshot.
      await nextFrame()
      if (!cancelled) setReady(true)
    })()
    return () => {
      cancelled = true
      setReady(false)
    }
  }, [root, enabled, notes])
  return ready
}

export function ShareCard({ target, format, slug = 'global', render }: Props) {
  const { t, i18n } = useTranslation()
  const [windowFormat, setWindowFormat] = useState(fitWindow)
  const chosen = format ?? windowFormat
  useEffect(() => {
    if (format) return
    const resize = () => setWindowFormat(fitWindow())
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [format])
  const root = useRef<HTMLElement>(null)
  const [laidOut, setLaidOut] = useState(false)
  const catalog = useCatalog()
  const query = new URLSearchParams(shareQuery(target))
  const note = 'note' in target
  const invalidNote = note && !NOTE_ID.test(target.note)
  const snapshot = useQuery({
    queryKey: ['share-view', slug, query.toString()],
    queryFn: () => getShareView(slug, query),
    enabled: !invalidNote,
  })
  const visits = useVisitors('at' in target ? target.at : null, !note)
  const view = snapshot.data
  const loadError = (!view && snapshot.error) || (!catalog.data && catalog.error)
  const missing = invalidNote || (note && (
    (snapshot.error instanceof ApiError && snapshot.error.status === 404) || Boolean(view && !view.notes.length)
  ))
  const only = note ? view?.notes[0] : undefined
  const dateAt = only?.created_at ?? view?.at
  const date = dateAt && new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(dateAt))
  const heading = note ? t('share.noteTitle') : t('share.fridgeTitle')
  const loaded = Boolean(view && catalog.data)
  const ready = useReady(root, Boolean(render) && loaded && laidOut && (note || !visits.isPending), view?.notes)
  const palette = buildPalette(catalog.data)
  const age = only && view ? ageLabel(only, Date.parse(view.at)) : undefined
  const showLink = !render
  // An error leaves nothing to list: no empty stats window beside the phrase.
  const hasStats = Boolean(view && !missing)
  const retry = () => {
    if (snapshot.error) void snapshot.refetch()
    if (catalog.error) void catalog.refetch()
  }

  return (
    <div className={`share-frame${showLink ? ' share-frame--link' : ''}`}>
      <main
        ref={root}
        className={`share-card share-card--${chosen}${note ? ' share-card--note' : ''}`}
        data-ready={ready ? 'true' : undefined}
        data-share-ready={ready ? '' : undefined}
      >
        <header className="sc-head">
          <i className="sc-tp a" aria-hidden="true" />
          <i className="sc-tp b" aria-hidden="true" />
          <span className="sc-site">fridge-notes</span>
          <h1>{heading}</h1>
        </header>
        {view && catalog.data && !missing ? (
          <ShareScene view={view} note={note} palette={palette} onLaidOut={() => setLaidOut(true)} />
        ) : (
          <div className="sc-hero share-card__message">
            <Cutout className="sc-error" tapes={1}>
              <div className="window collage-window">
                <div className="title-bar">
                  <FridgeIcon className="collage-window__icon" />
                  <div className="title-bar-text">fridge-notes</div>
                </div>
                <div className="window-body">
                  <p role={missing || loadError ? 'alert' : 'status'}>
                    {missing ? t('share.missing') : loadError ? t('share.loadFailed') : t('fridge.loading')}
                  </p>
                  {loadError && !missing && !render && (
                    <button type="button" className="chunk" disabled={snapshot.isFetching || catalog.isFetching} onClick={retry}>
                      {t('fridge.retry')}
                    </button>
                  )}
                </div>
              </div>
            </Cutout>
          </div>
        )}
        <div className={`sc-info${showLink ? ' sc-info--link' : ''}`}>
          <div className="sc-panels">
            {hasStats && (
              <Cutout className="sc-win" tapes={1}>
                <div className="window collage-window">
                  <div className="title-bar">
                    <FridgeIcon className="collage-window__icon" />
                    <div className="title-bar-text sc-tb">{note ? t('share.noteFile') : t('share.fridgeFile')}</div>
                  </div>
                  <ul className="window-body sc-st">
                    {dateAt && date && (
                      <li>
                        <time dateTime={dateAt}>{date} UTC</time>
                      </li>
                    )}
                    {view && !note && (
                      <li>
                        <b>{t('share.cardNotes', { count: view.notes.length })}</b>
                      </li>
                    )}
                    {!note && visits.data && <li>{t('visitors.counter', { value: visits.data.count })}</li>}
                    {age && <li>{t(`age.${age.unit}`, { n: age.n })}</li>}
                  </ul>
                </div>
              </Cutout>
            )}
            <Cutout className="sc-phrase" tapes={0}>
              <p className="share-card__phrase">
                <span>{t('visitors.bench')}</span>
                <BenchIcon className="share-card__bench" />
              </p>
            </Cutout>
          </div>
          {(only || showLink) && (
            <div className="sc-foot">
              {only && <Silhouette note={only} color={paperHex(palette, only.paper)} />}
              {showLink && (
                <a className="sc-url" href={`/?lang=${i18n.language}`}>
                  <FridgeIcon className="sc-url__icon" />
                  <span>{t('share.openFridge')}</span>
                </a>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

/** A tiny fridge with a red-edged square where the note hangs (the canvas's single-note card). */
function Silhouette({ note, color }: { note: Note; color: string }) {
  return (
    <svg className="sc-sil" viewBox="0 0 30 48" aria-hidden="true">
      <rect x="2" y="1" width="26" height="46" rx="4" fill="#fffdf6" stroke="#1a1209" strokeWidth="2" />
      <path d="M2 17H28" stroke="#1a1209" strokeWidth="2" />
      <path d="M6 8v5M6 22v10" stroke="#1a1209" strokeWidth="2" />
      <rect
        data-note=""
        x={(4 + note.x * 20).toFixed(1)}
        y={(3 + note.y * 40).toFixed(1)}
        width="6"
        height="6"
        fill={color}
        stroke="#c0262d"
        strokeWidth="1.6"
      />
    </svg>
  )
}

function ShareScene({ view, note, palette, onLaidOut }: { view: NotesResponse; note: boolean; palette: Palette; onLaidOut: () => void }) {
  const scene = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  const [openedAt] = useState(Date.now)
  // Paper, caption and decoration must fit even at the maximum rotation.
  const rotation = Math.abs(view.notes[0]?.rotation ?? 0) * Math.PI / 180
  const paperHeight = CANVAS.h + 40
  const size = note ? {
    w: Math.cos(rotation) * CANVAS.w + Math.sin(rotation) * paperHeight + 36,
    h: Math.cos(rotation) * paperHeight + Math.sin(rotation) * CANVAS.w + 36,
  } : WORLD
  // Fit the fridge itself more tightly than the live world, which has room for panning and the tiled floor.
  const frameWidth = note ? size.w : DOOR.w + 42
  const frameHeight = note ? size.h : DOOR.y + DOOR.h + 18
  const now = Date.parse(view.at)
  const memory = !note && openedAt - now > MEMORY_AFTER_MS

  useEffect(() => {
    const box = scene.current
    if (!box) return
    const update = () => setScale(Math.min(box.clientWidth / frameWidth, box.clientHeight / frameHeight) * 0.98)
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(box)
    return () => observer.disconnect()
  }, [frameWidth, frameHeight])

  useEffect(() => {
    if (scale > 0) onLaidOut()
  }, [scale, onLaidOut])

  return (
    <div className="sc-hero" ref={scene}>
      <div
        className={`${note ? 'share-card__paper' : 'world'}${memory ? ' share-card__memory' : ''}`}
        style={{
          // Lay out the paper at door size, then enlarge the entire composition together.
          width: note ? size.w * NOTE_SCALE : size.w,
          height: note ? size.h * NOTE_SCALE : size.h,
          transform: `translate(-50%, -50%) scale(${note ? scale / NOTE_SCALE : scale})`,
          '--sc': NOTE_SCALE,
          '--shaped-layer': view.notes.length,
        } as CSSProperties}
      >
        {note ? (
          view.notes.map((item) => (
            <NoteView key={item.id} note={{ ...item, x: 0.5, y: 0.5 }} rank={0}
              now={now} palette={palette} staticNote />
          ))
        ) : (
          <>
            <FridgeBackdrop />
            <div className="door" style={{ left: DOOR.x, top: DOOR.y, width: DOOR.w, height: DOOR.h }}>
              <FridgeMagnets />
              {view.notes.map((item, rank) => (
                <NoteView key={item.id} note={item} rank={rank} now={now} palette={palette} staticNote />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
