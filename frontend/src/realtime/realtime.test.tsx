import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import App from '../App'
import type { Note } from '../api/types'
import { DOOR } from '../features/fridge/view'
import { useFridgeView } from '../store/fridgeView'
import { ownNoteKey, rememberOwnNote, useOwnNotes } from '../store/ownNotes'
import { HOURS, NOW, created, makeNote, mockApi, notesBody, notesReads } from '../test/fixtures'
import { MockSocket, lastSocket } from '../test/mockSocket'
import { parseMessage } from './messages'
import { applyNoteEvent } from './notes'
import { retryDelay } from './socket'

/** Renders the app, waits for its socket and plays the server's handshake. */
async function connect(options: Parameters<typeof mockApi>[0] = {}) {
  const fetchMock = mockApi(options)
  const view = render(<App />)
  await waitFor(() => expect(MockSocket.instances).toHaveLength(1))
  const socket = lastSocket()
  act(() => socket.open())
  return { fetchMock, socket, view }
}

const receive = (socket: MockSocket, message: unknown) => act(() => socket.receive(message))
const region = () => screen.getByRole('region', { name: /Whole fridge/ })
const notesOnScreen = () => screen.queryAllByRole('article').map((n) => n.getAttribute('aria-label'))

describe('connection', () => {
  it('opens a same-origin socket to the global fridge', async () => {
    mockApi({})
    render(<App />)

    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))
    const url = new URL(MockSocket.instances[0].url)
    expect(url.pathname).toBe('/ws/fridges/global')
    expect(url.searchParams.get('visitor')).toMatch(/^[a-f0-9-]{36}$/)
  })

  it.each([1006, 1011, 1012, 1013, 4400])('reconnects after close code %s and reads the notes again', async (code) => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const { fetchMock, socket } = await connect({ notes: { body: notesBody([makeNote('a', HOURS)]) } })
    await screen.findByRole('article', { name: 'body a' })
    expect(notesReads(fetchMock)).toBe(1)

    act(() => socket.drop(code))
    await waitFor(() => expect(MockSocket.instances).toHaveLength(2), { timeout: 2000 })
    act(() => lastSocket().open())

    await waitFor(() => expect(notesReads(fetchMock)).toBe(2))
  })

  it('does not read the notes again on the first connection', async () => {
    const { fetchMock } = await connect()
    await screen.findByText(/The fridge is empty/)

    expect(notesReads(fetchMock)).toBe(1)
  })

  it('waits 0.5 s, doubling to a cap of 10 s, and jitters so clients do not retry in step', () => {
    const random = vi.spyOn(Math, 'random')

    random.mockReturnValue(1)
    expect([0, 1, 2, 3, 4, 5, 6, 20].map(retryDelay)).toEqual([500, 1000, 2000, 4000, 8000, 10000, 10000, 10000])
    random.mockReturnValue(0)
    expect([0, 1, 5, 20].map(retryDelay)).toEqual([250, 500, 5000, 5000])
  })

  it.each([4404, 4403])('stops silently for close code %s', async (code) => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const { socket } = await connect()
    act(() => socket.drop(code))

    expect(screen.queryByRole('alert')).toBeNull()
    await new Promise((resolve) => setTimeout(resolve, 900))
    expect(MockSocket.instances).toHaveLength(1)
  })

  it('closes its socket when the page goes away', async () => {
    const { socket, view } = await connect()

    view.unmount()

    expect(socket.closedByClient).toBe(true)
  })
})

