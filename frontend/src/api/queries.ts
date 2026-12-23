import { QueryClient, useQuery } from '@tanstack/react-query'

import { ApiError, getFridge, getNotes } from './client'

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

export const useFridge = () => useQuery({ queryKey: ['fridge', FRIDGE_SLUG], queryFn: () => getFridge(FRIDGE_SLUG) })

export const useNotes = () => useQuery({ queryKey: ['notes', FRIDGE_SLUG], queryFn: () => getNotes(FRIDGE_SLUG) })
