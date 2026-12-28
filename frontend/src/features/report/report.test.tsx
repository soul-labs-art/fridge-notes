import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import App from '../../App'
import { HOURS, makeNote, mockApi, notesBody, reported } from '../../test/fixtures'
import { MockSocket, lastSocket } from '../../test/mockSocket'

const two = () => notesBody([makeNote('a', HOURS), makeNote('b', HOURS, { x: 0.2 })])

async function fridgeWith(options: Parameters<typeof mockApi>[0] = {}) {
  const fetchMock = mockApi({ notes: { body: two() }, ...options })
  render(<App />)
  const note = await screen.findByRole('article', { name: 'body a' })
  return { fetchMock, note }
}

const reportButton = (note: HTMLElement) => within(note).queryByRole('button', { name: 'Report this note' })

async function openDialog(note: HTMLElement) {
  fireEvent.mouseEnter(note)
  fireEvent.click(within(note).getByRole('button', { name: 'Report this note' }))
  return screen.findByRole('dialog', { name: 'Report note' })
}

describe('on-note actions follow hover, focus and touch (L35)', () => {
  it('are not there at rest, appear on hover and go when the pointer leaves', async () => {
    const { note } = await fridgeWith()
    expect(reportButton(note)).toBeNull()

    fireEvent.mouseEnter(note)
    expect(reportButton(note)).toBeTruthy()
    fireEvent.mouseLeave(note)

    expect(reportButton(note)).toBeNull()
  })

  it('appear with keyboard focus on or within the note, and go when focus leaves it', async () => {
    const { note } = await fridgeWith()

    fireEvent.focus(note)
    const button = reportButton(note)!
    expect(button).toBeTruthy()
    fireEvent.blur(note, { relatedTarget: button })
    expect(reportButton(note)).toBeTruthy()
    fireEvent.focus(button)
    fireEvent.blur(button, { relatedTarget: document.body })

    expect(reportButton(note)).toBeNull()
  })

  it('stay after a touch tap until the next tap elsewhere', async () => {
    const { note } = await fridgeWith()
    const other = screen.getByRole('article', { name: 'body b' })

    fireEvent.pointerDown(note, { pointerId: 5, pointerType: 'touch' })
    expect(reportButton(note)).toBeNull()
    fireEvent.pointerUp(note, { pointerId: 5, pointerType: 'touch' })
    expect(reportButton(note)).toBeTruthy()
    fireEvent.mouseLeave(note)
    expect(reportButton(note)).toBeTruthy()
    fireEvent.pointerDown(within(note).getByRole('button', { name: 'Report this note' }), { pointerId: 5, pointerType: 'touch' })
    expect(reportButton(note)).toBeTruthy()
    fireEvent.pointerDown(other, { pointerId: 5, pointerType: 'touch' })
    fireEvent.pointerUp(other, { pointerId: 5, pointerType: 'touch' })

    expect(reportButton(note)).toBeNull()
    expect(reportButton(other)).toBeTruthy()
    fireEvent.pointerDown(document.body, { pointerId: 5, pointerType: 'touch' })
    expect(reportButton(other)).toBeNull()
  })

  it('go on a touch elsewhere on the fridge even if a button of the note kept the focus', async () => {
    const { note } = await fridgeWith()
    const touch = { pointerId: 5, pointerType: 'touch' }
    fireEvent.pointerDown(note, touch)
    fireEvent.pointerUp(note, touch)
    act(() => reportButton(note)!.focus())

    const fridge = document.getElementById('fridge')!
    fireEvent.pointerDown(fridge, touch)
    fireEvent.pointerUp(fridge, touch)

    expect(reportButton(note)).toBeNull()
  })

  it('announces a refused stamp without changing the note or losing the placement', async () => {
    const { fetchMock, note } = await fridgeWith()
    let refuse: (reason: Error) => void = () => undefined
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      url.endsWith('/stamp') ? new Promise((_, reject) => { refuse = reject }) : (fetchMock as unknown as typeof fetch)(url, init))
    fireEvent.mouseEnter(note)
    fireEvent.click(within(note).getByRole('button', { name: 'Choose a stamp' }))
    fireEvent.click(within(note).getByRole('button', { name: 'Heart' }))
    const target = within(note).getByRole('button', { name: 'Place stamp on the note' })
    const reads = fetchMock.mock.calls.length
    fireEvent.click(target)
    await waitFor(() => expect(target.getAttribute('aria-disabled')).toBe('true'))
    expect(within(note).queryByRole('img', { name: 'Heart stamp' })).toBeNull()
    act(() => refuse(new TypeError('Failed to fetch')))

    expect((await within(note).findByRole('status')).textContent).toBeTruthy()
    expect(target.getAttribute('aria-disabled')).toBe('false')
    expect(document.activeElement).toBe(target)
    expect(within(note).queryByRole('img', { name: 'Heart stamp' })).toBeNull()
    expect(fetchMock.mock.calls).toHaveLength(reads)
  })

  it('never change the note or call the server just by being revealed', async () => {
    const { fetchMock, note } = await fridgeWith()
    const before = note.outerHTML.replace(/<div class="note__actions">.*?<\/div>/, '')
    const calls = fetchMock.mock.calls.length

    fireEvent.mouseEnter(note)
    fireEvent.focus(note)
    fireEvent.pointerDown(note, { pointerType: 'touch' })
    fireEvent.mouseLeave(note)
    fireEvent.pointerDown(document.body, { pointerType: 'touch' })
    fireEvent.blur(note, { relatedTarget: document.body })

    expect(fetchMock.mock.calls).toHaveLength(calls)
    expect(note.outerHTML).toBe(before)
    expect(within(note).getByText('body a')).toBeTruthy()
  })

  it('keeps sharing and reporting together in the end actions', async () => {
    const { note } = await fridgeWith()

    fireEvent.mouseEnter(note)

    const actions = note.querySelector('.note__actions')!
    expect(Array.from(actions.querySelectorAll('.note__end-actions button'), button => button.getAttribute('aria-label')))
      .toEqual(['Share this note', 'Report this note'])
    expect(note.lastElementChild).toBe(actions)
  })
})

