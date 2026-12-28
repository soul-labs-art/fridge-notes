import { type CSSProperties, useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { cursorIdentity } from '../../realtime/cursorIdentity'
import { useRealtime } from '../../store/realtime'
import { useFridgeView } from '../../store/fridgeView'

const SWEEP_MS = 250
const pct = (v: number) => `${Math.round(v * 10000) / 100}%`

/** Other visitors' pointers as soft ghosts in fridge space. Decorative: hidden from assistive technology. */
export function GhostCursors() {
  const { i18n } = useTranslation()
  const cursors = useRealtime((s) => s.cursors)
  const visible = useRealtime((s) => s.showCursors)
  const any = Object.keys(cursors).length > 0
  const layer = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const element = layer.current
    if (!visible || !element) return
    const scaleCursors = (zoom: number) => element.style.setProperty('--inv', (1 / zoom).toFixed(3))
    scaleCursors(useFridgeView.getState().zoom)
    return useFridgeView.subscribe(({ zoom }, previous) => {
      if (zoom !== previous.zoom) scaleCursors(zoom)
    })
  }, [visible])

  // A cursor nobody has updated for ~3 s belongs to someone who left or went still.
  useEffect(() => {
    if (!any) return
    const timer = setInterval(() => useRealtime.getState().sweepCursors(performance.now()), SWEEP_MS)
    return () => clearInterval(timer)
  }, [any])

  if (!visible) return null

  return (
    <div className="ghosts" aria-hidden="true" ref={layer}>
      {Object.entries(cursors).map(([id, ghost]) => {
        const { name, hue } = cursorIdentity(id, i18n.language)
        return (
          <div
            key={id}
            className="cursor-icon ghost"
            data-ghost={id}
            data-left={ghost.x > 0.7 || undefined}
            data-above={ghost.y > 0.9 || undefined}
            style={{ left: pct(ghost.x), top: pct(ghost.y), '--hue': hue } as CSSProperties}
          >
            <span>{name}</span>
          </div>
        )
      })}
    </div>
  )
}
