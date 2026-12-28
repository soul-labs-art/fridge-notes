import type { QueryClient } from '@tanstack/react-query'

import { ApiError, postNote } from '../../api/client'
import { FRIDGE_SLUG, fridgeKey, notesKey } from '../../api/queries'
import type { NotesResponse } from '../../api/types'
import { useComposer } from '../../store/composer'
import { useFridgeView } from '../../store/fridgeView'
import { rememberOwnNote } from '../../store/ownNotes'
import { PAPER_SHAPES } from '../fridge/paperShapes'
import { noteHalfSize } from '../fridge/geometry'
import { DOOR } from '../fridge/view'
import { buildNoteIn } from './draft'

/** Pans the least needed so the note being placed stays on screen after a keyboard or button move. */
function revealNote() {
  const { door, paperShape } = useComposer.getState()
  const half = noteHalfSize(Object.hasOwn(PAPER_SHAPES, paperShape))
  const cx = DOOR.x + door.x * DOOR.w
  const cy = DOOR.y + door.y * DOOR.h
  useFridgeView.getState().reveal({ left: cx - half.w, right: cx + half.w, top: cy - half.h, bottom: cy + half.h })
}

export function nudgeNote(dx: number, dy: number) {
  useComposer.getState().nudgeDoor(dx, dy)
  revealNote()
}

export function turnNote(degrees: number, max: number) {
  useComposer.getState().turnDoor(degrees, max)
}

/** Leaves placement for the composer; the draft is untouched. Not while the note is on its way. */
export function backToComposer() {
  const { phase, submitting, cancelPlacing } = useComposer.getState()
  if (phase !== 'placing' || submitting) return
  cancelPlacing()
  requestAnimationFrame(() => document.getElementById('composer')?.focus({ preventScroll: true }))
}

/**
 * Posts the draft at its door position. One request at a time, and none while a rate limit counts down;
 * every failure keeps the draft, a success puts the note on the fridge and starts a clean composer.
 */
export async function pinNote(queryClient: QueryClient) {
  const start = useComposer.getState()
  if (start.phase !== 'placing' || start.submitting || start.retryIn > 0) return
  start.setSubmitting(true)
  try {
    // The withdrawal key is said once: it goes to this browser's storage and nowhere else, not into the cache.
    const { withdraw_key: withdrawKey, ...note } = await postNote(FRIDGE_SLUG, buildNoteIn(start, start.door))
    if (typeof withdrawKey === 'string') rememberOwnNote(note.id, withdrawKey, note.expires_at)
    queryClient.setQueryData<NotesResponse>(notesKey, (old) => old && { ...old, notes: [...old.notes.filter((n) => n.id !== note.id), note] })
    void queryClient.invalidateQueries({ queryKey: fridgeKey })
    useComposer.getState().done()
  } catch (error) {
    const failure = error instanceof ApiError ? error : new ApiError('unknown', 0)
    if (failure.code === 'timeout') {
      void queryClient.invalidateQueries({ queryKey: notesKey })
      useComposer.getState().fail(new ApiError('pin_unconfirmed', failure.status))
    } else {
      useComposer.getState().fail(failure)
    }
  } finally {
    useComposer.getState().setSubmitting(false)
  }
}