describe('live notes', () => {
  it('adds a pinned note once, however many times the event arrives', async () => {
    const { socket } = await connect({ notes: { body: notesBody([makeNote('a', HOURS)]) } })
    await screen.findByRole('article', { name: 'body a' })

    receive(socket, { type: 'note.pinned', note: makeNote('live', 0, { x: 0.2 }) })
    receive(socket, { type: 'note.pinned', note: makeNote('live', 0, { x: 0.2 }) })

    expect(await screen.findByRole('article', { name: 'body live' })).toBeTruthy()
    expect(notesOnScreen().sort()).toEqual(['body a', 'body live'])
  })

  it("does not duplicate the note this visitor just pinned when the server announces it too", async () => {
    let posted: Note | undefined
    const { socket } = await connect({
      post: (body) => {
        const route = created(body, 'mine')
        posted = route.body as Note
        return route
      },
    })
    await screen.findByText(/The fridge is empty/)
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    fireEvent.change(await screen.findByRole('textbox', { name: 'Note text' }), { target: { value: 'mía' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pin it on the fridge' }))
    fireEvent.keyDown(screen.getByRole('group', { name: 'Note to pin' }), { key: 'Enter' })
    await screen.findByRole('article', { name: 'mía' })

    receive(socket, { type: 'note.pinned', note: posted })

    expect(notesOnScreen()).toEqual(['mía'])
  })

  it('keeps one copy when the announcement beats the response of the visitor\'s own pin', async () => {
    let release: () => void = () => {}
    const { socket } = await connect({
      post: (body) => new Promise((resolve) => (release = () => resolve(created(body, 'mine')))),
    })
    await screen.findByText(/The fridge is empty/)
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    fireEvent.change(await screen.findByRole('textbox', { name: 'Note text' }), { target: { value: 'carrera' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pin it on the fridge' }))
    fireEvent.keyDown(screen.getByRole('group', { name: 'Note to pin' }), { key: 'Enter' })

    receive(socket, { type: 'note.pinned', note: makeNote('mine', 0, { text: { body: 'carrera', x: 0.1, y: 0.1, color: 'black', font: 'caveat' } }) })
    await screen.findByRole('article', { name: 'carrera' })
    await act(async () => release())

    await waitFor(() => expect(screen.queryByRole('group', { name: 'Note to pin' })).toBeNull())
    expect(notesOnScreen()).toEqual(['carrera'])
  })

  it('moves the capacity count with pins, falls and hides', async () => {
    const { socket } = await connect({ notes: { body: notesBody([makeNote('a', HOURS), makeNote('b', HOURS, { x: 0.2 })]) } })
    await screen.findByText('Room for 148 more notes')

    receive(socket, { type: 'note.pinned', note: makeNote('c', 0, { x: 0.3 }) })
    expect(await screen.findByText('Room for 147 more notes')).toBeTruthy()
    receive(socket, { type: 'note.fallen', id: 'a', fell_at: NOW.toISOString(), reason: 'capacity' })
    expect(await screen.findByText('Room for 148 more notes')).toBeTruthy()
    receive(socket, { type: 'note.hidden', id: 'b' })
    expect(await screen.findByText('Room for 149 more notes')).toBeTruthy()
    receive(socket, { type: 'note.hidden', id: 'b' })
    expect(screen.getByText('Room for 149 more notes')).toBeTruthy()
  })

  it('lets a fallen note fall, then takes it off the fridge', async () => {
    const { socket } = await connect({ notes: { body: notesBody([makeNote('a', HOURS), makeNote('b', HOURS, { x: 0.2 })]) } })
    const a = await screen.findByRole('article', { name: 'body a' })

    receive(socket, { type: 'note.fallen', id: 'a', fell_at: NOW.toISOString(), reason: 'capacity' })

    expect(a.classList.contains('note--fall')).toBe(true)
    expect(a.classList.contains('note--fade')).toBe(false)
    expect(screen.getByRole('article', { name: 'body b' }).classList.contains('note--fall')).toBe(false)
    fireEvent.animationEnd(a)
    await waitFor(() => expect(notesOnScreen()).toEqual(['body b']))
  })

  it('removes a fallen note even if the animation never reports its end', async () => {
    const { socket } = await connect({ notes: { body: notesBody([makeNote('a', HOURS)]) } })
    await screen.findByRole('article', { name: 'body a' })

    receive(socket, { type: 'note.fallen', id: 'a', fell_at: NOW.toISOString(), reason: 'capacity' })

    await waitFor(() => expect(notesOnScreen()).toEqual([]), { timeout: 3000 })
  })

  it('fades instead of falling when the visitor prefers reduced motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }))
    const { socket } = await connect({ notes: { body: notesBody([makeNote('a', HOURS)]) } })
    const a = await screen.findByRole('article', { name: 'body a' })

    receive(socket, { type: 'note.fallen', id: 'a', fell_at: NOW.toISOString(), reason: 'capacity' })

    expect(a.classList.contains('note--fade')).toBe(true)
    expect(a.classList.contains('note--fall')).toBe(false)
    fireEvent.animationEnd(a)
    await waitFor(() => expect(notesOnScreen()).toEqual([]))
  })

  it('fades a hidden note away', async () => {
    const { socket } = await connect({ notes: { body: notesBody([makeNote('a', HOURS), makeNote('b', HOURS, { x: 0.2 })]) } })
    const a = await screen.findByRole('article', { name: 'body a' })

    receive(socket, { type: 'note.hidden', id: 'a' })

    expect(a.classList.contains('note--fade')).toBe(true)
    expect(a.classList.contains('note--fall')).toBe(false)
    fireEvent.animationEnd(a)
    await waitFor(() => expect(notesOnScreen()).toEqual(['body b']))
  })

  it('makes a note fall when it reaches expires_at, and not before', async () => {
    const soon = new Date(NOW.getTime() + 400).toISOString()
    await connect({ notes: { body: notesBody([makeNote('a', HOURS, { expires_at: soon }), makeNote('b', HOURS, { x: 0.2 })]) } })
    const a = await screen.findByRole('article', { name: 'body a' })

    expect(document.querySelectorAll('.note--fall')).toHaveLength(0)
    await waitFor(() => expect(a.classList.contains('note--fall')).toBe(true), { timeout: 2000 })
    expect(screen.getByRole('article', { name: 'body b' }).classList.contains('note--fall')).toBe(false)
    fireEvent.animationEnd(a)

    await waitFor(() => expect(notesOnScreen()).toEqual(['body b']))
  })

  it('ignores events about notes it does not have, and messages it cannot read', async () => {
    const { socket } = await connect({ notes: { body: notesBody([makeNote('a', HOURS)]) } })
    await screen.findByRole('article', { name: 'body a' })

    receive(socket, { type: 'note.fallen', id: 'nobody', fell_at: NOW.toISOString(), reason: 'capacity' })
    receive(socket, { type: 'note.hidden', id: 'nobody' })
    receive(socket, { type: 'note.pinned', note: { id: 7 } })
    receive(socket, { type: 'something.new' })
    receive(socket, 'this is not json')

    expect(notesOnScreen()).toEqual(['body a'])
    expect(document.querySelectorAll('.note--fall, .note--fade')).toHaveLength(0)
  })

  it('applies an event that arrives while the notes are still loading', async () => {
    let server: Note[] = []
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const fetchMock = mockApi({})
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).endsWith('/notes') && !init?.method) {
        const snapshot = [...server]
        await gate
        return Response.json(notesBody(snapshot))
      }
      return base(input, init)
    })
    render(<App />)
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))
    act(() => lastSocket().open())

    const early = makeNote('early', 0)
    server = [early]
    receive(lastSocket(), { type: 'note.pinned', note: early })
    release()

    expect(await screen.findByRole('article', { name: 'body early' })).toBeTruthy()
  })
})

