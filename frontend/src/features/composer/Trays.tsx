import { type PointerEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { Catalog } from '../../api/types'
import { useComposer } from '../../store/composer'
import { shapePath } from '../fridge/drawing'
import { overCanvas } from './canvas'

/** Presses closer than this to where they started are clicks; further, a drag. */
const DRAG_PX = 6

export function ShapeTray({ shapes, close }: { shapes: string[]; close: () => void }) {
  const { t } = useTranslation()
  const armed = useComposer((s) => s.tool === 'stamp' && s.stampShape)
  return (
    <div className="tray tray--shapes">
      {shapes.map((shape) => {
        const name = t(`shapes.${shape}`, { defaultValue: shape })
        return (
          <button
            key={shape}
            type="button"
            className="tray__item"
            aria-label={name}
            aria-pressed={armed === shape}
            onClick={() => {
              useComposer.getState().setStampShape(shape)
              close()
            }}
          >
            <svg viewBox="-1.1 -1.1 2.2 2.2" aria-hidden="true" focusable="false">
              <path d={shapePath(shape) ?? ''} fill="none" stroke="currentColor" strokeWidth="0.12" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )
      })}
    </div>
  )
}

/** OpenMoji stickers: press and drag one onto the note, or click / press Enter to drop it in the middle. */
export function StickerTray({ catalog, close }: { catalog: Catalog; close: () => void }) {
  const { t } = useTranslation()
  const { limits } = catalog
  const full = useComposer((s) => s.stickers.length >= limits.stickers_max)
  const press = useRef<{ x: number; y: number; handled: boolean } | null>(null)
  const [ghost, setGhost] = useState<{ id: string; x: number; y: number } | null>(null)

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>, id: string) => {
    if (event.button > 0 || full) return
    const origin = { x: event.clientX, y: event.clientY, handled: false }
    press.current = origin
    const moved = (e: globalThis.PointerEvent) => Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > DRAG_PX
    const move = (e: globalThis.PointerEvent) => moved(e) && setGhost({ id, x: e.clientX, y: e.clientY })
    const end = (e: globalThis.PointerEvent) => {
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', end)
      document.removeEventListener('pointercancel', end)
      setGhost(null)
      const drop = e.type === 'pointerup' ? overCanvas(e.clientX, e.clientY) : null
      if (drop) {
        origin.handled = useComposer.getState().addSticker(id, drop, limits)
        close()
      } else if (moved(e)) {
        origin.handled = true // a drag that missed the note: not a click either
      }
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', end)
    document.addEventListener('pointercancel', end)
  }

  const onClick = (id: string) => {
    const handled = press.current?.handled
    press.current = null
    if (handled || full) return
    useComposer.getState().addSticker(id, [0.5, 0.5], limits)
    close()
  }

  return (
    <div className="tray tray--stickers">
      {catalog.stickers.map((id) => (
        <button
          key={id}
          type="button"
          className="tray__item"
          aria-label={t(`stickers.${id}`, { defaultValue: t('sticker.fallback', { code: id }) })}
          aria-disabled={full}
          onPointerDown={(event) => onPointerDown(event, id)}
          onClick={() => onClick(id)}
        >
          <img src={`/stickers/${id}.svg`} alt="" draggable={false} />
        </button>
      ))}
      {ghost && <img className="tray__ghost" src={`/stickers/${ghost.id}.svg`} alt="" aria-hidden="true" style={{ left: ghost.x, top: ghost.y }} />}
    </div>
  )
}
