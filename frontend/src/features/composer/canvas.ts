import type { Point } from './draft'

export const CANVAS_ID = 'note-canvas'

/** Pointer position as a fraction of the note canvas (not clamped), or null when the canvas is not on screen. */
export function onCanvas(clientX: number, clientY: number): Point | null {
  const box = document.getElementById(CANVAS_ID)?.getBoundingClientRect()
  if (!box || !(box.width > 0) || !(box.height > 0)) return null
  return [(clientX - box.left) / box.width, (clientY - box.top) / box.height]
}

/** Same, but only when the pointer is over the canvas. */
export function overCanvas(clientX: number, clientY: number): Point | null {
  const p = onCanvas(clientX, clientY)
  return p && p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1 ? p : null
}

/** Keeps the pointer on `el` until it lifts; a pointer that already ended makes the browser throw, which is harmless here. */
export function capture(el: Element, pointerId: number) {
  try {
    el.setPointerCapture?.(pointerId)
  } catch {
    // The pointer is gone: there is nothing left to capture.
  }
}
