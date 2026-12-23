import { create } from 'zustand'

import type { ApiError } from '../api/client'

interface ReportState {
  /** The note the open confirm is about, and the element to give focus back to. */
  target: { id: string; returnTo: HTMLElement | null } | null
  sending: boolean
  error: ApiError | null
  /** Notes this visitor has reported (the server counts one report per visitor and note). */
  reported: string[]
  /** What a screen reader hears once a report went through. */
  notice: 'registered' | 'removed' | null

  ask: (id: string, returnTo: HTMLElement | null) => void
  cancel: () => void
  setSending: (sending: boolean) => void
  fail: (error: ApiError) => void
  done: (id: string, hidden: boolean) => void
}

export const useReport = create<ReportState>((set) => ({
  target: null,
  sending: false,
  error: null,
  reported: [],
  notice: null,

  ask: (id, returnTo) => set({ target: { id, returnTo }, error: null, sending: false, notice: null }),
  cancel: () => set({ target: null, error: null }),
  setSending: (sending) => set({ sending }),
  fail: (error) => set({ error }),
  done: (id, hidden) =>
    set((s) => ({ target: null, error: null, reported: [...s.reported, id], notice: hidden ? 'removed' : 'registered' })),
}))
