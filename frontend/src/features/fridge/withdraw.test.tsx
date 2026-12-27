import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import App from '../../App'
import { ownNoteKey, rememberOwnNote, useOwnNotes } from '../../store/ownNotes'
import { useTimeTravel } from '../../store/timeTravel'
import { useWithdraw } from '../../store/withdraw'
import { HOURS, NOW, makeNote, mockApi, notesBody } from '../../test/fixtures'
import { MockSocket, lastSocket } from '../../test/mockSocket'

const KEY = 'KEY-AAAA-secret-1234'
const OTHER_KEY = 'KEY-BBBB-secret-5678'
const EXPIRES = new Date(NOW.getTime() + 24 * HOURS).toISOString()

type Answer = { status: number; body?: unknown }
type Call = [url: string, init: RequestInit | undefined]

beforeEach(() => {
  localStorage.clear()
  useOwnNotes.setState({ keys: {} })
  useWithdraw.setState(useWithdraw.getInitialState(), true)
})

/** A fridge with note "a" (this browser's) and "b" (someone else's); DELETE is answered by `answer`, every request is recorded. */
async function fridgeWith(answer: (id: string, key: string | null) => Answer | Promise<Answer> = () => ({ status: 204 }), options: Parameters<typeof mockApi>[0] = {}) {
  rememberOwnNote('a', KEY, EXPIRES)
  rememberOwnNote('x-not-shown', OTHER_KEY, EXPIRES)
  const inner = mockApi({ notes: { body: notesBody([makeNote('a', HOURS), makeNote('b', HOURS, { x: 0.2 })]) }, ...options }) as unknown as typeof fetch
  const calls: Call[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push([String(url), init])
    if (init?.method !== 'DELETE') return inner(url, init)
    const id = /\/notes\/([^/]+)$/.exec(String(url))?.[1] ?? ''
    const reply = await answer(id, new Headers(init.headers).get('X-Withdraw-Key'))
    return reply.status === 204 ? new Response(null, { status: 204 }) : Response.json(reply.body, { status: reply.status })
  })
  render(<App />)
  const note = await screen.findByRole('article', { name: 'body a' })
  return { calls, note, deletes: () => calls.filter(([, init]) => init?.method === 'DELETE') }
}

const trash = (note: HTMLElement) => within(note).queryByRole('button', { name: 'Withdraw my note' })

async function openDialog(note: HTMLElement) {
  fireEvent.mouseEnter(note)
  fireEvent.click(trash(note)!)
  return screen.findByRole('dialog', { name: 'Withdraw note' })
}

const confirmButton = (dialog: HTMLElement, name = 'Withdraw') => within(dialog).getByRole('button', { name })

describe('the trash icon on the fridge', () => {
  it('shows on the note this browser pinned, once revealed, and on no other note', async () => {
    const { note } = await fridgeWith()
    const other = screen.getByRole('article', { name: 'body b' })

    expect(trash(note)).toBeNull()
    fireEvent.mouseEnter(note)
    fireEvent.mouseEnter(other)

    expect(trash(note)).not.toBeNull()
    expect(trash(other)).toBeNull()
    expect(document.querySelectorAll('.note__act--withdraw')).toHaveLength(1)
    fireEvent.mouseLeave(note)
    expect(trash(note)).toBeNull()
  })

  it('is not offered on a memory, which is read-only, even for a note of this browser', async () => {
    history.replaceState(null, '', '/?at=2026-12-12T23:59:59.999Z')
    rememberOwnNote('a', KEY, EXPIRES)
    mockApi({ notesAt: (at) => ({ body: { at, notes: [makeNote('a', 10 * HOURS)] } }) })
    render(<App />)
    const note = await screen.findByRole('article', { name: 'body a' })

    fireEvent.mouseEnter(note)

    expect(within(note).getByRole('button', { name: 'Share this note' })).toBeTruthy()
    expect(trash(note)).toBeNull()
  })

  it('is not on the share cards, which paint the notes without controls, even for a note of this browser', async () => {
    history.replaceState(null, '', `/_render/share?at=${encodeURIComponent(NOW.toISOString())}&format=square`)
    rememberOwnNote('a', KEY, EXPIRES)
    mockApi({
      shareView: () => ({ body: { at: NOW.toISOString(), notes: [makeNote('a', HOURS)] } }),
      visitors: () => ({ body: { date: '2026-12-22', count: 4 } }),
    })
    render(<App />)
    const note = await screen.findByRole('article', { name: 'body a' })

    fireEvent.mouseEnter(note)
    fireEvent.focus(note)

    expect(note.closest('main.share-card')).not.toBeNull()
    expect(within(note).queryAllByRole('button')).toHaveLength(0)
    expect(document.querySelector('.note__act--withdraw')).toBeNull()
  })
})

