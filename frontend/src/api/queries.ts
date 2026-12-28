import { QueryClient, useQuery } from '@tanstack/react-query'

import { browserTimeZone } from '../features/travel/dates'
import { useTimeTravel } from '../store/timeTravel'
import { ApiError, getCalendar, getCatalog, getFridge, getNotes, getVisitors } from './client'

/** The only fridge for now. */
export const FRIDGE_SLUG = 'global'

/** Client errors (4xx) are final answers; network failures and 5xx get two retries. */
export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (failures, error) =>
          failures < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
      },
    },
  })
}

export const fridgeKey = ['fridge', FRIDGE_SLUG] as const
export const notesKey = ['notes', FRIDGE_SLUG] as const
/** The fridge as it was at an instant. A different root from the live key, so a live refresh never touches it. */
export const pastNotesKey = (at: string) => ['notes-at', FRIDGE_SLUG, at] as const

export const useFridge = () => useQuery({ queryKey: fridgeKey, queryFn: () => getFridge(FRIDGE_SLUG) })

/** Keys, swatches and limits never change while the page is open: load once. */
export const useCatalog = () => useQuery({ queryKey: ['catalog'], queryFn: getCatalog, staleTime: Infinity })

/** The notes on screen: the live fridge, or the one the visitor travelled to (a past fridge does not change). */
export function useNotes() {
  const at = useTimeTravel((s) => s.at)
  return useQuery({
    queryKey: at ? pastNotesKey(at) : notesKey,
    queryFn: () => getNotes(FRIDGE_SLUG, at ?? undefined),
    staleTime: at ? 5 * 60_000 : 0,
  })
}

export function useCalendar(month: string) {
  const tz = browserTimeZone()
  return useQuery({
    queryKey: ['calendar', FRIDGE_SLUG, month, tz],
    queryFn: () => getCalendar(FRIDGE_SLUG, month, tz),
    staleTime: 30_000,
  })
}

export function useVisitors(at: string | null, enabled = true) {
  const tz = browserTimeZone()
  return useQuery({
    queryKey: ['visitors', FRIDGE_SLUG, at, tz],
    queryFn: () => getVisitors(FRIDGE_SLUG, at ?? undefined, tz),
    enabled,
  })
}
