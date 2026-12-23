import { useQuery } from '@tanstack/react-query'
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { getShareView } from '../../api/client'
import { useCatalog } from '../../api/queries'
import type { NotesResponse } from '../../api/types'
import { BenchIcon } from '../../components/pixelIcons'
import { DoorScraps } from '../fridge/DoorScraps'
import { FridgeBackdrop } from '../fridge/FridgeBackdrop'
import { CANVAS } from '../fridge/drawing'
import { NOTE_SCALE } from '../fridge/geometry'
import { NoteView } from '../fridge/NoteView'
import { buildPalette, type Palette } from '../fridge/palette'
import { DOOR, WORLD } from '../fridge/view'
import { shareQuery, type ShareFormat, type ShareTarget } from './share'

interface Props {
  target: ShareTarget
  format: ShareFormat
  slug?: string
  render?: boolean
}

export function ShareCard({ target, format, slug = 'global', render }: Props) {
  const { t, i18n } = useTranslation()
  const catalog = useCatalog()
  const query = new URLSearchParams(shareQuery(target))
  const snapshot = useQuery({
    queryKey: ['share-view', slug, query.toString()],
    queryFn: () => getShareView(slug, query),
  })
  const note = 'note' in target
  const date = snapshot.data && new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(snapshot.data.at))
  const heading = note ? t('share.noteTitle') : t('share.fridgeTitle')

  return (
    <main className={`share-card share-card--${format}`}>
      <header className="share-card__title">
        <span>fridge-notes</span>
        <h1>{heading}</h1>
      </header>
      {snapshot.data && catalog.data ? (
        <ShareScene view={snapshot.data} note={note} palette={buildPalette(catalog.data)} />
      ) : (
        <p className="share-card__message" role={snapshot.isError || catalog.isError ? 'alert' : 'status'}>
          {snapshot.isError || catalog.isError ? t('share.missing') : t('fridge.loading')}
        </p>
      )}
      <footer className="share-card__footer">
        {date && <time dateTime={snapshot.data?.at}>{date} UTC</time>}
        <span>{t('visitors.bench')}</span>
        <BenchIcon width={28} height={14} />
        {snapshot.data?.notes.some((note) => note.stickers.length > 0) && (
          <small className="share-card__credit">OpenMoji · CC BY-SA 4.0</small>
        )}
        {!render && <a href="/">{t('share.openFridge')}</a>}
      </footer>
    </main>
  )
}

function ShareScene({ view, note, palette }: { view: NotesResponse; note: boolean; palette: Palette }) {
  const scene = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  const size = note ? { w: CANVAS.w + 40, h: CANVAS.h + 70 } : WORLD
  const now = Date.parse(view.at)

  useEffect(() => {
    const box = scene.current
    if (!box) return
    const update = () => setScale(Math.min(box.clientWidth / size.w, box.clientHeight / size.h))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(box)
    return () => observer.disconnect()
  }, [size.w, size.h])

  return (
    <div className="share-card__scene" ref={scene} data-share-ready={scale > 0 ? '' : undefined}>
      <div
        className={note ? 'share-card__paper' : 'world'}
        style={{
          width: size.w,
          height: size.h,
          transform: `translate(-50%, -50%) scale(${scale})`,
          '--sc': note ? 1 : NOTE_SCALE,
        } as CSSProperties}
      >
        {note ? (
          view.notes.map((item) => (
            <NoteView key={item.id} note={{ ...item, x: 0.5, y: 0.5 }} rank={0} now={now} palette={palette} staticNote />
          ))
        ) : (
          <>
            <FridgeBackdrop />
            <div className="door" style={{ left: DOOR.x, top: DOOR.y, width: DOOR.w, height: DOOR.h }}>
              <DoorScraps />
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
