import { vi } from 'vitest'

import type { Fridge, Note, NotesResponse } from '../api/types'

export const NOW = new Date('2026-12-22T12:00:00Z')
const HOUR = 3_600_000
const DAY = 24 * HOUR

type NoteOverrides = Partial<Omit<Note, 'text'>> & { text?: Note['text'] }

/** A note that lived `ageMs` already, with the default 7 day lifespan. */
export function makeNote(id: string, ageMs: number, overrides: NoteOverrides = {}): Note {
  const created = NOW.getTime() - ageMs
  return {
    id,
    z: 1,
    paper: '#fff2a0',
    paper_shape: 'square',
    x: 0.5,
    y: 0.5,
    rotation: 0,
    text: { body: `body ${id}`, x: 0.1, y: 0.1, color: '#1f2937', font: 'caveat' },
    drawing: { strokes: [], shapes: [] },
    stickers: [],
    created_at: new Date(created).toISOString(),
    expires_at: new Date(created + 7 * DAY).toISOString(),
    like_count: 0,
    liked: false,
    ...overrides,
  }
}

export const fridge: Fridge = {
  slug: 'global',
  name: 'global',
  capacity: 150,
  note_ttl_seconds: 7 * 24 * 3600,
  visible_count: 2,
}

export const HOURS = HOUR
export const DAYS = DAY

type Route = { status?: number; body: unknown }

/** Stubs fetch with canned JSON per pathname; unknown paths answer 404 note_not_found. */
export function mockApi(routes: {
  fridge?: Route
  notes?: Route
}) {
  const table: Record<string, Route> = {
    '/api/fridges/global': routes.fridge ?? { body: fridge },
    '/api/fridges/global/notes': routes.notes ?? {
      body: { at: NOW.toISOString(), notes: [] } satisfies NotesResponse,
    },
  }
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'http://localhost').pathname
    const route = table[path]
    if (!route) {
      return Response.json({ error: { code: 'note_not_found' } }, { status: 404 })
    }
    return Response.json(route.body, { status: route.status ?? 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

export function notesBody(notes: Note[]): NotesResponse {
  return { at: NOW.toISOString(), notes }
}