describe('presence', () => {
  it.each([
    ['en', 1, '1 person in the kitchen'],
    ['en', 3, '3 people in the kitchen'],
    ['es', 1, '1 persona en la cocina'],
    ['es', 3, '3 personas en la cocina'],
  ] as const)('shows the live count (%s, %s)', async (lang, count, text) => {
    const { socket } = await connect()
    fireEvent.click(screen.getByRole('button', { name: lang === 'es' ? 'Español' : 'English' }))

    receive(socket, { type: 'presence', count })

    expect(screen.getByText(text)).toBeTruthy()
  })

  it('shows a dash until the server says, and again once disconnected', async () => {
    mockApi({})
    render(<App />)
    expect(screen.getByText('— people in the kitchen')).toBeTruthy()
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))
    const socket = lastSocket()
    act(() => socket.open())
    expect(screen.getByText('— people in the kitchen')).toBeTruthy()

    receive(socket, { type: 'presence', count: 2 })
    expect(screen.getByText('2 people in the kitchen')).toBeTruthy()
    act(() => socket.drop(1006))

    expect(screen.getByText('— people in the kitchen')).toBeTruthy()
  })
})

describe('ghost cursors', () => {
  const over = (nx: number, ny: number) => {
    const { zoom, tx, ty } = useFridgeView.getState()
    return { clientX: (DOOR.x + nx * DOOR.w) * zoom + tx, clientY: (DOOR.y + ny * DOOR.h) * zoom + ty }
  }
  const ghosts = () => Array.from(document.querySelectorAll<HTMLElement>('[data-ghost]'))

  it('sends the pointer in fridge coordinates, at most 15 times a second, ending on the last position', async () => {
    const { socket } = await connect()
    await screen.findByText(/The fridge is empty/)

    for (const [x, y] of [[0.5, 0.5], [0.52, 0.5], [0.54, 0.5], [0.56, 0.5], [0.6, 0.25]] as const) {
      fireEvent.pointerMove(region(), { pointerId: 1, ...over(x, y) })
    }

    expect(socket.messages).toEqual([{ type: 'cursor', x: 0.5, y: 0.5 }])
    await waitFor(() => expect(socket.messages).toHaveLength(2), { timeout: 1000 })
    expect(socket.messages[1]).toEqual({ type: 'cursor', x: 0.6, y: 0.25 })
    expect(ghosts()).toHaveLength(0)
  })

  it('follows zoom and pan', async () => {
    const { socket } = await connect()
    await screen.findByText(/The fridge is empty/)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))

    fireEvent.pointerMove(region(), { pointerId: 1, ...over(0.25, 0.75) })

    expect(socket.messages).toEqual([{ type: 'cursor', x: 0.25, y: 0.75 }])
  })

  it('sends nothing while the pointer is off the fridge door, or the socket is not open', async () => {
    mockApi({})
    render(<App />)
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))
    const socket = lastSocket()
    fireEvent.pointerMove(region(), { pointerId: 1, ...over(0.5, 0.5) })
    expect(socket.sent).toHaveLength(0)

    act(() => socket.open())
    fireEvent.pointerMove(region(), { pointerId: 1, clientX: 5, clientY: 5 })
    fireEvent.pointerMove(region(), { pointerId: 1, ...over(1.2, 0.5) })

    expect(socket.sent).toHaveLength(0)
  })

  it('stops sending once the pointer leaves the fridge', async () => {
    const { socket } = await connect()
    await screen.findByText(/The fridge is empty/)

    fireEvent.pointerMove(region(), { pointerId: 1, ...over(0.5, 0.5) })
    fireEvent.pointerMove(region(), { pointerId: 1, ...over(0.7, 0.7) })
    fireEvent.pointerLeave(region())
    await new Promise((resolve) => setTimeout(resolve, 200))

    expect(socket.messages).toHaveLength(1)
  })

  it("draws other visitors' cursors in fridge space, moves them and forgets them after about three seconds", async () => {
    const realNow = performance.now.bind(performance)
    let skew = 0
    vi.spyOn(performance, 'now').mockImplementation(() => realNow() + skew)
    const { socket } = await connect()
    await screen.findByText(/The fridge is empty/)

    receive(socket, { type: 'cursors', cursors: [{ id: 'aaaa', x: 0.25, y: 0.5 }, { id: 'bbbb', x: 0.8, y: 0.1 }] })
    const presence = screen.getByRole('button', { name: /people in the kitchen/ })
    expect(presence.getAttribute('aria-expanded')).toBe('false')
    expect(ghosts().map((g) => g.dataset.ghost)).toEqual(['aaaa', 'bbbb'])
    expect(ghosts()[0].style.left).toBe('25%')
    expect(ghosts()[0].style.top).toBe('50%')
    expect(ghosts()[0].closest('[aria-hidden="true"]')).toBeTruthy()
    const name = ghosts()[0].textContent
    expect(name).toMatch(/\w+ \w+/)
    expect(ghosts()[1].textContent).not.toBe(name)
    fireEvent.click(presence)
    expect(presence.getAttribute('aria-expanded')).toBe('true')
    expect(ghosts().map((g) => g.dataset.ghost)).toEqual(['aaaa', 'bbbb'])
    fireEvent.click(presence)
    expect(presence.getAttribute('aria-expanded')).toBe('false')
    expect(ghosts().map((g) => g.dataset.ghost)).toEqual(['aaaa', 'bbbb'])

    skew = 2000
    receive(socket, { type: 'cursors', cursors: [{ id: 'aaaa', x: 0.3, y: 0.55 }] })
    expect(ghosts().find((g) => g.dataset.ghost === 'aaaa')!.style.left).toBe('30%')
    expect(ghosts()[0].textContent).toBe(name)
    skew = 3500
    await waitFor(() => expect(ghosts().map((g) => g.dataset.ghost)).toEqual(['aaaa']), { timeout: 2000 })
    skew = 5600
    await waitFor(() => expect(ghosts()).toHaveLength(0), { timeout: 2000 })
  })

  it('ignores cursor entries that are not valid positions, and clears them on disconnect', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0)
    const { socket } = await connect()
    await screen.findByText(/The fridge is empty/)

    receive(socket, { type: 'cursors', cursors: [{ id: 'ok', x: 0.5, y: 0.5 }, { id: 'bad', x: 2, y: 0.5 }, { id: 'worse', x: 'a', y: 0 }, { x: 0.1, y: 0.1 }] })
    expect(ghosts().map((g) => g.dataset.ghost)).toEqual(['ok'])
    act(() => socket.drop(1006))

    expect(ghosts()).toHaveLength(0)
  })

  it('never draws them in a past view', async () => {
    history.replaceState(null, '', '/?at=2026-12-12T23:59:59.999Z')
    const { socket } = await connect({ notesAt: (at) => ({ body: { at, notes: [] } }) })
    await screen.findByRole('button', { name: /people in the kitchen/ })

    receive(socket, { type: 'cursors', cursors: [{ id: 'aaaa', x: 0.25, y: 0.5 }] })

    expect(ghosts()).toHaveLength(0)
  })
})

