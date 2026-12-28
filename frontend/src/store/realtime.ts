import { create } from 'zustand'

import type { GhostCursor, KitchenVisitors } from '../realtime/messages'

/** A cursor that has not been heard of for this long is gone (the server stops sending a departed visitor's). */
export const CURSOR_TTL_MS = 3000

export type Leaving = 'fall' | 'fade'
export type Fatal = 'forbidden' | 'not_found' | 'failed'

interface Ghost {
  x: number
  y: number
  /** performance.now() of the last update. */
  seen: number
}

interface RealtimeState {
  connection: 'connecting' | 'open' | 'retrying' | 'stopped'
  /** How many visitors are in the kitchen; null while disconnected or before the server says. */
  presence: number | null
  kitchen: KitchenVisitors | null
  /** The lifetime visit count, as the server last said. */
  visitors: { date: string; count: number } | null
  /** Why live updates are off for good, when a retry cannot help. */
  fatal: Fatal | null
  cursors: Record<string, Ghost>
  showCursors: boolean
  /** Notes playing their exit animation, by id. They stay on screen until it ends. */
  leaving: Record<string, Leaving>

  opened: () => void
  closed: (code: number, retrying: boolean) => void
  setPresence: (count: number, kitchen?: KitchenVisitors) => void
  setVisitors: (date: string, count: number) => void
  setCursors: (cursors: GhostCursor[], now: number) => void
  sweepCursors: (now: number) => void
  toggleCursors: () => void
  startLeaving: (id: string, kind: Leaving) => void
  endLeaving: (id: string) => boolean
  reset: () => void
}

const initial = {
  connection: 'connecting' as const,
  presence: null,
  kitchen: null,
  visitors: null,
  fatal: null,
  cursors: {},
  showCursors: false,
  leaving: {},
}

export const useRealtime = create<RealtimeState>((set, get) => ({
  ...initial,

  opened: () => set({ connection: 'open', fatal: null }),
  closed: (code, retrying) =>
    set({
      connection: retrying ? 'retrying' : 'stopped',
      fatal: retrying ? null : code === 4403 ? 'forbidden' : code === 4404 ? 'not_found' : 'failed',
      presence: null,
      kitchen: null,
      cursors: {},
    }),
  setPresence: (presence, kitchen) => set({ presence, kitchen: kitchen ?? null }),
  setVisitors: (date, count) =>
    set((state) => (state.visitors && state.visitors.count >= count ? state : { visitors: { date, count } })),
  setCursors: (cursors, now) =>
    set((s) => ({
      cursors: { ...s.cursors, ...Object.fromEntries(cursors.map((c) => [c.id, { x: c.x, y: c.y, seen: now }])) },
    })),
  sweepCursors: (now) =>
    set((s) => {
      const alive = Object.entries(s.cursors).filter(([, g]) => now - g.seen < CURSOR_TTL_MS)
      return alive.length === Object.keys(s.cursors).length ? s : { cursors: Object.fromEntries(alive) }
    }),
  toggleCursors: () => set((state) => ({ showCursors: !state.showCursors })),
  startLeaving: (id, kind) => set((s) => ({ leaving: { ...s.leaving, [id]: kind } })),
  endLeaving: (id) => {
    if (!get().leaving[id]) return false
    set((s) => {
      const { [id]: _gone, ...rest } = s.leaving
      void _gone
      return { leaving: rest }
    })
    return true
  },
  reset: () => set(initial),
}))
