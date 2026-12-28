import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApiError, deleteNote, getCalendar, getCatalog, getFridge, getNotes, getVisitors, postNote } from './client'
import type { EarlyRead } from './earlyFetch'
import type { NoteIn } from './types'

function stubFetch(response: Response | Error) {
  const fetchMock = vi.fn(async () => {
    if (response instanceof Error) throw response
    return response.clone()
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('api client', () => {
  it('reads the fridge, its notes and the catalog from the documented endpoints', async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }))

    await getFridge('global')
    await getNotes('global')
    await getCatalog()

    expect(fetchMock.mock.calls.map((c) => String((c as unknown[])[0]))).toEqual([
      '/api/fridges/global',
      '/api/fridges/global/notes',
      '/api/catalog',
    ])
  })

  it('sends a calendar zone and a visitor zone without altering the supplied instant', async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }))

    await expect(getCalendar('global', '2027-01', 'Pacific/Kiritimati')).resolves.toEqual({ ok: true })
    await expect(getVisitors('global', undefined, 'America/Los_Angeles')).resolves.toEqual({ ok: true })
    await expect(getVisitors('global', '2027-01-01T14:30:12.123456+14:00', 'Etc/GMT+8')).resolves.toEqual({ ok: true })

    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][]
    expect(calls.map(([url]) => url)).toEqual([
      '/api/fridges/global/calendar?month=2027-01&tz=Pacific%2FKiritimati',
      '/api/fridges/global/visitors?tz=America%2FLos_Angeles',
      '/api/fridges/global/visitors?at=2027-01-01T14%3A30%3A12.123456%2B14%3A00&tz=Etc%2FGMT%2B8',
    ])
    for (const [, init] of calls) expect(init).toMatchObject({ method: undefined, body: undefined })
  })

  it('keeps calendar and visitor requests compatible with UTC callers that omit the zone', async () => {
    const fetchMock = stubFetch(Response.json({ ok: true }))

    await getCalendar('global', '2027-01')
    await getVisitors('global')
    await getVisitors('global', '2027-01-01T00:30:12.123456Z')

    expect(fetchMock.mock.calls.map((c) => String((c as unknown[])[0]))).toEqual([
      '/api/fridges/global/calendar?month=2027-01',
      '/api/fridges/global/visitors',
      '/api/fridges/global/visitors?at=2027-01-01T00%3A30%3A12.123456Z',
    ])
  })

  it('turns an error envelope into an ApiError with code, field and retry_after', async () => {
    stubFetch(
      Response.json({ error: { code: 'rate_limited', field: 'text', retry_after: 12 } }, { status: 429 }),
    )

    const error = await getNotes('global').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'rate_limited', field: 'text', retryAfter: 12, status: 429 })
  })

  it('reads the Retry-After header when the envelope lacks retry_after, and prefers the envelope when it has one', async () => {
    stubFetch(Response.json({ error: { code: 'rate_limited' } }, { status: 429, headers: { 'Retry-After': '9' } }))
    expect(await getNotes('global').catch((e: unknown) => e)).toMatchObject({ code: 'rate_limited', retryAfter: 9 })

    stubFetch(
      Response.json({ error: { code: 'rate_limited', retry_after: 4 } }, { status: 429, headers: { 'Retry-After': '9' } }),
    )
    expect(await getNotes('global').catch((e: unknown) => e)).toMatchObject({ retryAfter: 4 })
  })

  it('ignores a Retry-After header that is not a number of seconds', async () => {
    stubFetch(
      Response.json(
        { error: { code: 'rate_limited' } },
        { status: 429, headers: { 'Retry-After': 'Wed, 21 Oct 2026 07:28:00 GMT' } },
      ),
    )

    const error = await getNotes('global').catch((e: unknown) => e)

    expect((error as { retryAfter?: number }).retryAfter).toBeUndefined()
  })

  it('maps any 429 to rate_limited, taking the seconds from the envelope or else from Retry-After', async () => {
    stubFetch(new Response('', { status: 429, headers: { 'Retry-After': '7' } }))
    expect(await getNotes('global').catch((e: unknown) => e)).toMatchObject({ code: 'rate_limited', status: 429, retryAfter: 7 })

    stubFetch(new Response('<html>slow down</html>', { status: 429 }))
    const error = await getNotes('global').catch((e: unknown) => e)
    expect(error).toMatchObject({ code: 'rate_limited', status: 429 })
    expect((error as { retryAfter?: number }).retryAfter).toBeUndefined()
  })

  it('maps bodies that are not an error envelope to the unknown code', async () => {
    stubFetch(new Response('<html>bad gateway</html>', { status: 502 }))

    const error = await getFridge('global').catch((e: unknown) => e)

    expect(error).toMatchObject({ code: 'unknown', status: 502 })
  })

  it('maps a failed request to the network code', async () => {
    stubFetch(new TypeError('Failed to fetch'))

    const error = await getFridge('global').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'network', status: 0 })
  })

  it('reports a successful HTTP response with an HTML body as invalid', async () => {
    stubFetch(new Response('<html>Login required</html>'))
    await expect(getNotes('global')).rejects.toMatchObject({ code: 'invalid_response', status: 502 })
  })

  it('posts a note as JSON to the fridge and returns the created note', async () => {
    const note = { paper: 'yellow', paper_shape: 'square', x: 0.5, y: 0.5, rotation: 0, texts: [], drawing: { strokes: [], shapes: [] }, stickers: [] }
    const fetchMock = stubFetch(Response.json({ ...note, id: 'n1' }, { status: 201 }))

    const created = await postNote('global', note satisfies NoteIn)

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/fridges/global/notes')
    expect(init.method).toBe('POST')
    expect(new Headers(init.headers).get('Content-Type')).toBe('application/json')
    expect(JSON.parse(String(init.body))).toStrictEqual(note)
    expect(created).toMatchObject({ id: 'n1' })
  })

  it('maps a 413 without an error envelope to payload_too_large, and a failed post to network', async () => {
    const note: NoteIn = { paper: 'yellow', paper_shape: 'square', x: 0, y: 0, rotation: 0, texts: [], drawing: { strokes: [], shapes: [] }, stickers: [] }
    stubFetch(new Response('<html>413 Request Entity Too Large</html>', { status: 413 }))
    expect(await postNote('global', note).catch((e: unknown) => e)).toMatchObject({ code: 'payload_too_large', status: 413 })

    stubFetch(new TypeError('Failed to fetch'))
    expect(await postNote('global', note).catch((e: unknown) => e)).toMatchObject({ code: 'network', status: 0 })
  })

  it('returns the withdrawal key the server adds to the pinned note, and only to that answer', async () => {
    const note = { paper: 'yellow', paper_shape: 'square', x: 0.5, y: 0.5, rotation: 0, texts: [], drawing: { strokes: [], shapes: [] }, stickers: [] }
    stubFetch(Response.json({ ...note, id: 'n1', withdraw_key: 'KEY-ONE' }, { status: 201 }))

    expect(await postNote('global', note satisfies NoteIn)).toMatchObject({ id: 'n1', withdraw_key: 'KEY-ONE' })
  })

  it('withdraws a note with DELETE, the key only in the X-Withdraw-Key header, and accepts the empty 204', async () => {
    const fetchMock = stubFetch(new Response(null, { status: 204 }))

    await expect(deleteNote('global', 'n/1', 'KEY-ONE')).resolves.toBeUndefined()

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/fridges/global/notes/n%2F1')
    expect(init.method).toBe('DELETE')
    expect(new Headers(init.headers).get('X-Withdraw-Key')).toBe('KEY-ONE')
    expect(init.body).toBeUndefined()
    expect(url).not.toContain('KEY-ONE')
  })

  it.each([
    [403, 'not_your_note'],
    [404, 'note_not_found'],
    [404, 'fridge_not_found'],
  ])('turns a %s %s on withdrawal into an ApiError without the key', async (status, code) => {
    stubFetch(Response.json({ error: { code } }, { status }))

    const error = await deleteNote('global', 'n1', 'KEY-ONE').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code, status })
    expect(JSON.stringify(error)).not.toContain('KEY-ONE')
    expect((error as ApiError).message).not.toContain('KEY-ONE')
  })

  it('reports a failed withdrawal request as network', async () => {
    stubFetch(new TypeError('Failed to fetch'))
    await expect(deleteNote('global', 'n1', 'KEY-ONE')).rejects.toMatchObject({ code: 'network', status: 0 })
  })

  it('percent-encodes the slug', async () => {
    const fetchMock = stubFetch(Response.json({}))

    await getFridge('a/b')

    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe('/api/fridges/a%2Fb')
  })
})

