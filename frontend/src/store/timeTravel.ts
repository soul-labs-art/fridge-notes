import { create } from 'zustand'

import { endOfDay, localDateKey, parseAt, todayKey, weekEnd } from '../features/travel/dates'

/** What the page shows: today's live fridge (`at` null) or the fridge as it was at an instant (L22, S17). */
interface TimeTravelState {
  /** ISO instant (UTC) of the past view, or null for the live fridge. */
  at: string | null
  /** Whether the instant stands for a whole day or the end of a week (only the banner's wording differs). */
  kind: 'day' | 'week'
  /** The date/time window is open. */
  open: boolean
  returnedToToday: boolean

  /** One click on a day: the end of that local day. Today is the live fridge. */
  goToDay: (date: string) => void
  /** One click on a week: the end of that week. A week that has not ended is the live fridge. */
  goToWeek: (dateInWeek: string) => void
  /** Sets the view from an instant already checked (the address bar, history). */
  setAt: (at: string | null) => void
  backToToday: () => void
  setOpen: (open: boolean) => void
  /** Reads `?at=` from an address: the way a link opens a past view. */
  hydrate: (search: string) => void
}

const live = { at: null, kind: 'day' } as const

export const useTimeTravel = create<TimeTravelState>((set) => ({
  ...live,
  open: false,
  returnedToToday: false,

  goToDay: (date) => set(date >= todayKey() ? live : { at: endOfDay(date), kind: 'day' }),
  goToWeek: (date) => {
    const end = weekEnd(date)
    set(end >= todayKey() ? live : { at: endOfDay(end), kind: 'week' })
  },
  setAt: (at) => set(at ? { at, kind: 'day' } : live),
  backToToday: () => set({ ...live, returnedToToday: true }),
  setOpen: (open) => set({ open }),
  hydrate: (search) => {
    const at = parseAt(new URLSearchParams(search).get('at'), Date.now())
    set(at ? { at, kind: 'day' } : live)
  },
}))

/** The local date a past view is about (null when live). */
export const dateOfAt = (at: string | null) => (at ? localDateKey(Date.parse(at)) : null)
