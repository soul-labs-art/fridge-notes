import type { QueryClient } from '@tanstack/react-query'

import { ApiError, deleteNote } from '../../api/client'
import { FRIDGE_SLUG } from '../../api/queries'
import { removeNow, retireWithdrawn } from '../../realtime/notes'
import { ownNoteKey } from '../../store/ownNotes'
import { useWithdraw } from '../../store/withdraw'

/**
 * Withdraws the note the visitor confirmed, with the key this browser kept when it pinned it. On success the note
 * falls off the live fridge and is gone from every other view at once. A note the server no longer has
 * (`note_not_found`) is removed without starting a fall.
 * Any other failure keeps the confirm open to retry, and the note and its key as they were.
 */
export async function withdrawNote(queryClient: QueryClient) {
  const { target, sending, setSending, done, fail } = useWithdraw.getState()
  if (!target || sending) return
  const key = ownNoteKey(target.id)
  // Without its key this browser cannot withdraw the note, and the server would only say so.
  if (key === null) return fail(target, new ApiError('not_your_note', 403))
  setSending(true)
  try {
    await deleteNote(FRIDGE_SLUG, target.id, key)
    retireWithdrawn(queryClient, target.id)
    // The leaving note no longer takes focus: give it to the fridge rather than the page's start.
    const asking = useWithdraw.getState().target === target
    done(target)
    if (asking) document.getElementById('fridge')?.focus({ preventScroll: true })
  } catch (error) {
    const failure = error instanceof ApiError ? error : new ApiError('unknown', 0)
    if (failure.code === 'note_not_found') removeNow(queryClient, target.id)
    fail(target, failure)
  }
}