describe('reads started from index.html', () => {
  const NOTES = '/api/fridges/global/notes'
  const stash = (path: string, response: Response | Promise<Response>, signal = AbortSignal.timeout(15_000)) => {
    const read: EarlyRead = { response: Promise.resolve(response), signal, done: Date.now() }
    window.__early = { ...window.__early, [path]: read }
  }

  afterEach(() => {
    delete window.__early
  })

  it('answers the notes and the catalog from the reads already on their way, without a second request', async () => {
    const fetchMock = stubFetch(Response.json({ from: 'network' }))
    stash(NOTES, Response.json({ from: 'early notes' }))
    stash('/api/catalog', Response.json({ from: 'early catalog' }))

    await expect(getNotes('global')).resolves.toEqual({ from: 'early notes' })
    await expect(getCatalog()).resolves.toEqual({ from: 'early catalog' })

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('uses each early read once: the next read of the notes goes to the network and is current', async () => {
    const fetchMock = stubFetch(Response.json({ from: 'network' }))
    stash(NOTES, Response.json({ from: 'early notes' }))

    await getNotes('global')
    await expect(getNotes('global')).resolves.toEqual({ from: 'network' })

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('never answers a past view, a pin or a withdrawal from the early read of the live notes', async () => {
    const note: NoteIn = { paper: 'yellow', paper_shape: 'square', x: 0, y: 0, rotation: 0, texts: [], drawing: { strokes: [], shapes: [] }, stickers: [] }
    const fetchMock = stubFetch(Response.json({ from: 'network', id: 'n1' }, { status: 201 }))
    stash(NOTES, Response.json({ from: 'early notes' }))

    await getNotes('global', '2026-12-20T23:59:59.999Z')
    await postNote('global', note)
    await deleteNote('global', 'n1', 'KEY-ONE').catch(() => undefined)

    expect(fetchMock).toHaveBeenCalledTimes(3)
    await expect(getNotes('global')).resolves.toEqual({ from: 'early notes' })
  })

  it('reads an early error answer like any other', async () => {
    stubFetch(Response.json({ from: 'network' }))
    stash(NOTES, Response.json({ error: { code: 'rate_limited', retry_after: 3 } }, { status: 429 }))

    await expect(getNotes('global')).rejects.toMatchObject({ code: 'rate_limited', status: 429, retryAfter: 3 })
  })

  it('maps an early read that failed to the network code, and the retry reads the network', async () => {
    const fetchMock = stubFetch(Response.json({ from: 'network' }))
    stash(NOTES, Promise.reject(new TypeError('Failed to fetch')))

    await expect(getNotes('global')).rejects.toMatchObject({ code: 'network', status: 0 })
    await expect(getNotes('global')).resolves.toEqual({ from: 'network' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('maps an early read that ran out of time to the timeout code', async () => {
    stubFetch(Response.json({ from: 'network' }))
    const controller = new AbortController()
    controller.abort()
    stash(NOTES, Promise.reject(new DOMException('timed out', 'TimeoutError')), controller.signal)

    await expect(getNotes('global')).rejects.toMatchObject({ code: 'timeout', status: 0 })
  })
})
