import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import App from '../../App'
import { HOURS, NOW, makeNote, mockApi, notesBody } from '../../test/fixtures'
import { lastSocket } from '../../test/mockSocket'

const star = { stamp: 'star', x: 0.25, y: 0.75 }
const heart = { stamp: 'heart', x: 0.1, y: 0.1 }
const latest = [heart, { ...heart, stamp: 'coffee' }, { ...heart, stamp: 'music' },
  { ...heart, stamp: 'gift' }, { ...heart, stamp: 'sun' }]
const keys = ['heart', 'star', 'smile', 'sparkles', 'sun', 'coffee', 'music', 'gift']
const at = encodeURIComponent(NOW.toISOString())
const noteId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const endpoint = `/api/fridges/global/notes/${noteId}/stamp`

function open(path = '/', stamps = latest, mine: typeof star | null = null) {
  history.replaceState(null, '', path)
  let state = { stamps, my_stamp: mine }
  const body = () => notesBody([{ ...makeNote(noteId, HOURS), ...state }])
  const api = mockApi({ notesAt: () => ({ body: body() }), shareView: () => ({ body: body() }) })
  const calls: [string, string, unknown][] = []
  const transport = vi.fn((input: string, init?: RequestInit) => {
    const method = init?.method
    if (method && input === endpoint) {
      const stamp = init.body ? JSON.parse(String(init.body)) as typeof star : null
      calls.push([method, input, stamp])
      const others = latest.filter((item) => item !== state.my_stamp)
      state = { stamps: stamp ? [...others, stamp].slice(-5) : others, my_stamp: stamp }
      return Promise.resolve(Response.json(state))
    }
    return input === '/api/fridges/global/notes' && !method
      ? Promise.resolve(Response.json(body()))
      : api(input, init)
  })
  vi.stubGlobal('fetch', transport)
  render(<App />)
  return { calls, transport, setLive: (next: typeof state) => { state = next } }
}

const note = () => screen.findByRole('article', { name: `body ${noteId}` })
const stampsIn = (article: HTMLElement) => within(article).queryAllByRole('img', { name: / stamp$/ })
const names = (article: HTMLElement) => stampsIn(article).map((mark) => mark.getAttribute('aria-label'))
const button = (article: HTMLElement, name: string) => within(article).getByRole('button', { name })

function pointAt(target: HTMLElement, x: number, y: number) {
  // jsdom has no layout: model a paper at (10, 20) with a 180×90 viewport rect under 90% zoom.
  Object.defineProperty(target.querySelector('svg'), 'getScreenCTM', { value: () => ({
    inverse: () => ({ a: 1 / 180, b: 0, c: 0, d: 1 / 90, e: -10 / 180, f: -20 / 90 }),
  }) })
  const event = createEvent.click(target, { detail: 1 })
  Object.defineProperties(event, { clientX: { value: x }, clientY: { value: y } })
  fireEvent(target, event)
}

async function revealed() {
  const article = await note()
  act(() => article.focus())
  return article
}

function choose(article: HTMLElement, mark: string) {
  fireEvent.click(button(article, 'Choose a stamp'))
  fireEvent.click(button(article, mark))
  return button(article, 'Place stamp on the note')
}

