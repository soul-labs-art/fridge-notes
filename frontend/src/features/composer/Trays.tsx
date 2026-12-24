import { type PointerEvent, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import type { Catalog } from '../../api/types'
import { useComposer } from '../../store/composer'
import { toLocal } from '../../ui/scale'
import { shapeGlyph, shapeLabelKey } from '../fridge/drawing'
import { stickerName, stickerSource } from '../fridge/stickerLabels'
import { overCanvas } from './canvas'
import type { Point } from './draft'

const DRAG_PX = 6

type Item = { kind: 'shape' | 'sticker'; id: string; name: string }
type Ghost = { item: Item; x: number; y: number }

function Artwork({ item }: { item: Item }) {
  if (item.kind === 'sticker') return <img src={stickerSource(item.id)} alt="" draggable={false} />
  const glyph = shapeGlyph(item.id)
  if (!glyph) return null
  return (
    <svg viewBox={`0 0 ${glyph.viewBox} ${glyph.viewBox}`} aria-hidden="true" focusable="false">
      <path d={glyph.path} fill="none" stroke="currentColor" strokeWidth={glyph.viewBox === 24 ? 2 : 3.4} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function ShapeTray({ catalog, close }: { catalog: Catalog; close: () => void }) {
  const { t } = useTranslation()
  return <Tray items={catalog.shapes.map((id) => ({ kind: 'shape', id, name: t(`shapes.${shapeLabelKey(id)}`, { defaultValue: id }) }))} catalog={catalog} close={close} />
}

export function StickerTray({ catalog, close }: { catalog: Catalog; close: () => void }) {
  const { t, i18n } = useTranslation()
  const [active, setActive] = useState<string>()
  const groups = catalog.sticker_groups ?? []
  const group = groups.find(({ key }) => key === active) ?? groups[0]

  return (
    <>
      {groups.length > 0 && (
        <div className="tray-groups" role="group" aria-label={t('composer.stickers')}>
          {groups.map(({ key }) => (
            <button type="button" key={key} aria-pressed={group?.key === key} onClick={() => setActive(key)}>
              {t(`sticker.groups.${key}`)}
            </button>
          ))}
        </div>
      )}
      <Tray key={group?.key} items={(group?.stickers ?? catalog.stickers).map((id) => ({
        kind: 'sticker', id, name: t(`stickers.${id}`, { defaultValue: stickerName(id, i18n.language) ?? t('sticker.fallback', { code: id }) }),
      }))} catalog={catalog} close={close} />
    </>
  )
}

function Tray({ items, catalog, close }: { items: Item[]; catalog: Catalog; close: () => void }) {
  const kind = items[0]?.kind
  const full = useComposer((s) => kind === 'shape' ? s.shapes.length >= catalog.limits.strokes_max : s.stickers.length >= catalog.limits.stickers_max)
  const press = useRef<{ handled: boolean } | null>(null)
  const [ghost, setGhost] = useState<Ghost | null>(null)

  const add = (item: Item, point: Point) => {
    const state = useComposer.getState()
    const inserted = item.kind === 'shape'
      ? state.addShape(item.id, point, catalog.limits)
      : state.addSticker(item.id, point, catalog.limits)
    if (inserted) close()
  }

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>, item: Item) => {
    if (event.button > 0 || full) return
    const origin = { x: event.clientX, y: event.clientY, pointer: event.pointerId, handled: false }
    press.current = origin
    const isDrag = (e: globalThis.PointerEvent) => Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > DRAG_PX
    const move = (e: globalThis.PointerEvent) => {
      if (e.pointerId === origin.pointer && (origin.handled || isDrag(e))) {
        origin.handled = true
        setGhost({ item, x: e.clientX, y: e.clientY })
      }
    }
    const end = (e: globalThis.PointerEvent) => {
      if (e.pointerId !== origin.pointer) return
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', end)
      document.removeEventListener('pointercancel', end)
      setGhost(null)
      origin.handled ||= isDrag(e)
      const point = e.type === 'pointerup' && origin.handled ? overCanvas(e.clientX, e.clientY) : null
      if (point) add(item, point)
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', end)
    document.addEventListener('pointercancel', end)
  }

  return (
    <div className={`tray tray--${kind === 'shape' ? 'shapes' : 'stickers'}`}>
      {items.map((item) => (
        <button key={item.id} type="button" className="tray__item" aria-label={item.name} data-tip={item.name} aria-disabled={full}
          onPointerDown={(event) => onPointerDown(event, item)}
          onClick={(event) => {
            const handled = press.current?.handled && event.detail !== 0
            press.current = null
            if (!handled && !full) add(item, [0.5, 0.5])
          }}
        >
          <Artwork item={item} />
        </button>
      ))}
      {ghost && createPortal(
        <span className="tray__ghost" aria-hidden="true" style={{ left: toLocal(ghost.x), top: toLocal(ghost.y) }}><Artwork item={ghost.item} /></span>,
        document.body,
      )}
    </div>
  )
}
