import { takeEarly } from './earlyFetch'
import type { Calendar, Catalog, Fridge, NoteIn, NoteStamps, NotesResponse, PinnedNote, Stamp, Visitors } from './types'

/** A server error envelope or a failure detected by the client. */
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

/** `headers` adds to the usual ones; `empty` is for an answer that is a bare 204. */
interface Extra {
  headers?: Record<string, string>
  empty?: boolean
}

async function request<T>(path: string, method?: 'POST' | 'PUT' | 'DELETE', body?: unknown, extra: Extra = {}): Promise<T> {
  // index.html starts the first reads of the page itself: a plain read of the same address takes that one instead.
  const early = method === undefined && !extra.headers ? takeEarly(path) : undefined
  const signal = early?.signal ?? AbortSignal.timeout(15_000)
  let response: Response
  try {
    response = await (early?.response ?? fetch(path, {
      method,
      signal,
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...extra.headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }))
  } catch {
    throw new ApiError(signal.aborted ? 'timeout' : 'network', 0)
  }
  if (!response.ok) throw await errorFrom(response)
  if (extra.empty && response.status === 204) return undefined as T
  let data: unknown
  try {
    data = await response.json()
  } catch {
    throw new ApiError(signal.aborted ? 'timeout' : 'invalid_response', 502)
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ApiError('invalid_response', 502)
  return data as T
}

const get = <T>(path: string) => request<T>(path)
const write = <T>(method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, extra?: Extra) =>
  request<T>(path, method, body, extra)

export const getFridge = (slug: string) => get<Fridge>(`/api/fridges/${encodeURIComponent(slug)}`)

/** The fridge now, or as it was at `at` (an ISO instant with a zone) when given. */
export const getNotes = (slug: string, at?: string) =>
  get<NotesResponse>(`/api/fridges/${encodeURIComponent(slug)}/notes${at ? `?at=${encodeURIComponent(at)}` : ''}`)

/** The days of a month (YYYY-MM) up to today, in the given IANA zone (UTC if omitted). */
export const getCalendar = (slug: string, month: string, tz?: string) => {
  const query = new URLSearchParams({ month })
  if (tz) query.set('tz', tz)
  return get<Calendar>(`/api/fridges/${encodeURIComponent(slug)}/calendar?${query}`)
}

/** The lifetime visit count, optionally through an exact instant. The response date uses `tz` or UTC. */
export const getVisitors = (slug: string, at?: string, tz?: string) => {
  const query = new URLSearchParams()
  if (at) query.set('at', at)
  if (tz) query.set('tz', tz)
  return get<Visitors>(`/api/fridges/${encodeURIComponent(slug)}/visitors${query.size ? `?${query}` : ''}`)
}

export const getCatalog = () => get<Catalog>('/api/catalog')

export const getShareInstant = () => get<{ at: string }>('/api/fridges/global/share/instant')

export const getShareView = (slug: string, query: URLSearchParams) =>
  get<NotesResponse>(`/api/fridges/${encodeURIComponent(slug)}/share/view?${query}`)

/** The answer to a pin carries `withdraw_key` once: the caller keeps it apart from the note and never sends it again but to `deleteNote`. */
export const postNote = (slug: string, note: NoteIn) =>
  write<PinnedNote>('POST', `/api/fridges/${encodeURIComponent(slug)}/notes`, note)

/** Withdraws a note this browser pinned. The key proves it and travels only in this header, never in the address or a body. */
export const deleteNote = (slug: string, noteId: string, withdrawKey: string) =>
  write<void>('DELETE', `/api/fridges/${encodeURIComponent(slug)}/notes/${encodeURIComponent(noteId)}`, undefined, {
    headers: { 'X-Withdraw-Key': withdrawKey },
    empty: true,
  })

/** `hidden` is true when this report brought the note to the threshold and took it off the fridge. */
export const postReport = (slug: string, noteId: string) =>
  write<{ hidden: boolean }>('POST', `/api/fridges/${encodeURIComponent(slug)}/notes/${encodeURIComponent(noteId)}/reports`)

/** Places or replaces the visitor's stamp, or removes it when passed null. */
export const setNoteStamp = (slug: string, noteId: string, stamp: Stamp | null) =>
  write<NoteStamps>(
    stamp ? 'PUT' : 'DELETE',
    `/api/fridges/${encodeURIComponent(slug)}/notes/${encodeURIComponent(noteId)}/stamp`,
    stamp ?? undefined,
  )
