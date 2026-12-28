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

/** Placements returned by the read API, including an old saved sticker and an unrecognized ID. */
export const SAVED_STICKERS = [
  { id: '1F34B', x: 0.1, y: 0.2, rotation: -20, scale: 0.8 },
  { id: 'd2-not-in-catalog', x: 0.7, y: 0.6, rotation: 0, scale: 1 },
  { id: 'd2-apple', x: 0.2, y: 0.3, rotation: 15, scale: 1.5 },
] satisfies Note['stickers']

const STICKER_GROUPS = [
  { key: 'food', stickers: [
    'd2-apple', 'd2-banana', 'd2-cherry', 'd2-carrot', 'd2-pizza', 'd2-ice-cream',
    'd2-grape', 'd2-citrus', 'd2-burger', 'd2-salad', 'd2-dumpling', 'd2-egg',
    'd2-candy', 'd2-lollipop', 'd2-choco-strawberry', 'd2-chocolate-box', 'd2-candy-cane', 'd2-candy-corn',
    'd2-mandarin-orange', 'd2-jalebi', 'd2-laddoo', 'd2-mithai-box',
  ] },
  { key: 'kitchen', stickers: [
    'd2-coffee', 'd2-bread', 'd2-cookie', 'd2-croissant', 'd2-sandwich', 'd2-hot-cocoa',
    'd2-teapot', 'd2-milk', 'd2-donut', 'd2-cake', 'd2-popcorn', 'd2-chef-hat',
    'd2-baguette', 'd2-soup', 'd2-cooking-pot', 'd2-cup-soda', 'd2-glass-water', 'd2-chopsticks',
    'd2-baby-bottle',
  ] },
  { key: 'animals', stickers: [
    'd2-cat', 'd2-black-cat', 'd2-dog', 'd2-rabbit', 'd2-bird', 'd2-fish',
    'd2-turtle', 'd2-butterfly', 'd2-bee', 'd2-avatar-fox', 'd2-avatar-frog', 'd2-avatar-panda',
    'd2-avatar-bear', 'd2-avatar-bunny', 'd2-avatar-cat', 'd2-avatar-dino', 'd2-avatar-dog', 'd2-avatar-koala',
    'd2-avatar-owl', 'd2-avatar-penguin', 'd2-avatar-tiger', 'd2-avatar-unicorn', 'd2-paw-print', 'd2-lion-head',
    'd2-dragon-head', 'd2-ghost', 'd2-bug',
  ] },
  { key: 'nature', stickers: [
    'd2-flower', 'd2-rose', 'd2-sprout', 'd2-leaf', 'd2-clover', 'd2-mushroom',
    'd2-cactus', 'd2-lotus', 'd2-potted-plant', 'd2-palm-tree', 'd2-mountain', 'd2-peacock-feather',
    'd2-bamboo', 'd2-tree-pine', 'd2-tree-deciduous', 'd2-snowflake', 'd2-marigold', 'd2-holly',
    'd2-mistletoe', 'd2-feather', 'd2-mountain-snow',
  ] },
  { key: 'sky', stickers: [
    'd2-sun', 'd2-moon-star', 'd2-rainbow', 'd2-cloud-sun', 'd2-sparkles', 'd2-star',
    'd2-cloud', 'd2-cloud-rain', 'd2-cloud-lightning', 'd2-sunset', 'd2-north-star', 'd2-rocket',
    'd2-moon', 'd2-globe', 'd2-cloud-snow', 'd2-cloud-drizzle', 'd2-cloud-moon', 'd2-cloud-hail',
    'd2-cloud-sun-rain',
  ] },
  { key: 'hearts', stickers: [
    'd2-heart', 'd2-heart-gift', 'd2-heart-balloon', 'd2-heart-pair', 'd2-love-letter', 'd2-hand-heart',
    'd2-cupid-bow', 'd2-heart-crack', 'd2-heart-handshake', 'd2-heart-pulse', 'd2-heart-plus', 'd2-heart-off',
    'd2-love-lock', 'd2-love-scroll', 'd2-message-circle-heart',
  ] },
  { key: 'objects', stickers: [
    'd2-book-open', 'd2-notebook', 'd2-pencil', 'd2-camera', 'd2-headphones', 'd2-umbrella',
    'd2-gift', 'd2-guitar', 'd2-music-note', 'd2-teddy-bear', 'd2-kite', 'd2-refrigerator',
    'd2-backpack', 'd2-book', 'd2-book-marked', 'd2-bookmark', 'd2-paintbrush', 'd2-palette',
    'd2-bike', 'd2-piano', 'd2-radio', 'd2-film', 'd2-lamp', 'd2-glasses',
    'd2-key', 'd2-crayon', 'd2-crystal-ball', 'd2-gamepad', 'd2-lamp-desk', 'd2-notebook-pen',
    'd2-paper-fan', 'd2-clapperboard', 'd2-hourglass', 'd2-magnet',
  ] },
  { key: 'party', stickers: [
    'd2-balloon', 'd2-party-popper', 'd2-crown', 'd2-gift-stack', 'd2-bauble', 'd2-flag',
    'd2-wand-sparkles', 'd2-trophy', 'd2-medal', 'd2-award', 'd2-megaphone',
  ] },
]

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
  stickers: STICKER_GROUPS.flatMap(({ stickers }) => stickers),
  sticker_groups: STICKER_GROUPS,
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
