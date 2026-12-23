import { type CSSProperties, useEffect } from 'react'

import { useRealtime } from '../../store/realtime'

const SWEEP_MS = 250
const pct = (v: number) => `${Math.round(v * 10000) / 100}%`

/** A hue from the cursor's id, so each visitor keeps one colour while they are here. */
function hue(id: string): number {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

/** Other visitors' pointers as soft ghosts in fridge space. Decorative: hidden from assistive technology. */
export function GhostCursors() {
  const cursors = useRealtime((s) => s.cursors)
  const any = Object.keys(cursors).length > 0

  // A cursor nobody has updated for ~3 s belongs to someone who left or went still.
  useEffect(() => {
    if (!any) return
    const timer = setInterval(() => useRealtime.getState().sweepCursors(performance.now()), SWEEP_MS)
    return () => clearInterval(timer)
  }, [any])

  return (
    <div className="ghosts" aria-hidden="true">
      {Object.entries(cursors).map(([id, ghost]) => (
        <i
          key={id}
          className="ghost"
          data-ghost={id}
          style={{ left: pct(ghost.x), top: pct(ghost.y), '--hue': hue(id) } as CSSProperties}
        />
      ))}
    </div>
  )
}
