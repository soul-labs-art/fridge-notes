import { vi } from 'vitest'

import type { Catalog, Fridge, Note, NoteIn, NoteText, NotesResponse } from '../api/types'

export const NOW = new Date('2026-12-22T12:00:00Z')
const HOUR = 3_600_000
const DAY = 24 * HOUR

/** `text` is shorthand for a note with one box (null: none); `texts` sets the boxes themselves. */
type NoteOverrides = Partial<Note> & { text?: Omit<NoteText, 'rotation'> & { rotation?: number } | null }

/** A note that lived `ageMs` already, with the default 7 day lifespan. */
export function makeNote(id: string, ageMs: number, overrides: NoteOverrides = {}): Note {
  const created = NOW.getTime() - ageMs
  const { text = { body: `body ${id}`, x: 0.1, y: 0.1, color: 'black', font: 'caveat' }, ...rest } = overrides
  return {
    id,
    z: 1,
    paper: 'yellow',
    paper_shape: 'square',
    x: 0.5,
    y: 0.5,
    rotation: 0,
    texts: text ? [{ rotation: 0, ...text }] : [],
    drawing: { strokes: [], shapes: [] },
    stickers: [],
    created_at: new Date(created).toISOString(),
    expires_at: new Date(created + 7 * DAY).toISOString(),
    stamps: [],
    my_stamp: null,
    ...rest,
  }
}

export const fridge: Fridge = {
  slug: 'global',
  name: 'global',
  capacity: 150,
  note_ttl_seconds: 7 * 24 * 3600,
  visible_count: 2,
}

/** The catalog the API serves (backend/app/domain/catalog.py). */
export const CATALOG: Catalog = {
  papers: [
    { key: 'yellow', color: '#fff2a0' },
    { key: 'pink', color: '#ffcfdc' },
    { key: 'sky', color: '#cfeaff' },
    { key: 'mint', color: '#d5f5df' },
    { key: 'white', color: '#ffffff' },
  ],
  inks: [
    { key: 'black', color: '#1f2937' },
    { key: 'blue', color: '#1f4fd1' },
    { key: 'red', color: '#c0262d' },
    { key: 'green', color: '#1f7a3a' },
    { key: 'violet', color: '#6d28a8' },
    { key: 'orange', color: '#a4510b' },
    { key: 'rose', color: '#e981a6' },
    { key: 'peach', color: '#f29a70' },
    { key: 'honey', color: '#deac36' },
    { key: 'sage', color: '#73b78f' },
    { key: 'periwinkle', color: '#769ddd' },
    { key: 'lavender', color: '#ac89db' },
  ],
  fonts: ['caveat', 'gaegu', 'patrick-hand', 'reenie-beanie', 'shadows-into-light'],
  paper_shapes: ['square', 'heart', 'flower', 'star', 'cloud', 'circle', 'rounded', 'bubble', 'badge'],
  shapes: ['heart', 'star', 'flower', 'sun', 'cloud', 'arrow', 'circle', 'smile'],
  stickers: [
    '1F34E', '1F34A', '1F34B', '1F34C', '1F349', '1F347', '1F353', '1F352', '1F351', '1F34D',
    '1F955', '1F33D', '1F966', '1F345', '1F9C0', '1F95A', '1F95B', '1F35E', '1F950', '1F355',
    '1F36A', '1F370', '1F9C1', '1F36B', '1F36D', '1F366', '1F369', '1F36F', '2615', '1F375',
    '1F9C3', '1F9CA', '1F374', '1F431', '1F436', '1F430', '1F41D', '1F338', '1F308', '1F496',
  ],
  stamps: ['heart', 'star', 'smile', 'sparkles', 'sun', 'coffee', 'music', 'gift'],
  limits: { text_max: 280, strokes_max: 64, points_max: 2000, stickers_max: 12, rotation_max: 12 },
}

export const HOURS = HOUR
export const DAYS = DAY

/** A string body is sent as is (an empty gateway answer, say); anything else as JSON. */
type Route = { status?: number; body: unknown; headers?: Record<string, string> }

/** What the server answers to a posted NoteIn: the same note with the fields it adds. */
export function created(body: NoteIn, id = 'posted-1'): Route {
  const now = NOW.getTime()
  const note: Note = {
    ...body,
    id,
    z: 100,
    created_at: NOW.toISOString(),
    expires_at: new Date(now + 7 * DAY).toISOString(),
    stamps: [],
    my_stamp: null,
  }
  return { status: 201, body: note }
}

