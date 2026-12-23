import { CANVAS } from './drawing'

/** The note canvas is drawn at 360x368 and shown at this fraction of it on the door. */
export const NOTE_SCALE = 0.48
/** Height of the age strip under a square note. */
export const FOOT = 24

/** Half the width and height of a note on the door, in door px (shaped notes have no strip). */
export function noteHalfSize(shaped: boolean) {
  return { w: (CANVAS.w * NOTE_SCALE) / 2, h: (CANVAS.h * NOTE_SCALE + (shaped ? 0 : FOOT)) / 2 }
}
