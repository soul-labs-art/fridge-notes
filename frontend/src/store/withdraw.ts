import { create } from 'zustand'

import type { ApiError } from '../api/client'

type WithdrawTarget = { id: string; returnTo: HTMLElement | null }

interface WithdrawState {
  /** The note the open confirm is about, and the element to give focus back to. */
  target: WithdrawTarget | null
  sending: boolean
  error: ApiError | null
  /** What a screen reader hears once a note was withdrawn; the confirm that held the focus is already gone. */
  notice: boolean

  ask: (id: string, returnTo: HTMLElement | null) => void
  cancel: () => void
  setSending: (sending: boolean) => void
  fail: (target: WithdrawTarget, error: ApiError) => void
  done: (target: WithdrawTarget) => void
}

export const useWithdraw = create<WithdrawState>((set) => ({
  target: null,
  sending: false,
  error: null,
  notice: false,

  ask: (id, returnTo) => set({ target: { id, returnTo }, error: null, sending: false, notice: false }),
  cancel: () => set({ target: null, error: null, sending: false }),
  setSending: (sending) => set({ sending }),
  fail: (target, error) => set((s) => s.target === target ? { error, sending: false } : s),
  done: (target) => set((s) => s.target === target ? { target: null, error: null, sending: false, notice: true } : s),
}))
