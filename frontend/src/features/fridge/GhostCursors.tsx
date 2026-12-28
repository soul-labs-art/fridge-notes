import { type CSSProperties, useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { uniqueNamesGenerator } from 'unique-names-generator'

import { useRealtime } from '../../store/realtime'
import { useFridgeView } from '../../store/fridgeView'

const SWEEP_MS = 250
const pct = (v: number) => `${Math.round(v * 10000) / 100}%`

const names = {
  es: [
    ['Nutria', 'Zorro', 'Conejo', 'Colibrí', 'Gatito', 'Panda', 'Lémur', 'Búho',
      'Foca', 'Erizo', 'Koala', 'Ajolote', 'Mapache', 'Perrito', 'Quokka', 'Pingüino'],
    ['de jazz', 'de luna', 'de miel', 'de canela', 'de nube', 'de menta', 'de fresa', 'de cacao',
      'de sol', 'de vinilo', 'de limón', 'de té', 'de blues', 'de vainilla', 'de coral', 'de lavanda'],
  ],
  en: [
    ['Otter', 'Fox', 'Bunny', 'Hummingbird', 'Kitten', 'Panda', 'Lemur', 'Owl',
      'Seal', 'Hedgehog', 'Koala', 'Axolotl', 'Raccoon', 'Puppy', 'Quokka', 'Penguin'],
    ['Jazz', 'Moon', 'Honey', 'Cinnamon', 'Cloud', 'Mint', 'Berry', 'Cocoa',
      'Sunny', 'Vinyl', 'Lemon', 'Tea', 'Blues', 'Vanilla', 'Coral', 'Lavender'],
  ],
}

function nickname(id: string, spanish: boolean) {
  const [animals, themes] = spanish ? names.es : names.en
  return uniqueNamesGenerator({ seed: id, dictionaries: spanish ? [animals, themes] : [themes, animals], separator: ' ' })
}

/** A hue from the cursor's id, so each visitor keeps one colour while they are here. */
function hue(id: string): number {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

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
      {Object.entries(cursors).map(([id, ghost]) => (
        <div
          key={id}
          className="ghost"
          data-ghost={id}
          data-left={ghost.x > 0.7 || undefined}
          data-above={ghost.y > 0.9 || undefined}
          style={{ left: pct(ghost.x), top: pct(ghost.y), '--hue': hue(id) } as CSSProperties}
        >
          <span>{nickname(id, i18n.language.startsWith('es'))}</span>
        </div>
      ))}
    </div>
  )
}