describe('stays quiet on the fridge', () => {
  it('shows no hint of which note is going to fall', async () => {
    const { socket } = await connect({ notes: { body: notesBody([makeNote('a', 6.9 * 24 * HOURS)]) } })
    const a = await screen.findByRole('article', { name: 'body a' })

    receive(socket, { type: 'presence', count: 4 })

    expect(within(a).queryAllByRole('button')).toHaveLength(0)
    expect(document.querySelectorAll('.note--fall, .note--fade')).toHaveLength(0)
    expect(screen.queryByText(/fall/i)).toBeNull()
  })
})

describe('a note removed by moderation leaves the memories too', () => {
  const PAST = '2026-12-12T23:59:59.999Z'
  const then = (ids: string[]) =>
    ids.map((id, i) => makeNote(id, 10 * HOURS, { x: 0.2 + 0.3 * i }))

  it('takes the note out of the past view on screen at once, with no fade, and keeps the others', async () => {
    history.replaceState(null, '', `/?at=${PAST}`)
    let hidden = false
    const { socket } = await connect({ notesAt: (at) => ({ body: { at, notes: then(hidden ? ['q'] : ['p', 'q']) } }) })
    await screen.findByRole('article', { name: 'body p' })

    hidden = true
    receive(socket, { type: 'note.hidden', id: 'p' })

    await waitFor(() => expect(notesOnScreen()).toEqual(['body q']))
    expect(document.querySelectorAll('.note--fade, .note--fall')).toHaveLength(0)
  })

  it('never shows it when the past view was already being read as the event arrived', async () => {
    history.replaceState(null, '', `/?at=${PAST}`)
    let hidden = false
    let reads = 0
    let answerFirst: () => void = () => {}
    const { socket } = await connect({
      notesAt: (at) => {
        reads += 1
        // The first answer was read before the note was hidden and arrives after the event.
        if (reads === 1) return new Promise((resolve) => (answerFirst = () => resolve({ body: { at, notes: then(['p', 'q']) } })))
        return { body: { at, notes: then(hidden ? ['q'] : ['p', 'q']) } }
      },
    })
    await waitFor(() => expect(reads).toBe(1))

    hidden = true
    receive(socket, { type: 'note.hidden', id: 'p' })
    await act(async () => answerFirst())

    await screen.findByRole('article', { name: 'body q' })
    await waitFor(() => expect(reads).toBeGreaterThan(1))
    expect(notesOnScreen()).toEqual(['body q'])
  })

  it('takes the note out of its day in the calendar that is open', async () => {
    let count = 3
    const { socket } = await connect({
      notes: { body: notesBody([makeNote('a', HOURS)]) },
      calendar: (month) => ({
        body: { days: [{ date: `${month}-12`, note_count: count, visitors: 5 }] },
      }),
    })
    await screen.findByRole('article', { name: 'body a' })
    fireEvent.click(screen.getByRole('button', { name: /Memories · travel to another day/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Memories · Date/Time Properties' })
    await within(dialog).findByRole('gridcell', { name: '12 December, 3 notes' })

    count = 2
    receive(socket, { type: 'note.hidden', id: 'a' })

    expect(await within(dialog).findByRole('gridcell', { name: '12 December, 2 notes' })).toBeTruthy()
  })
})

describe('a note withdrawn by its owner leaves every view, like one removed by moderation', () => {
  const PAST = '2026-12-12T23:59:59.999Z'
  const then = (ids: string[]) => ids.map((id, i) => makeNote(id, 10 * HOURS, { x: 0.2 + 0.3 * i }))
  beforeEach(() => useOwnNotes.setState({ keys: {} }))

  it('is a message the client reads, and refuses one without a note id', () => {
    expect(parseMessage(JSON.stringify({ type: 'note.withdrawn', id: 'a' }))).toStrictEqual({ type: 'note.withdrawn', id: 'a' })
    expect(parseMessage(JSON.stringify({ type: 'note.withdrawn' }))).toBeNull()
    expect(parseMessage(JSON.stringify({ type: 'note.withdrawn', id: 7 }))).toBeNull()
  })

  it.each([
    [false, 'note--fall'],
    [true, 'note--fade'],
  ])('animates a withdrawal with %s reduced motion as %s and moves the capacity count once', async (reduce, animation) => {
    if (reduce) vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }))
    const { socket } = await connect({ notes: { body: notesBody([makeNote('a', HOURS), makeNote('b', HOURS, { x: 0.2 })]) } })
    const a = await screen.findByRole('article', { name: 'body a' })
    await screen.findByText('Room for 148 more notes')
    fireEvent.mouseEnter(a)
    expect(within(a).getByRole('button', { name: 'Share this note' })).toBeTruthy()

    receive(socket, { type: 'note.withdrawn', id: 'a' })

    expect(a.classList.contains(animation)).toBe(true)
    expect(a.classList.contains(reduce ? 'note--fall' : 'note--fade')).toBe(false)
    expect(within(a).queryAllByRole('button')).toHaveLength(0)
    expect(a.tabIndex).toBe(-1)
    expect(await screen.findByText('Room for 149 more notes')).toBeTruthy()

    receive(socket, { type: 'note.withdrawn', id: 'a' })

    expect(document.querySelectorAll('.note--fade, .note--fall')).toHaveLength(1)
    expect(screen.getByRole('article', { name: 'body a' })).toBe(a)
    expect(a.classList.contains(animation)).toBe(true)
    expect(screen.getByText('Room for 149 more notes')).toBeTruthy()
    fireEvent.animationEnd(a)
    await waitFor(() => expect(notesOnScreen()).toEqual(['body b']))

    receive(socket, { type: 'note.withdrawn', id: 'a' })

    expect(notesOnScreen()).toEqual(['body b'])
    expect(screen.getByText('Room for 149 more notes')).toBeTruthy()
  })

  it('takes the note out of the memory on screen at once, with no fade', async () => {
    history.replaceState(null, '', `/?at=${PAST}`)
    let withdrawn = false
    const { socket } = await connect({ notesAt: (at) => ({ body: { at, notes: then(withdrawn ? ['q'] : ['p', 'q']) } }) })
    await screen.findByRole('article', { name: 'body p' })

    withdrawn = true
    receive(socket, { type: 'note.withdrawn', id: 'p' })

    await waitFor(() => expect(notesOnScreen()).toEqual(['body q']))
    expect(document.querySelectorAll('.note--fade, .note--fall')).toHaveLength(0)
  })

  it('never shows it when the memory was being read as the event arrived', async () => {
    history.replaceState(null, '', `/?at=${PAST}`)
    let withdrawn = false
    let reads = 0
    let answerFirst: () => void = () => {}
    const { socket } = await connect({
      notesAt: (at) => {
        reads += 1
        if (reads === 1) return new Promise((resolve) => (answerFirst = () => resolve({ body: { at, notes: then(['p', 'q']) } })))
        return { body: { at, notes: then(withdrawn ? ['q'] : ['p', 'q']) } }
      },
    })
    await waitFor(() => expect(reads).toBe(1))

    withdrawn = true
    receive(socket, { type: 'note.withdrawn', id: 'p' })
    await act(async () => answerFirst())

    await screen.findByRole('article', { name: 'body q' })
    await waitFor(() => expect(reads).toBeGreaterThan(1))
    expect(notesOnScreen()).toEqual(['body q'])
  })

  it('takes the note out of its day in the calendar that is open', async () => {
    let count = 3
    const { socket } = await connect({
      notes: { body: notesBody([makeNote('a', HOURS)]) },
      calendar: (month) => ({ body: { days: [{ date: `${month}-12`, note_count: count, visitors: 5 }] } }),
    })
    await screen.findByRole('article', { name: 'body a' })
    fireEvent.click(screen.getByRole('button', { name: /Memories · travel to another day/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Memories · Date/Time Properties' })
    await within(dialog).findByRole('gridcell', { name: '12 December, 3 notes' })

    count = 2
    receive(socket, { type: 'note.withdrawn', id: 'a' })

    expect(await within(dialog).findByRole('gridcell', { name: '12 December, 2 notes' })).toBeTruthy()
  })

  it.each(['note.hidden', 'note.withdrawn'] as const)('%s drops the note from a cached share view and keeps the other', (type) => {
    const qc = new QueryClient()
    qc.setQueryData(['share-view', 'global', 'at=1'], notesBody([makeNote('a', HOURS), makeNote('b', HOURS)]))

    applyNoteEvent(qc, { type, id: 'a' })

    expect(qc.getQueryData<{ notes: Note[] }>(['share-view', 'global', 'at=1'])!.notes.map((n) => n.id)).toEqual(['b'])
  })

  it.each(['note.fallen', 'note.hidden', 'note.withdrawn'] as const)('%s makes this browser forget the key of that note', (type) => {
    rememberOwnNote('a', 'KEY-A', new Date(NOW.getTime() + HOURS).toISOString())
    rememberOwnNote('b', 'KEY-B', new Date(NOW.getTime() + HOURS).toISOString())

    applyNoteEvent(new QueryClient(), { type, id: 'a' })

    expect(ownNoteKey('a')).toBeNull()
    expect(ownNoteKey('b')).toBe('KEY-B')
  })
})

describe('a prepared share picture never outlives a note that left the fridge (L14)', () => {
  const PATH = '/api/fridges/global/share/image?note=a&format=square'
  const png = () => new File([new Blob(['png'], { type: 'image/png' })], 'fridge-notes-square.png', { type: 'image/png' })

  /** The query an open share dialog holds for one picture (ShareDialog.tsx): never fetched by itself, kept while open. */
  function openDialogQuery(qc: QueryClient, queryFn: () => Promise<File>) {
    const observer = new QueryObserver(qc, {
      queryKey: ['share-png', PATH], queryFn, enabled: false, retry: false, staleTime: Infinity, gcTime: 0,
    })
    return { observer, stop: observer.subscribe(() => undefined) }
  }

  it.each(['note.hidden', 'note.withdrawn'] as const)('%s clears the picture an open dialog already prepared', async (type) => {
    const qc = new QueryClient()
    const { observer, stop } = openDialogQuery(qc, async () => png())
    await observer.refetch()
    expect(observer.getCurrentResult().data).toBeInstanceOf(File)

    applyNoteEvent(qc, { type, id: 'a' })

    await vi.waitFor(() => expect(observer.getCurrentResult().data).toBeUndefined())
    expect(qc.getQueryData(['share-png', PATH])).toBeUndefined()
    expect(observer.getCurrentResult().isPending).toBe(true)
    stop()
  })

  it.each(['note.hidden', 'note.withdrawn'] as const)('%s drops a picture still being prepared instead of keeping its answer', async (type) => {
    const qc = new QueryClient()
    let finish: (file: File) => void = () => undefined
    const { observer, stop } = openDialogQuery(qc, () => new Promise<File>((resolve) => (finish = resolve)))
    void observer.refetch()
    await vi.waitFor(() => expect(observer.getCurrentResult().fetchStatus).toBe('fetching'))

    applyNoteEvent(qc, { type, id: 'a' })
    await vi.waitFor(() => expect(observer.getCurrentResult().fetchStatus).toBe('idle'))
    finish(png())
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(observer.getCurrentResult().data).toBeUndefined()
    stop()
  })
})
