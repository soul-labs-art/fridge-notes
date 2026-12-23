import type { QueryClient } from '@tanstack/react-query'

import { ApiError, postReport } from '../../api/client'
import { FRIDGE_SLUG } from '../../api/queries'
import { retire } from '../../realtime/notes'
import { useReport } from '../../store/report'

/**
 * Sends the report the visitor confirmed. A note the server hid leaves the fridge with a fade; one it no longer
 * knows (`note_not_found`) is gone already, so it leaves too. Every other failure keeps the confirm open to retry.
 */
export async function reportNote(queryClient: QueryClient) {
  const { target, sending, setSending, done, fail } = useReport.getState()
  if (!target || sending) return
  setSending(true)
  try {
    const { hidden } = await postReport(FRIDGE_SLUG, target.id)
    if (hidden) retire(queryClient, target.id, 'fade')
    done(target.id, hidden)
  } catch (error) {
    const failure = error instanceof ApiError ? error : new ApiError('unknown', 0)
    if (failure.code === 'note_not_found') retire(queryClient, target.id, 'fade')
    fail(failure)
  } finally {
    useReport.getState().setSending(false)
  }
}
