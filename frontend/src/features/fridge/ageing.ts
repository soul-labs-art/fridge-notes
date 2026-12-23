import type { Note } from '../../api/types'

export function isExpired(note: Note, now: number): boolean {
  return Date.parse(note.expires_at) <= now
}

/** Share of the note's lifespan already lived, 0 (just pinned) to 1 (about to expire). */
export function lifeFraction(note: Note, now: number): number {
  const created = Date.parse(note.created_at)
  const total = Date.parse(note.expires_at) - created
  if (!(total > 0)) return 1
  return Math.min(1, Math.max(0, (now - created) / total))
}

/**
 * Ink and drawing fade a little from the first days and fast near the end, so a note that is about to expire is almost
 * blank ("se cae, ya muy desvanecida", L34). Hovering restores them. 0 to 0.95 over the life.
 */
export function fadeOf(life: number): number {
  return 0.95 * (0.35 * life + 0.65 * life ** 3)
}

/** How far the tape has lifted: slowly at first, letting go near the end. 0 to 1. */
export function peelOf(life: number): number {
  return life ** 2
}

/** Degrees a note droops as its tape or magnet loosens (the side is the note's own). 0 to 3. */
export function sagOf(life: number): number {
  return 3 * life ** 2
}

export type AgeUnit = 'now' | 'minutes' | 'hours' | 'days'

export function ageLabel(note: Note, now: number): { unit: AgeUnit; n: number } {
  const minutes = Math.floor(Math.max(0, now - Date.parse(note.created_at)) / 60_000)
  if (minutes < 1) return { unit: 'now', n: 0 }
  if (minutes < 60) return { unit: 'minutes', n: minutes }
  if (minutes < 24 * 60) return { unit: 'hours', n: Math.floor(minutes / 60) }
  return { unit: 'days', n: Math.floor(minutes / (24 * 60)) }
}