describe('S2 stamps on the fridge', () => {
  it('offers eight labelled stamps on reveal, without a like action or a public count', async () => {
    const { calls } = open()
    const article = await note()
    expect(within(article).queryByRole('button')).toBeNull()
    expect(names(article)).toEqual(['Heart stamp', 'Coffee stamp', 'Music stamp', 'Gift stamp', 'Sun stamp'])
    fireEvent.mouseEnter(article)
    expect(within(article).getAllByRole('button').map((control) => control.getAttribute('aria-label')))
      .toEqual(['Choose a stamp', 'Share this note', 'Report this note'])
    expect(article.textContent).not.toMatch(/like|♥|\b5\b/i)
    fireEvent.click(button(article, 'Choose a stamp'))
    const palette = within(article).getByRole('group', { name: 'Choose a stamp' })
    expect(within(palette).getAllByRole('button').map((control) => control.getAttribute('aria-label')?.toLowerCase()))
      .toEqual(keys)
    expect(new Set(within(palette).getAllByRole('button').map((control) =>
      control.querySelector('svg')?.style.color)).size).toBe(8)
    expect(calls).toEqual([])
  })

  it('accepts placement on a full note, changes and moves the same stamp, and removes it', async () => {
    const { calls, transport } = open()
    const article = await revealed()
    document.documentElement.dataset.uiScale = '0.9'
    const place = choose(article, 'Star')
    pointAt(place, 55, 87.5)
    await waitFor(() => expect(names(article)).toEqual(['Coffee stamp', 'Music stamp', 'Gift stamp', 'Sun stamp', 'Star stamp']))
    expect(stampsIn(article).at(-1)?.getAttribute('style')).toContain('left: 25%; top: 75%')
    expect(calls).toEqual([['PUT', endpoint, star]])

    const move = choose(article, 'Smile')
    pointAt(move, 154, 38)
    await waitFor(() => expect(names(article)).toEqual(['Coffee stamp', 'Music stamp', 'Gift stamp', 'Sun stamp', 'Smile stamp']))
    expect(calls.at(-1)).toEqual(['PUT', endpoint, { stamp: 'smile', x: 0.8, y: 0.2 }])

    fireEvent.click(button(article, 'Choose a stamp'))
    fireEvent.click(button(article, 'Remove my stamp'))
    await waitFor(() => expect(names(article)).toEqual(['Heart stamp', 'Coffee stamp', 'Music stamp', 'Gift stamp', 'Sun stamp']))
    expect(calls.at(-1)).toEqual(['DELETE', endpoint, null])
    expect(calls).toHaveLength(3)
    expect(transport.mock.calls.some(([url]) => url.endsWith('/like'))).toBe(false)
    fireEvent.click(button(article, 'Choose a stamp'))
    expect(within(article).queryByRole('button', { name: 'Remove my stamp' })).toBeNull()
  })

  it('moves focus to the named placement control for keyboard activation and uses the centre', async () => {
    const { calls } = open()
    const article = await revealed()
    const trigger = button(article, 'Choose a stamp')
    fireEvent.click(trigger, { detail: 0 })
    expect(document.activeElement).toBe(button(article, 'Heart'))
    act(() => button(article, 'Star').focus())
    fireEvent.click(button(article, 'Star'), { detail: 0 })
    const place = button(article, 'Place stamp on the note')
    expect(document.activeElement).toBe(place)
    fireEvent.keyDown(place, { key: 'Escape' })
    expect(document.activeElement).toBe(trigger)
    expect(calls).toEqual([])
    fireEvent.click(choose(article, 'Star'), { detail: 0 })
    await waitFor(() => expect(names(article)).toContain('Star stamp'))
    expect(calls).toEqual([['PUT', endpoint, { stamp: 'star', x: 0.5, y: 0.5 }]])
    expect(document.activeElement).toBe(trigger)
  })

  it('keeps a displaced own stamp locally without exceeding five or trusting a private field on the socket', async () => {
    const { setLive, transport } = open('/', [star, ...latest.slice(0, 4)], star)
    const article = await note()
    expect(names(article)).toEqual(['Star stamp', 'Heart stamp', 'Coffee stamp', 'Music stamp', 'Gift stamp'])
    setLive({ stamps: latest, my_stamp: star })
    act(() => lastSocket().receive({ type: 'note.stamps', id: noteId, stamps: latest, my_stamp: { ...heart, stamp: 'sparkles' } }))
    await waitFor(() => {
      expect(transport.mock.calls.filter(([url]) => url === '/api/fridges/global/notes')).toHaveLength(2)
      expect(names(article)).toEqual(['Star stamp', 'Coffee stamp', 'Music stamp', 'Gift stamp', 'Sun stamp'])
    })
    act(() => lastSocket().receive({ type: 'note.likes', id: noteId, like_count: 999 }))
    expect(names(article)).toHaveLength(5)
    expect(article.textContent).not.toContain('999')
  })

  it.each([`/?at=${at}`, `/n/${noteId}`, `/_render/share?at=${at}&format=wide`])(
    'renders only public stamps with no reaction totals or stamp controls at %s', async (path) => {
      const { transport, calls } = open(path, latest, star)
      const article = await revealed()
      fireEvent.mouseEnter(article)
      fireEvent.click(article)
      expect(names(article)).toEqual(['Heart stamp', 'Coffee stamp', 'Music stamp', 'Gift stamp', 'Sun stamp'])
      expect(within(article).queryByRole('button', { name: /stamp|like/i })).toBeNull()
      expect(document.querySelector('.hrt')).toBeNull()
      expect(calls).toEqual([])
      expect(transport.mock.calls.some(([, init]) => init?.method)).toBe(false)
    },
  )
})
