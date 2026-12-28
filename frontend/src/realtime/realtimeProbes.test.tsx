import { QueryClient } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import App from '../App'
import { fridgeKey, notesKey } from '../api/queries'
import type { Fridge, Note, NotesResponse } from '../api/types'
import { pinNote } from '../features/composer/pinning'
import { useComposer } from '../store/composer'
import { useRealtime } from '../store/realtime'
import { HOURS, NOW, created, fridge, makeNote, mockApi, notesBody } from '../test/fixtures'
import { MockSocket, lastSocket } from '../test/mockSocket'
import { applyNoteEvent, finishLeaving } from './notes'
import { FridgeSocket } from './socket'

/** Fake timers for everything that tells time, with the clock at the tests' usual instant. */
function fakeTimers() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
  vi.setSystemTime(NOW)
}
const settle = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const pinned = (id: string, over: Partial<Note> = {}) => ({ type: 'note.pinned' as const, note: makeNote(id, 0, over) })

function socketWith() {
  const events = { open: vi.fn(), message: vi.fn(), closed: vi.fn() }
  const socket = new FridgeSocket('ws://localhost/ws/fridges/global', events)
  socket.start()
  return { socket, events }
}

describe('reconnect backoff', () => {
  it.each([
    [1, 1],
    [0.5, 0.75],
    [0, 0.5],
  ])('waits 0.5 s doubling to 10 s, scaled by 0.5-1 of jitter (random %s)', (random, factor) => {
    fakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(random)
    const { socket } = socketWith()

    ;[500, 1000, 2000, 4000, 8000, 10000, 10000, 10000].forEach((base, i) => {
      expect(MockSocket.instances).toHaveLength(i + 1)
      lastSocket().drop(1006)
      vi.advanceTimersByTime(base * factor - 1)
      expect(MockSocket.instances).toHaveLength(i + 1)
      vi.advanceTimersByTime(1)
      expect(MockSocket.instances).toHaveLength(i + 2)
    })
    socket.stop()
  })

  it('starts the backoff over only after a connection stayed healthy for 10 s', () => {
    fakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(1)
    const { socket } = socketWith()
    const retryAfter = (wait: number) => {
      const before = MockSocket.instances.length
      vi.advanceTimersByTime(wait - 1)
      expect(MockSocket.instances).toHaveLength(before)
      vi.advanceTimersByTime(1)
      expect(MockSocket.instances).toHaveLength(before + 1)
    }

    lastSocket().drop(1006)
    retryAfter(500)
    lastSocket().open()
    vi.advanceTimersByTime(9_999)
    lastSocket().drop(1006)
    retryAfter(1000) // not healthy long enough: the wait keeps growing
    lastSocket().open()
    vi.advanceTimersByTime(10_000)
    lastSocket().drop(1006)
    retryAfter(500) // healthy: back to the start
    socket.stop()
  })

  it.each([1006, 1011, 1012, 1013, 4400])('close code %s leaves exactly one timer: the retry', (code) => {
    fakeTimers()
    const { socket } = socketWith()

    lastSocket().drop(code)

    expect(vi.getTimerCount()).toBe(1)
    socket.stop()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each([4403, 4404, 1003, 1009])('close code %s stops for good and leaves no timers', (code) => {
    fakeTimers()
    const { events } = socketWith()

    lastSocket().drop(code)
    vi.advanceTimersByTime(60_000)

    expect(events.closed).toHaveBeenCalledWith(code, false)
    expect(vi.getTimerCount()).toBe(0)
    expect(MockSocket.instances).toHaveLength(1)
  })

  it('stopping an open socket clears its healthy-connection timer too', () => {
    fakeTimers()
    const { socket } = socketWith()
    lastSocket().open()
    expect(vi.getTimerCount()).toBe(1)

    socket.stop()

    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('what a client does not retry', () => {
  it.each([1003, 1009])('close %s stops silently and does not reconnect', (code) => {
    mockApi({})
    render(<App />)
    act(() => lastSocket().open())

    act(() => lastSocket().drop(code))

    expect(screen.queryByRole('alert')).toBeNull()
    expect(MockSocket.instances).toHaveLength(1)
  })
})

describe('events and notes read at the same time', () => {
  const client = (notes: Note[]) => {
    const qc = new QueryClient()
    qc.setQueryData(notesKey, notesBody(notes))
    qc.setQueryData(fridgeKey, { ...fridge, visible_count: notes.length })
    return qc
  }
  const ids = (qc: QueryClient) => qc.getQueryData<NotesResponse>(notesKey)!.notes.map((n) => n.id)
  const visible = (qc: QueryClient) => qc.getQueryData<Fridge>(fridgeKey)!.visible_count

  it('hidden twice and then fallen counts the note down once and fades it once', () => {
    const qc = client([makeNote('a', HOURS), makeNote('b', HOURS)])

    applyNoteEvent(qc, { type: 'note.hidden', id: 'a' })
    applyNoteEvent(qc, { type: 'note.hidden', id: 'a' })
    applyNoteEvent(qc, { type: 'note.fallen', id: 'a' })

    expect(visible(qc)).toBe(1)
    expect(useRealtime.getState().leaving).toEqual({ a: 'fade' })
    finishLeaving(qc, 'a')
    expect(ids(qc)).toEqual(['b'])
    expect(visible(qc)).toBe(1)
  })

  it.each(['event first', 'own response first'])('keeps one copy of the visitor\'s own pin (%s)', async (order) => {
    mockApi({ post: (body) => created(body, 'mine') })
    const qc = client([])
    useComposer.setState({ phase: 'placing', texts: [{ body: 'mía', x: 0.1, y: 0.1, rotation: 0, color: 'black', font: 'caveat' }] })
    const event = { type: 'note.pinned' as const, note: makeNote('mine', 0) }

    if (order === 'event first') {
      applyNoteEvent(qc, event)
      await pinNote(qc)
    } else {
      await pinNote(qc)
      applyNoteEvent(qc, event)
    }
    applyNoteEvent(qc, event)

    expect(ids(qc)).toEqual(['mine'])
    expect(visible(qc)).toBe(order === 'event first' ? 1 : 0)
  })

  it('a burst during a read costs no extra read, never blanks the fridge and loses nothing', async () => {
    fakeTimers()
    const qc = client([makeNote('a', HOURS)])
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const read = vi.fn(async () => {
      await gate
      return notesBody([makeNote('a', HOURS)])
    })
    const blank: number[] = []
    qc.getQueryCache().subscribe(() => {
      if (qc.getQueryData<NotesResponse>(notesKey)?.notes.length === 0) blank.push(1)
    })

    const reading = qc.fetchQuery({ queryKey: notesKey, queryFn: read, staleTime: 0 })
    for (let i = 0; i < 24; i++) {
      applyNoteEvent(qc, pinned(`n${i}`, { x: 0.01 * i }))
      await vi.advanceTimersByTimeAsync(50)
    }
    expect(ids(qc)).toEqual(['a'])
    release()
    await reading
    await vi.advanceTimersByTimeAsync(0)

    expect(read).toHaveBeenCalledTimes(1)
    expect(ids(qc)).toEqual(['a', ...Array.from({ length: 24 }, (_, i) => `n${i}`)])
    expect(visible(qc)).toBe(25)
    expect(blank).toEqual([])
  })

  it('on screen: 24 pins at 50 ms during a 200 ms read make at most 2 reads and the fridge is never empty', async () => {
    fakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(1)
    const server: Note[] = [makeNote('a', HOURS)]
    let reads = 0
    let slow = false
    const fetchMock = mockApi({})
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).endsWith('/notes') && !init?.method) {
        reads++
        const snapshot = [...server]
        if (slow) await new Promise((resolve) => setTimeout(resolve, 200))
        return Response.json(notesBody(snapshot))
      }
      return base(input, init)
    })
    render(<App />)
    await settle(20)
    act(() => lastSocket().open())
    expect(screen.getAllByRole('article')).toHaveLength(1)

    slow = true
    act(() => lastSocket().drop(1013))
    await settle(500)
    act(() => lastSocket().open())
    const before = reads
    for (let i = 0; i < 24; i++) {
      const note = makeNote(`n${i}`, 0, { x: 0.01 * i + 0.1 })
      server.push(note)
      act(() => lastSocket().receive({ type: 'note.pinned', note }))
      await settle(50)
      expect(screen.queryByText(/The fridge is empty/)).toBeNull()
      expect(screen.getAllByRole('article').length).toBeGreaterThanOrEqual(1)
    }
    await settle(300)

    expect(reads - before).toBeLessThanOrEqual(2)
    expect(screen.getAllByRole('article')).toHaveLength(25)
  })

  it('a pin announced while the first read is under way is not lost, and not doubled', async () => {
    fakeTimers()
    const server: Note[] = []
    const fetchMock = mockApi({})
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).endsWith('/notes') && !init?.method) {
        const snapshot = [...server]
        await new Promise((resolve) => setTimeout(resolve, 100))
        return Response.json(notesBody(snapshot))
      }
      return base(input, init)
    })
    render(<App />)
    await settle(10)
    act(() => lastSocket().open())

    const early = makeNote('early', 0)
    server.push(early)
    act(() => lastSocket().receive({ type: 'note.pinned', note: early }))
    act(() => lastSocket().receive({ type: 'note.pinned', note: early }))
    await settle(300)

    expect(screen.getAllByRole('article').map((n) => n.getAttribute('aria-label'))).toEqual(['body early'])
  })

  it('a pin announced while the notes are read again after a reconnect is not lost, and not doubled', async () => {
    fakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(1)
    const server: Note[] = [makeNote('a', HOURS)]
    let slow = false
    const fetchMock = mockApi({})
    const base = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).endsWith('/notes') && !init?.method) {
        const snapshot = [...server]
        if (slow) await new Promise((resolve) => setTimeout(resolve, 100))
        return Response.json(notesBody(snapshot))
      }
      return base(input, init)
    })
    render(<App />)
    await settle(20)
    act(() => lastSocket().open())
    slow = true
    act(() => lastSocket().drop(1012))
    await settle(500)
    act(() => lastSocket().open())

    const mid = makeNote('mid', 0, { x: 0.2 })
    act(() => lastSocket().receive({ type: 'note.pinned', note: mid }))
    server.push(mid)
    act(() => lastSocket().receive({ type: 'note.pinned', note: mid }))
    await settle(300)

    expect(screen.getAllByRole('article').map((n) => n.getAttribute('aria-label')).sort()).toEqual(['body a', 'body mid'])
  })
})

