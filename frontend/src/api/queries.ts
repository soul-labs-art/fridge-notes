import { QueryClient, useQuery } from '@tanstack/react-query'

import { ApiError, getCatalog, getFridge, getNotes } from './client'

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

export const useFridge = () => useQuery({ queryKey: fridgeKey, queryFn: () => getFridge(FRIDGE_SLUG) })

/** Keys, swatches and limits never change while the page is open: load once. */
export const useCatalog = () => useQuery({ queryKey: ['catalog'], queryFn: getCatalog, staleTime: Infinity })

export const useNotes = () => useQuery({ queryKey: notesKey, queryFn: () => getNotes(FRIDGE_SLUG) })
