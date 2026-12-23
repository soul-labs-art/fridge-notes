import { describe, expect, it, vi } from 'vitest'

import { ApiError, getCatalog, getFridge, getNotes } from './client'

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

  it('turns an error envelope into an ApiError with code, field and retry_after', async () => {
    stubFetch(
      Response.json({ error: { code: 'rate_limited', field: 'text', retry_after: 12 } }, { status: 429 }),
    )

    const error = await getNotes('global').catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'rate_limited', field: 'text', retryAfter: 12, status: 429 })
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

  it('percent-encodes the slug', async () => {
    const fetchMock = stubFetch(Response.json({}))

    await getFridge('a/b')

    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toBe('/api/fridges/a%2Fb')
  })
})
