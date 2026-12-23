import { type KeyboardEvent, type PointerEvent, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useFridgeView } from '../../store/fridgeView'
import { PAN_STEP, PAN_STEP_FAST, WORLD, fitZoom } from './view'

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

/**
 * A small map of the whole fridge with the part on screen outlined (L22). Press or drag on it to go there; the arrow
 * keys on the outline pan too. Shown only when zoomed in: at the fit view the whole fridge is the view.
 */
export function Minimap() {
  const { t } = useTranslation()
  const zoom = useFridgeView((s) => s.zoom)
  const tx = useFridgeView((s) => s.tx)
  const ty = useFridgeView((s) => s.ty)
  const viewport = useFridgeView((s) => s.viewport)
  const box = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)

  if (zoom <= fitZoom(viewport) + 0.001) return null

  // The part of the world on screen, clipped to the world (at some zooms the screen is wider than the fridge).
  const left = clamp(-tx / zoom, 0, WORLD.w)
  const top = clamp(-ty / zoom, 0, WORLD.h)
  const right = clamp((viewport.w - tx) / zoom, 0, WORLD.w)
  const bottom = clamp((viewport.h - ty) / zoom, 0, WORLD.h)

  const goTo = (event: PointerEvent) => {
    const rect = box.current?.getBoundingClientRect()
    if (!rect || !(rect.width > 0) || !(rect.height > 0)) return
    useFridgeView.getState().centerOn(
      clamp((event.clientX - rect.left) / rect.width, 0, 1) * WORLD.w,
      clamp((event.clientY - rect.top) / rect.height, 0, 1) * WORLD.h,
    )
  }

  const onPointerDown = (event: PointerEvent) => {
    if (event.button > 0) return
    event.stopPropagation()
    dragging.current = true
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch {
      // The pointer is gone already: nothing to capture.
    }
    goTo(event)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.shiftKey ? PAN_STEP_FAST : PAN_STEP
    // The outline moves the way the arrow points, so the fridge moves the other way (like scrolling).
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
    if (!Object.hasOwn(moves, event.key)) return
    event.preventDefault()
    useFridgeView.getState().pan(...moves[event.key])
  }

  const pct = (v: number, of: number) => `${(v / of) * 100}%`

  return (
    <div
      ref={box}
      data-minimap
      className="mm"
      role="group"
      aria-label={t('minimap.label')}
      data-tip={t('minimap.label')}
      onPointerDown={onPointerDown}
      onPointerMove={(event) => dragging.current && goTo(event)}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
    >
      <svg className="mm__map" viewBox={`0 0 ${WORLD.w} ${WORLD.h}`} aria-hidden="true" focusable="false">
        <rect x="0" y="1508" width="1090" height="60" fill="#444" />
        <rect x="50" y="12" width="990" height="1418" rx="120" fill="#f4efe2" stroke="#1a1209" strokeWidth="26" />
        <rect x="150" y="110" width="790" height="1260" rx="70" fill="none" stroke="#9aa1ab" strokeWidth="34" />
        <rect x="8" y="520" width="100" height="120" rx="24" fill="#9aa1ab" stroke="#1a1209" strokeWidth="16" />
        <rect x="130" y="1432" width="830" height="56" fill="#2c3036" />
      </svg>
      <div
        className="mmv"
        role="application"
        tabIndex={0}
        aria-label={t('minimap.visible')}
        style={{ left: pct(left, WORLD.w), top: pct(top, WORLD.h), width: pct(right - left, WORLD.w), height: pct(bottom - top, WORLD.h) }}
        onKeyDown={onKeyDown}
      />
    </div>
  )
}
