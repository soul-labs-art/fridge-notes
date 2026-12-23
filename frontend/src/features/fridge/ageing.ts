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

/** Ink and drawing fade slowly at first and fast near the end; hovering restores them. */
export function fadeOf(life: number): number {
  return 0.9 * life ** 3
}

export type AgeUnit = 'now' | 'minutes' | 'hours' | 'days'

export function ageLabel(note: Note, now: number): { unit: AgeUnit; n: number } {
  const minutes = Math.floor(Math.max(0, now - Date.parse(note.created_at)) / 60_000)
  if (minutes < 1) return { unit: 'now', n: 0 }
  if (minutes < 60) return { unit: 'minutes', n: minutes }
  if (minutes < 24 * 60) return { unit: 'hours', n: Math.floor(minutes / 60) }
  return { unit: 'days', n: Math.floor(minutes / (24 * 60)) }
}
