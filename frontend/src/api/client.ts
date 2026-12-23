import type { Catalog, Fridge, NotesResponse } from './types'

/** Codes the server documents, plus the two the client itself can produce. */
export class ApiError extends Error {
  readonly code: string
  readonly status: number
  readonly field?: string
  readonly retryAfter?: number

  constructor(code: string, status: number, field?: string, retryAfter?: number) {
    super(code)
    this.name = 'ApiError'
    this.code = code
    this.status = status
    this.field = field
    this.retryAfter = retryAfter
  }
}

async function errorFrom(response: Response): Promise<ApiError> {
  try {
    const body: unknown = await response.json()
    const error = (body as { error?: { code?: unknown; field?: unknown; retry_after?: unknown } }).error
    if (typeof error?.code === 'string') {
      return new ApiError(
        error.code,
        response.status,
        typeof error.field === 'string' ? error.field : undefined,
        typeof error.retry_after === 'number' ? error.retry_after : undefined,
      )
    }
  } catch {
    // Not JSON: fall through to the generic code.
  }
  return new ApiError('unknown', response.status)
}

async function get<T>(path: string): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, { headers: { Accept: 'application/json' } })
  } catch {
    throw new ApiError('network', 0)
  }
  if (!response.ok) throw await errorFrom(response)
  return (await response.json()) as T
}

export const getFridge = (slug: string) => get<Fridge>(`/api/fridges/${encodeURIComponent(slug)}`)

export const getNotes = (slug: string) =>
  get<NotesResponse>(`/api/fridges/${encodeURIComponent(slug)}/notes`)

export const getCatalog = () => get<Catalog>('/api/catalog')
