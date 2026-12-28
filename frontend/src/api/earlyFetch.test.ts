/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { getCatalog, getNotes } from './client'
import { takeEarly, type EarlyRead } from './earlyFetch'

const page = readFileSync('index.html', 'utf8')
/** The classic inline script of index.html: the one that starts the first reads before the app is downloaded. */
const SCRIPT = /<script>([\s\S]*?)<\/script>/.exec(page)?.[1] ?? ''
const NOTES = '/api/fridges/global/notes'
const CATALOG = '/api/catalog'

type Call = [string, RequestInit & { signal: AbortSignal }]

/** Runs the inline script as a browser would at `url`; returns what it fetched and what it left for the app. */
function visit(url: string, fetchMock = vi.fn<typeof fetch>(async () => Response.json({ ok: true }))) {
  const location = new URL(url, 'http://localhost')
  const win: { __early?: Record<string, EarlyRead> } = {}
  new Function('window', 'location', 'fetch', SCRIPT)(win, location, fetchMock)
  return { win, calls: fetchMock.mock.calls as unknown as Call[] }
}

const urls = (calls: Call[]) => calls.map(([url]) => url).sort()

afterEach(() => {
  delete window.__early
})

describe('the early reads started from index.html', () => {
  it('is a plain inline script in the head, before the app script', () => {
    expect(SCRIPT).not.toBe('')
    expect(page.indexOf('<script>')).toBeGreaterThan(page.indexOf('<head>'))
    expect(page.indexOf('<script>')).toBeLessThan(page.indexOf('</head>'))
    expect(page.indexOf('<script>')).toBeLessThan(page.indexOf('<script type="module"'))
  })

  it.each(['/', '/about', '/?lang=en', '/about?lang=es'])('asks for the notes and the catalog, once each, on %s', (url) => {
    const { calls, win } = visit(url)

    expect(urls(calls)).toEqual([CATALOG, NOTES].sort())
    expect(Object.keys(win.__early ?? {}).sort()).toEqual([CATALOG, NOTES].sort())
  })

  it('sends the same request the app sends: same address, headers and options', async () => {
    const early = visit('/').calls
    const fetchMock = vi.fn(async () => Response.json({ ok: true }))
    vi.stubGlobal('fetch', fetchMock)
    await getNotes('global')
    await getCatalog()
    vi.unstubAllGlobals()

    const shape = ([url, init]: Call) => [url, new Headers(init.headers).get('Accept'), Object.keys(init).filter((k) => init[k as keyof RequestInit] !== undefined).sort()]
    expect(early.map(shape).sort()).toEqual((fetchMock.mock.calls as unknown as Call[]).map(shape).sort())
  })

  it('asks only for the catalog when the address opens a past view (?at=)', () => {
    const { calls } = visit('/?at=2026-12-20T23%3A59%3A59.999Z')

    expect(urls(calls)).toEqual([CATALOG])
  })

  it.each(['/n/0f8fad5b-d9cb-469f-a165-70867728950e', '/_render/share', '/nope'])('asks for nothing on %s', (url) => {
    const { calls, win } = visit(url)

    expect(calls).toEqual([])
    expect(win.__early).toBeUndefined()
  })

  it('gives each read a deadline and leaves no unhandled rejection when the network fails', async () => {
    const failing = vi.fn<typeof fetch>(async () => { throw new TypeError('Failed to fetch') })
    const { win } = visit('/', failing)

    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(win.__early![NOTES]!.signal).toBeInstanceOf(AbortSignal)
    await expect(win.__early![NOTES]!.response).rejects.toThrow('Failed to fetch')
  })

  it('records when the answer arrived', async () => {
    const { win } = visit('/')
    expect(win.__early![NOTES]!.done).toBe(0)

    await win.__early![NOTES]!.response
    await Promise.resolve()

    expect(win.__early![NOTES]!.done).toBe(Date.now())
  })
})

describe('takeEarly', () => {
  const stash = (path: string, done = Date.now()) => {
    const read: EarlyRead = { response: Promise.resolve(Response.json({ ok: true })), signal: AbortSignal.timeout(15_000), done }
    window.__early = { ...window.__early, [path]: read }
    return read
  }

  it('hands a read over once: the second ask finds nothing', () => {
    const read = stash(NOTES)

    expect(takeEarly(NOTES)).toBe(read)
    expect(takeEarly(NOTES)).toBeUndefined()
  })

  it('finds nothing for an address that was not started, or when the page started none', () => {
    expect(takeEarly(NOTES)).toBeUndefined()
    stash(CATALOG)
    expect(takeEarly(NOTES)).toBeUndefined()
    expect(takeEarly(`${NOTES}?at=2026-12-20T00%3A00%3A00Z`)).toBeUndefined()
  })

  it('still hands over a read whose answer is on its way', () => {
    const read = stash(NOTES, 0)

    expect(takeEarly(NOTES)).toBe(read)
  })

  it('drops an answer that arrived more than 10 s ago: the live connection missed what happened since', () => {
    const arrived = Date.now()
    const read = stash(NOTES, arrived)

    vi.setSystemTime(arrived + 10_000)
    expect(takeEarly(NOTES)).toBe(read)

    stash(NOTES, arrived)
    vi.setSystemTime(arrived + 10_001)
    expect(takeEarly(NOTES)).toBeUndefined()
    // Dropped for good: the next ask is not given it either.
    vi.setSystemTime(arrived)
    expect(takeEarly(NOTES)).toBeUndefined()
  })
})
