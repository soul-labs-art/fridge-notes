import type { QueryClient } from '@tanstack/react-query'

import { fridgeKey, notesKey } from '../api/queries'
import type { Fridge, Note, NotesResponse } from '../api/types'
import { useRealtime } from '../store/realtime'
import type { ServerMessage } from './messages'

/** Length of the exit animations (see `.note--fall` and `.note--fade`). */
export const FALL_MS = 900
export const FADE_MS = 500
/** A note leaves the screen this long after its animation should have ended, even if no end event ever comes. */
const SLACK_MS = 400

/** Safety timers of the notes that are leaving, by id. */
const exits = new Map<string, ReturnType<typeof setTimeout>>()

const reducedMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

const readNotes = (qc: QueryClient) => qc.getQueryData<NotesResponse>(notesKey)
const hasNote = (qc: QueryClient, id: string) => readNotes(qc)?.notes.some((n) => n.id === id) ?? false

function countVisible(qc: QueryClient, change: number) {
  qc.setQueryData<Fridge>(fridgeKey, (old) => old && { ...old, visible_count: Math.max(0, old.visible_count + change) })
}

/**
 * Starts a note's exit: it plays `fall` (or `fade` for a visitor who prefers reduced motion) and is removed when the
 * animation ends. Does nothing for a note this client does not show or one already leaving.
 */
export function leave(qc: QueryClient, id: string, kind: 'fall' | 'fade'): boolean {
  const realtime = useRealtime.getState()
  if (realtime.leaving[id] || !hasNote(qc, id)) return false
  const how = reducedMotion() ? 'fade' : kind
  realtime.startLeaving(id, how)
  exits.set(
    id,
    setTimeout(() => finishLeaving(qc, id), (how === 'fall' ? FALL_MS : FADE_MS) + SLACK_MS),
  )
  return true
}

/** Takes a leaving note out of the cache. Called when its animation ends, or by the safety timer. */
export function finishLeaving(qc: QueryClient, id: string) {
  clearTimeout(exits.get(id))
  exits.delete(id)
  if (!useRealtime.getState().endLeaving(id)) return
  qc.setQueryData<NotesResponse>(notesKey, (old) => old && { ...old, notes: old.notes.filter((n) => n.id !== id) })
}

/** A note the server took off the fridge (fallen or hidden): it leaves, and the capacity count goes down once. */
export function retire(qc: QueryClient, id: string, kind: 'fall' | 'fade') {
  if (leave(qc, id, kind)) countVisible(qc, -1)
}

/** The page is going away: forget every exit in progress. */
export function clearLeaving() {
  exits.forEach(clearTimeout)
  exits.clear()
}

function upsert(qc: QueryClient, note: Note) {
  if (hasNote(qc, note.id)) return
  qc.setQueryData<NotesResponse>(notesKey, (old) => old && { ...old, notes: [...old.notes, note] })
  countVisible(qc, 1)
}

/**
 * Applies a note event to the cache. If the notes are not loaded yet, or are being read right now (the answer may
 * predate the event), they are read again instead: the server's list always wins over a guess.
 */
export function applyNoteEvent(qc: QueryClient, message: Extract<ServerMessage, { type: `note.${string}` }>) {
  if (!readNotes(qc) || qc.isFetching({ queryKey: notesKey }) > 0) {
    // A read already under way may predate this event, and one with no data yet cannot be restarted in place:
    // cancel it, then read again.
    void qc.cancelQueries({ queryKey: notesKey }).then(() => qc.invalidateQueries({ queryKey: notesKey }))
    void qc.invalidateQueries({ queryKey: fridgeKey })
    return
  }
  if (message.type === 'note.pinned') return upsert(qc, message.note)
  retire(qc, message.id, message.type === 'note.fallen' ? 'fall' : 'fade')
}
