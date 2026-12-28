import type { QueryClient } from '@tanstack/react-query'

import { fridgeKey, notesKey } from '../api/queries'
import type { Fridge, Note, NoteStamps, NotesResponse } from '../api/types'
import { forgetOwnNote } from '../store/ownNotes'
import { useRealtime } from '../store/realtime'
import type { ServerMessage } from './messages'

/** Length of the exit animations (see `.note--fall` and `.note--fade`). */
export const FALL_MS = 1200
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

/** A note the server took off the fridge: it leaves, and the capacity count goes down once. */
export function retire(qc: QueryClient, id: string, kind: 'fall' | 'fade') {
  if (leave(qc, id, kind)) countVisible(qc, -1)
}

type NoteEvent = Extract<ServerMessage, { type: `note.${string}` }>

/** Events that arrived while the notes were being read, waiting for that read to end. */
const queued: NoteEvent[] = []
let unwatch: (() => void) | null = null
const QUEUE_MAX = 1000
/** An event was dropped because the queue was full: the notes must be read again once the read ends. */
let overflowed = false

/** The page is going away: forget every exit in progress and every event still waiting. */
export function clearLeaving() {
  exits.forEach(clearTimeout)
  exits.clear()
  unwatch?.()
  unwatch = null
  queued.length = 0
  overflowed = false
}

function upsert(qc: QueryClient, note: Note) {
  if (hasNote(qc, note.id)) return
  qc.setQueryData<NotesResponse>(notesKey, (old) => old && { ...old, notes: [...old.notes, note] })
  countVisible(qc, 1)
}

/** Once the read in flight has ended, applies what arrived meanwhile, in order, on top of its result. */
function applyWhenIdle(qc: QueryClient) {
  if (unwatch) return
  const stop = qc.getQueryCache().subscribe((event) => {
    const { query } = event
    if (event.type !== 'updated' || query.queryKey[0] !== notesKey[0] || query.queryKey[1] !== notesKey[1]) return
    if (query.state.fetchStatus !== 'idle') return
    stop()
    unwatch = null
    // Idempotent on purpose: the result may or may not already hold what an event says.
    queued.splice(0).forEach((message) => applyNoteEvent(qc, message))
    if (overflowed) {
      overflowed = false
      void qc.invalidateQueries({ queryKey: notesKey })
    }
  })
  unwatch = stop
}

/**
 * Applies a note event to the cache. While the notes are being read (the answer may predate the event) it waits for
 * the read to end and applies it on top, so a burst of events costs no extra read and never blanks the fridge.
 */
export function applyNoteEvent(qc: QueryClient, message: NoteEvent) {
  if (message.type === 'note.fallen') forgetOwnNote(message.id)
  if (message.type === 'note.hidden' || message.type === 'note.withdrawn') purgeRemovedNote(qc, message.id)
  if (qc.isFetching({ queryKey: notesKey }) > 0) {
    if (queued.length >= QUEUE_MAX) {
      queued.shift()
      overflowed = true
    }
    queued.push(message)
    applyWhenIdle(qc)
    return
  }
  // Not loaded and not loading (a memory is on screen): the next read of the live fridge will be current anyway.
  if (!readNotes(qc)) return
  if (message.type === 'note.pinned') return upsert(qc, message.note)
  if (message.type === 'note.stamps') {
    // The public five cannot tell us whether a private mark was displaced, replaced or removed in another tab.
    updateNoteStamps(qc, message.id, { stamps: message.stamps, my_stamp: null })
    // Let any queued events finish replaying before starting one fresh, visitor-specific live read.
    queueMicrotask(() => void qc.invalidateQueries({ queryKey: notesKey, exact: true }, { cancelRefetch: false }))
    return
  }
  retire(qc, message.id, message.type === 'note.hidden' ? 'fade' : 'fall')
}

/** Updates the displayed marks of one live note; only HTTP answers supply a visitor's own mark. */
export function updateNoteStamps(qc: QueryClient, id: string, marks: NoteStamps) {
  qc.setQueryData<NotesResponse>(notesKey, (old) => old && {
    ...old,
    notes: old.notes.map((note) => note.id === id ? { ...note, ...marks } : note),
  })
}

/**
 * A note that is gone for good (hidden by moderation or withdrawn by its owner) leaves the memories too, and what the
 * calendar counted on its day. What is cached is read again, and a read still in flight is dropped first: it may
 * predate the event and would bring the note back. A share picture is never fetched by itself (its query is disabled),
 * so it is reset, not refreshed: a dialog that is open drops the picture it had prepared.
 */
function purgeRemovedNote(qc: QueryClient, id: string) {
  forgetOwnNote(id)
  for (const root of ['notes-at', 'share-view']) {
    qc.setQueriesData<NotesResponse>({ queryKey: [root] }, (old) => old && {
      ...old,
      notes: old.notes.filter((note) => note.id !== id),
    })
  }
  for (const queryKey of [['notes-at'], ['calendar'], ['share-view']]) {
    void qc.cancelQueries({ queryKey }).then(() => qc.invalidateQueries({ queryKey }))
  }
  void qc.cancelQueries({ queryKey: ['share-png'] }).then(() => qc.resetQueries({ queryKey: ['share-png'] }))
}

/** On DELETE success, purge non-live views and start the same fall as `note.withdrawn` without waiting for the feed. */
export function retireWithdrawn(qc: QueryClient, id: string) {
  purgeRemovedNote(qc, id)
  retire(qc, id, 'fall')
}

/** The server already had no such note: drop it from every view without starting an exit. */
export function removeNow(qc: QueryClient, id: string) {
  const leaving = useRealtime.getState().leaving[id]
  clearTimeout(exits.get(id))
  exits.delete(id)
  useRealtime.getState().endLeaving(id)
  if (hasNote(qc, id)) {
    qc.setQueryData<NotesResponse>(notesKey, (old) => old && { ...old, notes: old.notes.filter((n) => n.id !== id) })
    // A note already leaving was counted when it started to.
    if (!leaving) countVisible(qc, -1)
  }
  purgeRemovedNote(qc, id)
}