describe('timers', () => {
  it('keeps one expiry timer per note and none once the page is gone', async () => {
    fakeTimers()
    const waits = [1, 2, 3].map((h) => h * HOURS)
    const live = new Set<unknown>()
    const set = globalThis.setTimeout
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
      const id = set(fn, ms, ...rest)
      if (waits.includes(ms as number)) live.add(id)
      return id
    }) as typeof setTimeout)
    const clear = globalThis.clearTimeout
    vi.spyOn(globalThis, 'clearTimeout').mockImplementation(((id: never) => {
      live.delete(id)
      clear(id)
    }) as typeof clearTimeout)
    mockApi({
      notes: {
        body: notesBody(
          waits.map((w, i) => makeNote(`n${i}`, HOURS, { x: 0.2 * (i + 1), expires_at: new Date(NOW.getTime() + w).toISOString() })),
        ),
      },
    })
    const view = render(<App />)
    await settle(50)

    expect(screen.getAllByRole('article')).toHaveLength(3)
    expect(live.size).toBe(3)
    view.unmount()

    expect(live.size).toBe(0)
  })

  it('an expiry fall counts the capacity down like a server-driven one', async () => {
    fakeTimers()
    const soon = new Date(NOW.getTime() + 1000).toISOString()
    mockApi({ notes: { body: notesBody([makeNote('a', HOURS, { expires_at: soon }), makeNote('b', HOURS, { x: 0.2 })]) } })
    render(<App />)
    await settle(50)
    expect(screen.getByText('Room for 148 more notes')).toBeTruthy()

    await settle(1100)

    expect(screen.getByRole('article', { name: 'body a' }).classList.contains('note--fall')).toBe(true)
    expect(screen.getByText('Room for 149 more notes')).toBeTruthy()
  })

  it('the room left follows pins and falls up to full and back, in the singular too', async () => {
    mockApi({ fridge: { body: { ...fridge, visible_count: 148 } } })
    render(<App />)
    act(() => lastSocket().open())
    expect(await screen.findByText('Room for 2 more notes')).toBeTruthy()

    act(() => lastSocket().receive(pinned('p1')))
    expect(await screen.findByText('Room for 1 more note')).toBeTruthy()
    act(() => lastSocket().receive(pinned('p2', { x: 0.2 })))
    expect(await screen.findByText('The fridge is full')).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
    act(() => lastSocket().receive({ type: 'note.fallen', id: 'p1', fell_at: NOW.toISOString(), reason: 'capacity' }))
    expect(await screen.findByText('Room for 1 more note')).toBeTruthy()
  })
})

