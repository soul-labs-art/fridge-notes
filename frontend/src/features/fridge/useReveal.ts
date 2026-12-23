import { type FocusEvent, useEffect, useState } from 'react'

/**
 * Whether a note shows its actions (L35): never at rest; on mouse hover, on keyboard focus on or inside the note, or
 * after a touch tap, which stays until the next tap elsewhere. Pure view state: nothing about the note changes.
 */
export function useReveal(root: () => Element | null) {
  const [hover, setHover] = useState(false)
  const [focused, setFocused] = useState(false)
  const [tapped, setTapped] = useState(false)

  useEffect(() => {
    if (!tapped) return
    const away = (event: PointerEvent) => {
      if (!root()?.contains(event.target as Node)) setTapped(false)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [tapped, root])

  return {
    revealed: hover || focused || tapped,
    handlers: {
      onMouseEnter: () => setHover(true),
      onMouseLeave: () => setHover(false),
      onFocus: () => setFocused(true),
      onBlur: (event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false)
      },
      onPointerDown: (event: { pointerType: string }) => {
        if (event.pointerType === 'touch') setTapped(true)
      },
    },
  }
}
