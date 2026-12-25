import { type FocusEvent, type RefObject, useLayoutEffect, useState } from 'react'
import { create } from 'zustand'

import { useFridgeView } from '../../store/fridgeView'
import { hoverScale } from './view'

const useTappedNote = create<string | null>(() => null)

/** Reveals the tapped note, or none. A touch on the fridge does not move the focus, so the note left behind lets go of it. */
export function tapFridgeNote(id: string | null) {
  const { activeElement } = document
  const focused = activeElement?.closest<HTMLElement>('[data-tap-note]')
  if (focused && focused.dataset.tapNote !== id && activeElement instanceof HTMLElement) activeElement.blur()
  useTappedNote.setState(id, true)
}

/**
 * Whether a note shows its actions (L35): never at rest; on mouse hover, on keyboard focus on or inside the note, or
 * after a touch tap, which stays until the next tap elsewhere. Pure view state: nothing about the note changes.
 */
export function useReveal(root: RefObject<HTMLElement | null>, id: string | null) {
  const [hover, setHover] = useState(false)
  const [focused, setFocused] = useState(false)
  const tapped = useTappedNote((current) => id !== null && current === id)
  const revealed = id !== null && (hover || focused || tapped)
  useLayoutEffect(() => {
    const note = root.current
    if (!revealed || !note) return
    const scaleNote = (zoom: number) => note.style.setProperty('--hs', hoverScale(zoom).toFixed(2))
    scaleNote(useFridgeView.getState().zoom)
    const unsubscribe = useFridgeView.subscribe(({ zoom }, previous) => {
      if (zoom !== previous.zoom) scaleNote(zoom)
    })
    return () => {
      unsubscribe()
      note.style.removeProperty('--hs')
    }
  }, [revealed, root])

  return {
    revealed,
    handlers: {
      onMouseEnter: () => {
        if (!window.matchMedia('(hover: none) and (pointer: coarse)').matches) setHover(true)
      },
      onMouseLeave: () => setHover(false),
      onFocus: () => setFocused(true),
      onBlur: (event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
      },
    },
  }
}