describe('reporting a note', () => {
  it('keeps a newer confirmation open when an earlier report finishes', async () => {
    let finish!: (value: { status: number; body: { hidden: boolean } }) => void
    const response = new Promise<{ status: number; body: { hidden: boolean } }>((resolve) => { finish = resolve })
    const { note } = await fridgeWith({ report: () => response })
    const first = await openDialog(note)
    fireEvent.click(within(first).getByRole('button', { name: 'Report' }))
    fireEvent.click(within(first).getByRole('button', { name: 'Cancel' }))

    const second = await openDialog(screen.getByRole('article', { name: 'body b' }))
    await act(async () => finish({ status: 202, body: { hidden: false } }))

    expect(second.isConnected).toBe(true)
    expect(within(second).getByRole('button', { name: 'Report' })).toBeTruthy()
  })

  it('asks first, and cancelling leaves everything as it was', async () => {
    const { fetchMock, note } = await fridgeWith()

    const dialog = await openDialog(note)
    expect(within(dialog).getByText(/Report this note as inappropriate/)).toBeTruthy()
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(reported(fetchMock)).toEqual([])
    expect(document.activeElement).toBe(note)
  })

  it('closes with Escape and keeps Tab inside', async () => {
    const { note } = await fridgeWith()
    const dialog = await openDialog(note)
    const first = within(dialog).getByRole('button', { name: 'Close' })
    const last = within(dialog).getByRole('button', { name: 'Cancel' })

    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
    fireEvent.keyDown(dialog, { key: 'Escape' })

    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('posts the report with no body and takes a note the server hid off the fridge with a fade', async () => {
    const { fetchMock, note } = await fridgeWith({ report: () => ({ status: 202, body: { hidden: true } }) })
    const dialog = await openDialog(note)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Report' }))

    await waitFor(() => expect(note.classList.contains('note--fade')).toBe(true))
    expect(reported(fetchMock)).toEqual(['a'])
    const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!
    expect(call[0]).toBe('/api/fridges/global/notes/a/reports')
    expect(call[1]?.body).toBeUndefined()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('Thanks. That note is no longer on the fridge.')).toBeTruthy()
    fireEvent.animationEnd(note)
    await waitFor(() => expect(screen.queryByRole('article', { name: 'body a' })).toBeNull())
    expect(screen.getByRole('article', { name: 'body b' })).toBeTruthy()
  })

  it('thanks the visitor and keeps a note that is still under the threshold, marking it as reported', async () => {
    const { note } = await fridgeWith()
    const dialog = await openDialog(note)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Report' }))

    expect(await screen.findByText('Thanks. Your report was registered.')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(note.classList.contains('note--fade')).toBe(false)
    fireEvent.mouseEnter(note)
    expect((within(note).getByRole('button', { name: 'You reported this note' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('does not send twice while the first report is in flight', async () => {
    let release: () => void = () => {}
    const { fetchMock, note } = await fridgeWith({
      report: () => new Promise((resolve) => (release = () => resolve({ status: 202, body: { hidden: false } }))),
    })
    const dialog = await openDialog(note)
    const confirm = within(dialog).getByRole('button', { name: 'Report' })

    fireEvent.click(confirm)
    fireEvent.click(confirm)
    await waitFor(() => expect(reported(fetchMock)).toEqual(['a']))
    await act(async () => release())

    expect(reported(fetchMock)).toEqual(['a'])
  })

  it.each([
    ['en', 429, { error: { code: 'rate_limited', retry_after: 12 } }, 'Too many requests. Try again in 12 s.'],
    ['es', 429, { error: { code: 'rate_limited', retry_after: 12 } }, 'Demasiadas solicitudes seguidas. Vuelve a intentarlo en 12 s.'],
    ['en', 404, { error: { code: 'note_not_found' } }, 'That note is no longer on the fridge.'],
    ['es', 404, { error: { code: 'note_not_found' } }, 'Esa nota ya no está en la heladera.'],
  ] as const)('says what went wrong (%s, %s) and keeps the dialog open', async (lang, status, body, message) => {
    const { note } = await fridgeWith({ report: () => ({ status, body }) })
    const dialog = await openDialog(note)
    if (lang === 'es') fireEvent.click(screen.getByRole('button', { name: 'Español' }))

    fireEvent.click(within(dialog).getByRole('button', { name: lang === 'es' ? 'Reportar' : 'Report' }))

    expect((await within(dialog).findByRole('alert')).textContent).toContain(message)
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('takes a note that is already gone off the fridge when the server says so', async () => {
    const { note } = await fridgeWith({ report: () => ({ status: 404, body: { error: { code: 'note_not_found' } } }) })
    const dialog = await openDialog(note)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Report' }))
    await within(dialog).findByRole('alert')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))

    expect(note.classList.contains('note--fade')).toBe(true)
  })

  it('reports a network failure and lets the visitor try again', async () => {
    let calls = 0
    const { note } = await fridgeWith({
      report: () => {
        if (++calls === 1) throw new TypeError('Failed to fetch')
        return { status: 202, body: { hidden: false } }
      },
    })
    const dialog = await openDialog(note)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Report' }))
    expect((await within(dialog).findByRole('alert')).textContent).toContain('We could not reach the server. Check your connection.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Report' }))

    expect(await screen.findByText('Thanks. Your report was registered.')).toBeTruthy()
  })

  it('removes a note that the live feed hides while its report dialog is open', async () => {
    const { note } = await fridgeWith()
    await openDialog(note)
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))

    act(() => lastSocket().receive({ type: 'note.hidden', id: 'a' }))

    expect(note.classList.contains('note--fade')).toBe(true)
  })
})