/** The calendar the API would answer: every day of the month up to today, three notes on the 12th, one on the 15th. */
export function calendarFor(month: string): Route {
  const [year, mon] = month.split('-').map(Number)
  const today = NOW.getTime()
  const days = Array.from({ length: new Date(Date.UTC(year, mon, 0)).getUTCDate() }, (_, i) => i + 1)
    .map((d) => ({ date: `${month}-${String(d).padStart(2, '0')}`, note_count: d === 12 ? 3 : d === 15 ? 1 : 0, visitors: d === 12 ? 5 : 0 }))
    .filter((d) => Date.parse(`${d.date}T00:00:00Z`) <= today)
  return { body: { days } }
}

/** Stubs fetch with canned JSON per pathname; unknown paths answer 404 note_not_found. A POST to the notes goes to `post`. */
export function mockApi(routes: {
  fridge?: Route
  notes?: Route
  catalog?: Route
  post?: (body: NoteIn) => Route | Promise<Route>
  /** Answer to POST .../notes/{id}/reports; default 202 {hidden: false}. */
  report?: (id: string) => Route | Promise<Route>
  /** Answer to GET .../notes?at=<iso>: the fridge as it was then. Unanswered, a past view is a 404. */
  notesAt?: (at: string) => Route | Promise<Route>
  /** Answer to GET .../calendar?month=YYYY-MM; default: a few busy days in that month, up to today. */
  calendar?: (month: string) => Route | Promise<Route>
  /** Answer to GET .../visitors?at=<ISO> (null for the live total). Unanswered: 404. */
  visitors?: (at: string | null) => Route | Promise<Route>
  /** Answer to GET .../share/view?at=<ISO> or ?note=<id>: the notes a share card draws. Unanswered: 404. */
  shareView?: (query: URLSearchParams) => Route | Promise<Route>
}) {
  const table: Record<string, Route> = {
    '/api/catalog': routes.catalog ?? { body: CATALOG },
    '/api/fridges/global': routes.fridge ?? { body: fridge },
    '/api/fridges/global/notes': routes.notes ?? {
      body: { at: NOW.toISOString(), notes: [] } satisfies NotesResponse,
    },
  }
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const path = url.pathname
    const get = init?.method === undefined
    const posting = init?.method === 'POST' && path === '/api/fridges/global/notes'
    const report = init?.method === 'POST' ? /^\/api\/fridges\/global\/notes\/([^/]+)\/reports$/.exec(path) : null
    const route = report
      ? await (routes.report ?? (() => ({ status: 202, body: { hidden: false } })))(report[1])
      : posting
        ? await (routes.post ?? created)(JSON.parse(String(init.body)) as NoteIn)
        : get && path === '/api/fridges/global/notes' && url.searchParams.has('at')
          ? await routes.notesAt?.(url.searchParams.get('at')!)
          : get && path === '/api/fridges/global/calendar'
            ? await (routes.calendar ?? calendarFor)(url.searchParams.get('month') ?? '')
            : get && path === '/api/fridges/global/share/view'
              ? await routes.shareView?.(url.searchParams)
              : get && path === '/api/fridges/global/visitors'
              ? await routes.visitors?.(url.searchParams.get('at'))
              : table[path]
    if (!route) {
      return Response.json({ error: { code: 'note_not_found' } }, { status: 404 })
    }
    const answer = { status: route.status ?? 200, headers: (route as Route).headers }
    return typeof route.body === 'string' ? new Response(route.body, answer) : Response.json(route.body, answer)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/** The JSON bodies the app POSTed, in order. */
export function posted(fetchMock: ReturnType<typeof mockApi>): NoteIn[] {
  return fetchMock.mock.calls
    .filter(([url, init]) => init?.method === 'POST' && String(url).endsWith('/notes'))
    .map(([, init]) => JSON.parse(String(init?.body)) as NoteIn)
}

/** Ids of the notes the app reported, in order. */
export function reported(fetchMock: ReturnType<typeof mockApi>): string[] {
  return fetchMock.mock.calls
    .filter(([, init]) => init?.method === 'POST')
    .flatMap(([url]) => /\/notes\/([^/]+)\/reports$/.exec(String(url))?.slice(1) ?? [])
}

/** How many times the app read the notes of the fridge. */
export const notesReads = (fetchMock: ReturnType<typeof mockApi>) =>
  fetchMock.mock.calls.filter(([url, init]) => String(url).endsWith('/notes') && !init?.method).length

export function notesBody(notes: Note[]): NotesResponse {
  return { at: NOW.toISOString(), notes }
}