describe('withdrawing a note', () => {
  it('asks first, in a dialog with the focus on the safe button, and cancelling leaves everything as it was', async () => {
    const { note, deletes } = await fridgeWith()

    const dialog = await openDialog(note)
    expect(within(dialog).getByText(/cannot be undone/)).toBeTruthy()
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Keep it' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(deletes()).toHaveLength(0)
    expect(document.activeElement).toBe(note)
    expect(ownNoteKey('a')).toBe(KEY)
    expect(screen.getByRole('article', { name: 'body a' })).toBe(note)
  })

  it('closes with Escape, and keeps Tab inside while open', async () => {
    const { note, deletes } = await fridgeWith()
    const dialog = await openDialog(note)
    const first = within(dialog).getByRole('button', { name: 'Close' })
    const last = within(dialog).getByRole('button', { name: 'Keep it' })

    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(dialog, { key: 'Escape' })

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(deletes()).toHaveLength(0)
    expect(document.activeElement).toBe(note)
  })

  it('is put away when the visitor goes to a memory', async () => {
    const { note } = await fridgeWith()
    await openDialog(note)

    act(() => useTimeTravel.getState().setAt('2026-12-12T23:59:59.999Z'))

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('sends DELETE with the key only in the X-Withdraw-Key header, takes the note off the fridge at once and forgets the key', async () => {
    const { note, deletes } = await fridgeWith()
    await screen.findByText('Room for 148 more notes')
    const dialog = await openDialog(note)

    fireEvent.click(confirmButton(dialog))

    await waitFor(() => expect(screen.queryByRole('article', { name: 'body a' })).toBeNull())
    expect(deletes()).toHaveLength(1)
    const [url, init] = deletes()[0]
    expect(url).toBe('/api/fridges/global/notes/a')
    expect(new Headers(init!.headers).get('X-Withdraw-Key')).toBe(KEY)
    expect(init!.body).toBeUndefined()
    expect(url).not.toContain(KEY)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.querySelectorAll('.note--fade, .note--fall')).toHaveLength(0)
    expect(screen.getByRole('article', { name: 'body b' })).toBeTruthy()
    expect(screen.getByText('Room for 149 more notes')).toBeTruthy()
    expect(screen.getByText('Your note was withdrawn.')).toBeTruthy()
    expect(document.activeElement).toBe(document.getElementById('fridge'))
    expect(ownNoteKey('a')).toBeNull()
    expect(localStorage.getItem('fridge-notes:own-notes')).not.toContain(KEY)
    expect(ownNoteKey('x-not-shown')).toBe(OTHER_KEY)
  })

  it('counts the note once when the live feed announces the withdrawal afterwards', async () => {
    await fridgeWith()
    await screen.findByText('Room for 148 more notes')
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))
    act(() => lastSocket().open())
    const note = screen.getByRole('article', { name: 'body a' })
    fireEvent.click(confirmButton(await openDialog(note)))
    await waitFor(() => expect(screen.queryByRole('article', { name: 'body a' })).toBeNull())

    act(() => lastSocket().receive({ type: 'note.withdrawn', id: 'a' }))

    expect(screen.getByText('Room for 149 more notes')).toBeTruthy()
    expect(screen.getByRole('article', { name: 'body b' })).toBeTruthy()
  })

  it('does not send twice while the first request is in flight', async () => {
    let release: () => void = () => {}
    const { note, deletes } = await fridgeWith(() => new Promise((resolve) => (release = () => resolve({ status: 204 }))))
    const dialog = await openDialog(note)
    const button = confirmButton(dialog)

    fireEvent.click(button)
    fireEvent.click(button)
    await waitFor(() => expect(deletes()).toHaveLength(1))
    expect(within(dialog).getByRole('button', { name: 'Withdrawing…' })).toBeTruthy()
    await act(async () => release())

    expect(deletes()).toHaveLength(1)
  })

  it('sends the key nowhere but that header: not in another request, the page, the console or a cache', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'info'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')]
    const { note, calls } = await fridgeWith()
    fireEvent.click(confirmButton(await openDialog(note)))
    await waitFor(() => expect(screen.queryByRole('article', { name: 'body a' })).toBeNull())

    for (const [url, init] of calls) {
      const header = new Headers(init?.headers).get('X-Withdraw-Key')
      const rest = JSON.stringify([url, init?.body, [...new Headers(init?.headers)].filter(([name]) => name !== 'x-withdraw-key')])
      expect(rest).not.toContain(KEY)
      expect(rest).not.toContain(OTHER_KEY)
      expect(header === null || init?.method === 'DELETE').toBe(true)
    }
    expect(document.documentElement.outerHTML).not.toContain(KEY)
    expect(logs.flatMap((spy) => spy.mock.calls).flat().join(' ')).not.toContain(KEY)
    expect(location.href).not.toContain(KEY)
  })

  describe('when it fails', () => {
    it.each([
      ['en', 403, { error: { code: 'not_your_note' } }, 'Only the browser that pinned a note can withdraw it.'],
      ['es', 403, { error: { code: 'not_your_note' } }, 'Solo el navegador que pegó una nota puede retirarla.'],
      ['en', 404, { error: { code: 'fridge_not_found' } }, 'We could not find that fridge.'],
      ['en', 500, 'oops', 'Something went wrong. Please try again.'],
    ] as const)('says what went wrong (%s, %s), keeps the dialog, the note and the key', async (lang, status, body, message) => {
      const { note } = await fridgeWith(() => ({ status, body }))
      const dialog = await openDialog(note)
      if (lang === 'es') fireEvent.click(screen.getByRole('button', { name: 'Español' }))

      fireEvent.click(confirmButton(dialog, lang === 'es' ? 'Retirar' : 'Withdraw'))

      expect((await within(dialog).findByRole('alert')).textContent).toContain(message)
      expect(screen.getByRole('dialog')).toBeTruthy()
      expect(screen.getByRole('article', { name: 'body a' })).toBe(note)
      expect(ownNoteKey('a')).toBe(KEY)
      expect(screen.getByText(lang === 'es' ? 'Caben 148 notas más' : 'Room for 148 more notes')).toBeTruthy()
    })

    it('takes a note the server no longer has off the fridge and forgets its key, saying so', async () => {
      const { note } = await fridgeWith(() => ({ status: 404, body: { error: { code: 'note_not_found' } } }))
      const dialog = await openDialog(note)

      fireEvent.click(confirmButton(dialog))

      expect((await within(dialog).findByRole('alert')).textContent).toContain('That note is no longer on the fridge.')
      expect(screen.queryByRole('article', { name: 'body a' })).toBeNull()
      expect(ownNoteKey('a')).toBeNull()
      expect(screen.getByText('Room for 149 more notes')).toBeTruthy()
    })

    it('reports a network failure and lets the visitor try again', async () => {
      let calls = 0
      const { note } = await fridgeWith(() => {
        if (++calls === 1) throw new TypeError('Failed to fetch')
        return { status: 204 }
      })
      const dialog = await openDialog(note)

      fireEvent.click(confirmButton(dialog))
      expect((await within(dialog).findByRole('alert')).textContent).toContain('We could not reach the server. Check your connection.')
      expect(ownNoteKey('a')).toBe(KEY)
      fireEvent.click(confirmButton(dialog))

      await waitFor(() => expect(screen.queryByRole('article', { name: 'body a' })).toBeNull())
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('does not call the server at all for a note whose key this browser no longer has', async () => {
      const { note, deletes } = await fridgeWith()
      const dialog = await openDialog(note)
      act(() => useOwnNotes.setState({ keys: {} }))

      fireEvent.click(confirmButton(dialog))

      expect((await within(dialog).findByRole('alert')).textContent).toContain('Only the browser that pinned a note can withdraw it.')
      expect(deletes()).toHaveLength(0)
    })
  })
})
