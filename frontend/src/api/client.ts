import type { Catalog, Fridge, Note, NoteIn, NotesResponse } from './types'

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

/** Retry-After as a number of seconds; the HTTP-date form is not used by this API. */
function retryAfterHeader(response: Response): number | undefined {
  const value = response.headers.get('Retry-After')
  return value !== null && /^\d+$/.test(value.trim()) ? Number(value) : undefined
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
        typeof error.retry_after === 'number' ? error.retry_after : retryAfterHeader(response),
      )
    }
  } catch {
    // Not JSON: fall through to the generic code.
  }
  // A proxy in front of the API answers an oversized body with a bare 413, and a rate limit with a bare 429 that
  // still carries Retry-After.
  const code = response.status === 413 ? 'payload_too_large' : response.status === 429 ? 'rate_limited' : 'unknown'
  return new ApiError(code, response.status, undefined, retryAfterHeader(response))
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

/** POST with a JSON body, or with none (reports take no body). */
async function post<T>(path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(
      path,
      body === undefined
        ? { method: 'POST', headers: { Accept: 'application/json' } }
        : {
            method: 'POST',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          },
    )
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

export const postNote = (slug: string, note: NoteIn) =>
  post<Note>(`/api/fridges/${encodeURIComponent(slug)}/notes`, note)

/** `hidden` is true when this report brought the note to the threshold and took it off the fridge. */
export const postReport = (slug: string, noteId: string) =>
  post<{ hidden: boolean }>(`/api/fridges/${encodeURIComponent(slug)}/notes/${encodeURIComponent(noteId)}/reports`)