describe('presence', () => {
  it.each([
    ['en', 0, '0 people in the kitchen'],
    ['en', 1, '1 person in the kitchen'],
    ['en', 2, '2 people in the kitchen'],
    ['es', 0, '0 personas en la cocina'],
    ['es', 1, '1 persona en la cocina'],
    ['es', 2, '2 personas en la cocina'],
  ] as const)('%s %s', (lang, count, text) => {
    mockApi({})
    render(<App />)
    act(() => lastSocket().open())
    fireEvent.click(screen.getByRole('button', { name: lang === 'es' ? 'Español' : 'English' }))

    act(() => lastSocket().receive({ type: 'presence', count }))

    expect(screen.getByText(text)).toBeTruthy()
  })

  it.each([
    ['en', '— people in the kitchen'],
    ['es', '— personas en la cocina'],
  ] as const)('is a dash after a drop (%s)', (lang, dash) => {
    mockApi({})
    render(<App />)
    act(() => lastSocket().open())
    fireEvent.click(screen.getByRole('button', { name: lang === 'es' ? 'Español' : 'English' }))
    act(() => lastSocket().receive({ type: 'presence', count: 2 }))

    act(() => lastSocket().drop(1006))

    expect(screen.getByText(dash)).toBeTruthy()
  })
})

