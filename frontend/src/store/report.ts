import { create } from 'zustand'

import type { ApiError } from '../api/client'

type ReportTarget = { id: string; returnTo: HTMLElement | null }

interface ReportState {
  /** The note the open confirm is about, and the element to give focus back to. */
  target: ReportTarget | null
  sending: boolean
  error: ApiError | null
  /** Notes this visitor has reported (the server counts one report per visitor and note). */
  reported: string[]
  /** What a screen reader hears once a report went through. */
  notice: 'registered' | 'removed' | null

  ask: (id: string, returnTo: HTMLElement | null) => void
  cancel: () => void
  setSending: (sending: boolean) => void
  fail: (target: ReportTarget, error: ApiError) => void
  done: (target: ReportTarget, hidden: boolean) => void
}

export const useReport = create<ReportState>((set) => ({
  target: null,
  sending: false,
  error: null,
  reported: [],
  notice: null,

  ask: (id, returnTo) => set({ target: { id, returnTo }, error: null, sending: false, notice: null }),
  cancel: () => set({ target: null, error: null, sending: false }),
  setSending: (sending) => set({ sending }),
  fail: (target, error) => set((s) => s.target === target ? { error, sending: false } : s),
  done: (target, hidden) => set((s) => {
    const reported = s.reported.includes(target.id) ? s.reported : [...s.reported, target.id]
    return s.target === target
      ? { target: null, error: null, sending: false, reported, notice: hidden ? 'removed' : 'registered' }
      : { reported }
  }),
}))