describe('ghost cursors', () => {
  const ghosts = () => Array.from(document.querySelectorAll<HTMLElement>('[data-ghost]')).map((g) => g.dataset.ghost)
  const showCursors = () => fireEvent.click(screen.getByRole('button', { name: /people in the kitchen/ }))

  it('drops positions outside 0-1 or not numbers, and keeps the rest', () => {
    mockApi({})
    render(<App />)
    act(() => lastSocket().open())
    showCursors()

    act(() =>
      lastSocket().receive({
        type: 'cursors',
        cursors: [
          { id: 'ok', x: 0, y: 1 },
          { id: 'low', x: -0.01, y: 0.5 },
          { id: 'high', x: 0.5, y: 1.0001 },
          { id: 'text', x: '0.5', y: 0.5 },
          { id: 'nan', x: null, y: 0.5 },
          { id: 7, x: 0.5, y: 0.5 },
          'junk',
          null,
        ],
      }),
    )

    expect(ghosts()).toEqual(['ok'])
  })

  it('is alive at 2.9 s and gone at 3.05 s', async () => {
    fakeTimers()
    mockApi({})
    render(<App />)
    act(() => lastSocket().open())
    await settle(10)
    showCursors()

    act(() => lastSocket().receive({ type: 'cursors', cursors: [{ id: 'g', x: 0.4, y: 0.4 }] }))
    await settle(2900)
    expect(ghosts()).toEqual(['g'])
    await settle(150)

    expect(ghosts()).toEqual([])
  })

  it('stays while it keeps moving', async () => {
    fakeTimers()
    mockApi({})
    render(<App />)
    act(() => lastSocket().open())
    await settle(10)
    showCursors()

    for (let i = 0; i < 6; i++) {
      act(() => lastSocket().receive({ type: 'cursors', cursors: [{ id: 'g', x: 0.1 * i, y: 0.4 }] }))
      await settle(1000)
    }

    expect(ghosts()).toEqual(['g'])
  })
})

describe('reports', () => {
  const open = async () => {
    const note = screen.getByRole('article', { name: 'body a' })
    fireEvent.mouseEnter(note)
    fireEvent.click(within(note).getByRole('button', { name: 'Report this note' }))
    await settle(0)
    return { note, dialog: screen.getByRole('dialog', { name: 'Report note' }) }
  }
  const boot = async (report: Parameters<typeof mockApi>[0]['report']) => {
    fakeTimers()
    const fetchMock = mockApi({ notes: { body: notesBody([makeNote('a', HOURS), makeNote('b', HOURS, { x: 0.2 })]) }, report })
    render(<App />)
    await settle(50)
    return fetchMock
  }

  it('a bare 429 with Retry-After 31 says 31 s', async () => {
    await boot(() => ({ status: 429, body: '', headers: { 'Retry-After': '31' } }))
    const { dialog } = await open()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Report' }))
    await settle(0)

    expect(within(dialog).getByRole('alert').textContent).toContain('Too many requests. Try again in 31 s.')
  })

  it('a 500 keeps the dialog open and the next click tries again', async () => {
    let calls = 0
    await boot(() => (++calls === 1 ? { status: 500, body: '<html>oops</html>' } : { status: 202, body: { hidden: false } }))
    const { dialog } = await open()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Report' }))
    await settle(0)
    expect(within(dialog).getByRole('alert').textContent).toContain('Something went wrong. Please try again.')
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Report' }))
    await settle(0)

    expect(calls).toBe(2)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('Thanks. Your report was registered.')).toBeTruthy()
  })

  it('hidden:true and then the live hidden event fade the note once and count it once', async () => {
    await boot(() => ({ status: 202, body: { hidden: true } }))
    expect(screen.getByText('Room for 148 more notes')).toBeTruthy()
    const { note, dialog } = await open()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Report' }))
    await settle(0)
    act(() => lastSocket().receive({ type: 'note.hidden', id: 'a' }))
    await settle(0)

    expect(note.classList.contains('note--fade')).toBe(true)
    expect(document.querySelectorAll('.note--fade')).toHaveLength(1)
    expect(screen.getByText('Room for 149 more notes')).toBeTruthy()
    fireEvent.animationEnd(note)
    await settle(0)
    expect(screen.queryByRole('article', { name: 'body a' })).toBeNull()
    expect(screen.getByText('Room for 149 more notes')).toBeTruthy()
  })
})
