import { QueryClient } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import App from '../../App'
import { fridgeKey, notesKey } from '../../api/queries'
import type { NoteIn } from '../../api/types'
import { useComposer } from '../../store/composer'
import { OWN_NOTES_STORAGE_KEY, ownNoteKey, useOwnNotes } from '../../store/ownNotes'
import { CATALOG, created, fridge, makeNote, mockApi, notesBody, posted } from '../../test/fixtures'
import { pinNote } from './pinning'

const CANVAS_RECT = { left: 0, top: 0, right: 360, bottom: 368, width: 360, height: 368, x: 0, y: 0, toJSON: () => ({}) }
const NO_RECT = { ...CANVAS_RECT, right: 0, bottom: 0, width: 0, height: 0 }

beforeEach(() => {
  // jsdom has no layout: the note canvas is a 360x368 box at the origin, so client px = canvas px.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('aria-label') === 'Note canvas' ? CANVAS_RECT : NO_RECT
  })
})

const at = (nx: number, ny: number) => ({ clientX: nx * 360, clientY: ny * 368 })

/** The tab works at once; the tools need the catalog, which the fridge waits for too. */
async function openComposer() {
  await waitFor(() => expect(screen.queryByText('Loading the fridge…')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'New note' }))
  return screen.getByRole('complementary', { name: 'New note' })
}

const canvas = () => screen.getByRole('group', { name: 'Note canvas' })
const textBox = () => screen.getByRole('textbox', { name: 'Note text' }) as HTMLTextAreaElement
const pinButton = () => screen.getByRole('button', { name: 'Pin it on the fridge' }) as HTMLButtonElement
const overlay = () => screen.getByRole('group', { name: 'Note to pin' })
const confirm = () => screen.getByRole('button', { name: /Pin here/ }) as HTMLButtonElement
const tool = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const type = (value: string) => fireEvent.change(textBox(), { target: { value } })

function stroke(points: [number, number][]) {
  const el = canvas()
  fireEvent.pointerDown(el, { pointerId: 1, button: 0, ...at(...points[0]) })
  for (const p of points.slice(1)) fireEvent.pointerMove(el, { pointerId: 1, ...at(...p) })
  fireEvent.pointerUp(el, { pointerId: 1, ...at(...points[points.length - 1]) })
}

function tap(nx: number, ny: number) {
  fireEvent.pointerDown(canvas(), { pointerId: 1, button: 0, ...at(nx, ny) })
  fireEvent.pointerUp(canvas(), { pointerId: 1, ...at(nx, ny) })
}

function choose(combobox: RegExp, option: RegExp) {
  fireEvent.click(screen.getByRole('combobox', { name: combobox }))
  fireEvent.click(screen.getByRole('option', { name: option }))
}

function pickFrom(picker: string, item: string) {
  fireEvent.click(screen.getByRole('button', { name: picker }))
  fireEvent.click(screen.getByRole('button', { name: item }))
}

function dragShape(name: string, x: number, y: number) {
  fireEvent.click(screen.getByRole('button', { name: 'Shapes' }))
  fireEvent.pointerDown(screen.getByRole('button', { name }), { pointerId: 4, button: 0, clientX: 500, clientY: 500 })
  fireEvent.pointerMove(document, { pointerId: 4, ...at(x, y) })
  fireEvent.pointerUp(document, { pointerId: 4, ...at(x, y) })
}

const startOf = () => ({
  x: parseFloat(overlay().style.left) / 100,
  y: parseFloat(overlay().style.top) / 100,
})

async function pinWithEnter(fetchMock: ReturnType<typeof mockApi>) {
  fireEvent.click(pinButton())
  fireEvent.keyDown(overlay(), { key: 'Enter' })
  await waitFor(() => expect(posted(fetchMock).length).toBeGreaterThan(0))
  return posted(fetchMock)[0]
}

describe('composer panel', () => {
  it('opens from the "New note" tab and collapses with the title-bar minimize button', async () => {
    mockApi({})
    render(<App />)
    const tab = screen.getByRole('button', { name: 'New note' })
    expect(tab.hasAttribute('disabled')).toBe(false)
    expect(tab.getAttribute('aria-expanded')).toBe('false')

    await openComposer()
    expect(screen.queryByRole('button', { name: 'New note' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Minimize the note panel' }))

    expect(screen.queryByRole('complementary', { name: 'New note' })).toBeNull()
    expect(screen.getByRole('button', { name: 'New note' })).toBe(document.activeElement)
  })

  it('keeps the draft while collapsed', async () => {
    mockApi({})
    render(<App />)
    await openComposer()
    type('sigo aquí')

    fireEvent.click(screen.getByRole('button', { name: 'Minimize the note panel' }))
    await openComposer()

    expect(textBox().value).toBe('sigo aquí')
  })

  it('operates a dropdown from the keyboard: arrows pick, Enter chooses, Escape leaves the choice alone', async () => {
    mockApi({})
    render(<App />)
    await openComposer()
    const font = screen.getByRole('combobox', { name: /Handwriting/ })

    fireEvent.keyDown(font, { key: 'ArrowDown' })
    expect(font.getAttribute('aria-expanded')).toBe('true')
    fireEvent.keyDown(font, { key: 'ArrowDown' })
    fireEvent.keyDown(font, { key: 'Enter' })
    expect(font.getAttribute('aria-expanded')).toBe('false')
    expect(font.textContent).toContain('Gaegu')

    fireEvent.keyDown(font, { key: 'ArrowDown' })
    fireEvent.keyDown(font, { key: 'ArrowDown' })
    fireEvent.keyDown(font, { key: 'Escape' })
    expect(font.getAttribute('aria-expanded')).toBe('false')
    expect(font.textContent).toContain('Gaegu')
  })

  it('speaks Spanish in the composer', async () => {
    mockApi({})
    render(<App />)
    await openComposer()

    fireEvent.click(screen.getByRole('button', { name: 'Español' }))

    expect(screen.getByRole('complementary', { name: 'Nota nueva' })).toBeTruthy()
    expect(screen.getByRole('group', { name: 'Lienzo de la nota' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Pegar en la heladera' })).toBeTruthy()
    expect(screen.getByRole('radio', { name: 'Tinta roja' })).toBeTruthy()
    expect(screen.getByRole('combobox', { name: /Forma del papel/ })).toBeTruthy()
  })

  it('links to the credits from the fridge footer', async () => {
    mockApi({})
    render(<App />)

    expect(screen.getByRole('link', { name: 'About this fridge' }).getAttribute('href')).toContain('/about')
    expect(screen.queryByRole('link', { name: 'OpenMoji' })).toBeNull()
  })

  it('needs something to pin: whitespace-only text does not count', async () => {
    mockApi({})
    render(<App />)
    await openComposer()
    expect(pinButton().disabled).toBe(true)

    type('   \n  ')
    expect(pinButton().disabled).toBe(true)

    type('hola')
    expect(pinButton().disabled).toBe(false)
  })

  it('counts letters left from the catalog limit and stops typing at it', async () => {
    mockApi({ catalog: { body: { ...CATALOG, limits: { ...CATALOG.limits, text_max: 10 } } } })
    render(<App />)
    await openComposer()

    expect(textBox().maxLength).toBe(10)
    type('abc')
    expect(screen.getByText('Letters left').nextElementSibling?.textContent).toBe('7')
  })
})

describe('building the note', () => {
  it('posts exactly the NoteIn the composer built, with no extra keys', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await screen.findByText(/The fridge is empty/)
    await openComposer()

    fireEvent.click(screen.getByRole('radio', { name: 'Pink paper' }))
    choose(/Paper shape/, /Heart/)
    tool('Write')
    tap(0.3, 0.4)
    type('Hola heladera')
    choose(/Handwriting/, /Gaegu/)
    fireEvent.click(screen.getByRole('radio', { name: 'Blue ink' }))
    tool('Draw')
    stroke([[0.1, 0.1], [0.25, 0.25], [0.5, 0.5]])
    fireEvent.click(screen.getByRole('radio', { name: 'Red ink' }))
    stroke([[0.75, 0.75], [0.8, 0.8]])
    pickFrom('Shapes', 'Star')
    pickFrom('Stickers', 'Apple')
    const sticker = screen.getByRole('group', { name: 'Apple' })
    for (const key of ['ArrowRight', 'ArrowDown', ']', '+']) fireEvent.keyDown(sticker, { key })

    fireEvent.click(pinButton())
    const start = startOf()
    fireEvent.keyDown(overlay(), { key: 'ArrowRight' })
    fireEvent.keyDown(overlay(), { key: 'ArrowRight' })
    fireEvent.keyDown(overlay(), { key: 'ArrowDown' })
    fireEvent.keyDown(overlay(), { key: ']' })
    fireEvent.keyDown(overlay(), { key: ']' })
    fireEvent.keyDown(overlay(), { key: 'Enter' })
    await waitFor(() => expect(posted(fetchMock)).toHaveLength(1))

    const body = posted(fetchMock)[0]
    expect(body.x).toBeCloseTo(start.x + 0.02, 3)
    expect(body.y).toBeCloseTo(start.y + 0.01, 3)
    expect(body).toStrictEqual({
      paper: 'pink',
      paper_shape: 'heart',
      x: body.x,
      y: body.y,
      rotation: 6,
      texts: [{ body: 'Hola heladera', x: 0.3, y: 0.4, rotation: 0, color: 'blue', font: 'gaegu' }],
      drawing: {
        strokes: [
          { points: [[0.1, 0.1], [0.5, 0.5]], color: 'blue' },
          { points: [[0.75, 0.75], [0.8, 0.8]], color: 'red' },
        ],
        shapes: [{ shape: 'star', x: 0.5, y: 0.5, size: 0.22, rotation: 0, color: 'red' }],
      },
      stickers: [{ id: 'd2-apple', x: 0.52, y: 0.52, rotation: 10, scale: 1.1 }],
    } satisfies NoteIn)
    const [url, init] = fetchMock.mock.calls.find(([, i]) => i?.method === 'POST')!
    expect(url).toBe('/api/fridges/global/notes')
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json')
  })

  it('posts a drawing-only note with no text boxes', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    tool('Draw')
    stroke([[0.2, 0.2], [0.4, 0.4]])

    const body = await pinWithEnter(fetchMock)

    expect(body.texts).toEqual([])
    expect(body.paper).toBe('yellow')
    expect(body.paper_shape).toBe('square')
    expect(body.drawing.strokes).toHaveLength(1)
  })

  it('posts the text trimmed', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    type('  hola  ')
    tool('Draw')
    stroke([[0.2, 0.2], [0.4, 0.4]])
    const first = await pinWithEnter(fetchMock)
    expect(first.texts.map((t) => t.body)).toEqual(['hola'])
  })

  it('moves, rotates, scales and removes a sticker with the keyboard on the sticker', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    pickFrom('Stickers', 'Apple')
    const sticker = screen.getByRole('group', { name: 'Apple' })

    fireEvent.keyDown(sticker, { key: 'ArrowLeft' })
    fireEvent.keyDown(sticker, { key: 'ArrowUp', shiftKey: true })
    fireEvent.keyDown(sticker, { key: '[' })
    fireEvent.keyDown(sticker, { key: '+' })
    fireEvent.keyDown(sticker, { key: '+' })
    const body = await pinWithEnter(fetchMock)

    expect(body.stickers).toStrictEqual([{ id: 'd2-apple', x: 0.48, y: 0.42, rotation: -10, scale: 1.2 }])
  })

  it('drags a sticker from the picker onto the note and then moves it on the note', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()

    fireEvent.click(screen.getByRole('button', { name: 'Stickers' }))
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Cherries' }), { pointerId: 1, button: 0, clientX: 500, clientY: 500 })
    fireEvent.pointerMove(document, { pointerId: 1, clientX: 300, clientY: 300 })
    fireEvent.pointerUp(document, { pointerId: 1, ...at(0.2, 0.2) })
    const sticker = screen.getByRole('group', { name: 'Cherries' })
    fireEvent.pointerDown(sticker, { pointerId: 2, button: 0, ...at(0.2, 0.2) })
    fireEvent.pointerMove(sticker, { pointerId: 2, ...at(0.7, 0.6) })
    fireEvent.pointerUp(sticker, { pointerId: 2, ...at(0.7, 0.6) })
    const body = await pinWithEnter(fetchMock)

    expect(body.stickers).toStrictEqual([{ id: 'd2-cherry', x: 0.7, y: 0.6, rotation: 0, scale: 1 }])
  })

  it('removes the selected sticker', async () => {
    mockApi({})
    render(<App />)
    await openComposer()
    pickFrom('Stickers', 'Apple')

    fireEvent.click(screen.getByRole('button', { name: 'Delete selected element' }))

    expect(screen.queryByRole('group', { name: 'Apple' })).toBeNull()
    expect(pinButton().disabled).toBe(true)
  })

  it('keeps the text inside the silhouette of a shaped paper', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    choose(/Paper shape/, /Star/)
    tool('Write')
    tap(0.05, 0.9)
    type('dentro')

    const body = await pinWithEnter(fetchMock)

    // The star's text-safe box is x 0.255-0.745, y 0.365-0.635.
    expect(body.texts[0].x).toBeGreaterThanOrEqual(0.255)
    expect(body.texts[0].x).toBeLessThanOrEqual(0.745)
    expect(body.texts[0].y).toBeGreaterThanOrEqual(0.365)
    expect(body.texts[0].y).toBeLessThanOrEqual(0.635)
  })

  it('drags and resizes the text using its own handle and palette controls', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    type('texto arrastrado')
    const grip = screen.getByRole('button', { name: 'Move the text' })
    fireEvent.pointerDown(grip, { pointerId: 5, button: 0, ...at(0.05, 0.05) })
    fireEvent.pointerMove(grip, { pointerId: 5, ...at(0.25, 0.35) })
    fireEvent.pointerUp(grip, { pointerId: 5, ...at(0.25, 0.35) })
    fireEvent.change(screen.getByRole('combobox', { name: 'Letter size' }), { target: { value: '30' } })
    const body = await pinWithEnter(fetchMock)
    expect(body.texts).toHaveLength(1)
    expect(body.texts[0]).toMatchObject({ body: 'texto arrastrado', size: 30 })
    expect(body.texts[0].x).toBeGreaterThan(0.2)
    expect(body.texts[0].y).toBeGreaterThan(0.3)
  })
})

describe('limits from the catalog', () => {
  const limits = { text_max: 280, strokes_max: 2, points_max: 6, stickers_max: 2, rotation_max: 12 }
  const catalog = { body: { ...CATALOG, limits } }

  it('stops further strokes at the stroke limit', async () => {
    const fetchMock = mockApi({ catalog: { body: { ...CATALOG, limits: { ...limits, points_max: 2000 } } } })
    render(<App />)
    await openComposer()
    tool('Draw')

    stroke([[0.1, 0.1], [0.3, 0.3]])
    stroke([[0.1, 0.5], [0.3, 0.5]])
    stroke([[0.1, 0.8], [0.3, 0.8]])

    expect(screen.getByText('Strokes').nextElementSibling?.textContent).toBe('2/2')
    expect((await pinWithEnter(fetchMock)).drawing.strokes).toHaveLength(2)
  })

  it('stops adding points at the point budget, across strokes', async () => {
    const fetchMock = mockApi({ catalog: { body: { ...CATALOG, limits: { ...limits, strokes_max: 64 } } } })
    render(<App />)
    await openComposer()
    tool('Draw')

    stroke([[0.1, 0.1], [0.2, 0.1], [0.3, 0.1], [0.4, 0.1]])
    stroke([[0.1, 0.5], [0.2, 0.5], [0.3, 0.5], [0.4, 0.5]])
    stroke([[0.1, 0.8], [0.2, 0.8]])

    expect(useComposer.getState().strokes.reduce((n, s) => n + s.points.length, 0)).toBe(6)
    const { strokes } = (await pinWithEnter(fetchMock)).drawing
    expect(strokes.reduce((n, s) => n + s.points.length, 0)).toBeLessThan(6)
    expect(strokes).toHaveLength(2)
  })

  it('refuses stickers beyond the limit and disables the picker items', async () => {
    const fetchMock = mockApi({ catalog })
    render(<App />)
    await openComposer()

    pickFrom('Stickers', 'Apple')
    pickFrom('Stickers', 'Carrot')
    fireEvent.click(screen.getByRole('button', { name: 'Stickers' }))
    const third = screen.getByRole('button', { name: 'Banana' })
    fireEvent.click(third)

    expect(third.getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText('Stickers', { selector: 'dt' }).nextElementSibling?.textContent).toBe('2/2')
    expect((await pinWithEnter(fetchMock)).stickers).toHaveLength(2)
  })
})

describe('eraser and undo', () => {
  const line: [number, number][] = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].map((x) => [x, 0.5])

  it('splits a stroke in two where it passes and removes the shape it touches', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    tool('Draw')
    stroke(line)
    dragShape('Heart', 0.2, 0.2)
    dragShape('Heart', 0.8, 0.8)

    tool('Eraser')
    fireEvent.pointerDown(canvas(), { pointerId: 1, button: 0, ...at(0.5, 0.5) })
    fireEvent.pointerUp(canvas(), { pointerId: 1, ...at(0.5, 0.5) })
    fireEvent.pointerDown(canvas(), { pointerId: 1, button: 0, ...at(0.2, 0.2) })
    fireEvent.pointerUp(canvas(), { pointerId: 1, ...at(0.2, 0.2) })
    const { drawing } = await pinWithEnter(fetchMock)

    expect(drawing.strokes).toHaveLength(2)
    const [left, right] = drawing.strokes.map((s) => s.points)
    expect(left[0]).toEqual([0.1, 0.5])
    expect(left.at(-1)?.[0]).toBeLessThan(0.46)
    expect(right[0][0]).toBeGreaterThan(0.54)
    expect(right.at(-1)).toEqual([0.9, 0.5])
    expect(drawing.shapes).toHaveLength(1)
    expect(drawing.shapes[0]).toMatchObject({ shape: 'heart', x: 0.8, y: 0.8 })
  })

  it('leaves strokes and shapes it does not touch alone', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    tool('Draw')
    stroke(line)
    tool('Eraser')
    tap(0.5, 0.9)

    expect((await pinWithEnter(fetchMock)).drawing.strokes).toHaveLength(1)
  })

  it('undoes the last action, one at a time, and an erase pass counts as one action', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    const undo = () => screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement
    expect(undo().disabled).toBe(true)

    tool('Draw')
    stroke(line)
    dragShape('Star', 0.2, 0.2)
    tool('Eraser')
    fireEvent.pointerDown(canvas(), { pointerId: 1, button: 0, ...at(0.4, 0.5) })
    fireEvent.pointerMove(canvas(), { pointerId: 1, ...at(0.5, 0.5) })
    fireEvent.pointerMove(canvas(), { pointerId: 1, ...at(0.6, 0.5) })
    fireEvent.pointerUp(canvas(), { pointerId: 1, ...at(0.6, 0.5) })

    fireEvent.click(undo())
    fireEvent.click(undo())
    expect(undo().disabled).toBe(false)
    fireEvent.click(undo())
    expect(undo().disabled).toBe(true)
    type('solo texto')

    const { drawing } = await pinWithEnter(fetchMock)
    expect(drawing.strokes).toHaveLength(0)
    expect(drawing.shapes).toHaveLength(0)
  })

  it('restores the whole stroke when the erase pass is undone', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    tool('Draw')
    stroke(line)
    tool('Eraser')
    fireEvent.pointerDown(canvas(), { pointerId: 1, button: 0, ...at(0.4, 0.5) })
    fireEvent.pointerMove(canvas(), { pointerId: 1, ...at(0.6, 0.5) })
    fireEvent.pointerUp(canvas(), { pointerId: 1, ...at(0.6, 0.5) })

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))

    const { strokes } = (await pinWithEnter(fetchMock)).drawing
    expect(strokes).toHaveLength(1)
    expect(strokes[0].points).toEqual([[0.1, 0.5], [0.9, 0.5]])
  })
})

describe('placement on the fridge', () => {
  async function toPlacement(fetchMock?: ReturnType<typeof mockApi>) {
    const api = fetchMock ?? mockApi({})
    render(<App />)
    await screen.findByText(/The fridge is empty/)
    await openComposer()
    type('para la heladera')
    fireEvent.click(pinButton())
    return api
  }

  it('opens placement with a separate confirm, and Escape returns to the composer with the draft', async () => {
    await toPlacement()

    expect(screen.queryByRole('complementary', { name: 'New note' })).toBeNull()
    expect(within(screen.getByRole('group', { name: 'Place the note' })).getByRole('button', { name: /✓ Pin here/ })).toBeTruthy()
    fireEvent.keyDown(overlay(), { key: 'Escape' })

    expect(overlay).toThrow()
    await openComposerIfClosed()
    expect(textBox().value).toBe('para la heladera')
  })

  it('cancels from the toolbar too', async () => {
    await toPlacement()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.getByRole('complementary', { name: 'New note' })).toBeTruthy()
    expect(textBox().value).toBe('para la heladera')
  })

  it('moves with the arrow keys and rotates within ±12° with [ and ]', async () => {
    const fetchMock = await toPlacement()
    const start = startOf()

    fireEvent.keyDown(overlay(), { key: 'ArrowLeft', shiftKey: true })
    fireEvent.keyDown(overlay(), { key: 'ArrowUp' })
    for (let i = 0; i < 6; i++) fireEvent.keyDown(overlay(), { key: ']' })
    fireEvent.keyDown(overlay(), { key: 'Enter' })
    await waitFor(() => expect(posted(fetchMock)).toHaveLength(1))

    const body = posted(fetchMock)[0]
    expect(body.x).toBeCloseTo(start.x - 0.05, 3)
    expect(body.y).toBeCloseTo(start.y - 0.01, 3)
    expect(body.rotation).toBe(12)
  })

  it('rotates the other way down to -12°', async () => {
    const fetchMock = await toPlacement()

    for (let i = 0; i < 6; i++) fireEvent.keyDown(overlay(), { key: '[' })
    fireEvent.keyDown(overlay(), { key: 'Enter' })
    await waitFor(() => expect(posted(fetchMock)).toHaveLength(1))

    expect(posted(fetchMock)[0].rotation).toBe(-12)
  })

  it('offers on-screen buttons for moving and rotating (single-pointer alternative)', async () => {
    const fetchMock = await toPlacement()
    const start = startOf()

    fireEvent.click(screen.getByRole('button', { name: 'Move right' }))
    fireEvent.click(screen.getByRole('button', { name: 'Rotate left' }))
    fireEvent.click(confirm())
    await waitFor(() => expect(posted(fetchMock)).toHaveLength(1))

    expect(posted(fetchMock)[0].x).toBeGreaterThan(start.x)
    expect(posted(fetchMock)[0].rotation).toBe(-3)
  })

  it('follows a pointer drag in fridge units, whatever the zoom', async () => {
    const fetchMock = await toPlacement()
    const start = startOf()

    // Fit zoom is 800/1580: 99 screen px are 99 / 0.5063 = 195.5 door px = 0.1975 of the 990 px door.
    fireEvent.pointerDown(overlay(), { pointerId: 3, button: 0, pointerType: 'touch', clientX: 400, clientY: 300 })
    fireEvent.pointerMove(overlay(), { pointerId: 3, pointerType: 'touch', clientX: 499, clientY: 300 })
    fireEvent.pointerUp(overlay(), { pointerId: 3, pointerType: 'touch', clientX: 499, clientY: 300 })
    fireEvent.click(confirm())
    await waitFor(() => expect(posted(fetchMock)).toHaveLength(1))

    expect(posted(fetchMock)[0].x).toBeCloseTo(start.x + 0.1975, 2)
    expect(posted(fetchMock)[0].y).toBeCloseTo(start.y, 3)
  })

  it('keeps the note inside the door', async () => {
    const fetchMock = await toPlacement()

    for (let i = 0; i < 30; i++) fireEvent.keyDown(overlay(), { key: 'ArrowRight', shiftKey: true })
    fireEvent.keyDown(overlay(), { key: 'Enter' })
    await waitFor(() => expect(posted(fetchMock)).toHaveLength(1))

    expect(posted(fetchMock)[0].x).toBeLessThanOrEqual(1)
    expect(posted(fetchMock)[0].x).toBeGreaterThan(0.85)
  })

  it('posts once even if Enter or the button are used again while the request is in flight', async () => {
    let release: () => void = () => {}
    const fetchMock = await toPlacement(
      mockApi({ post: (body) => new Promise((resolve) => (release = () => resolve(created(body)))) }),
    )

    fireEvent.keyDown(overlay(), { key: 'Enter' })
    fireEvent.keyDown(overlay(), { key: 'Enter' })
    await waitFor(() => expect(posted(fetchMock)).toHaveLength(1))
    fireEvent.keyDown(overlay(), { key: 'Enter' })
    fireEvent.click(confirm())
    await act(async () => release())

    expect(await screen.findByRole('article', { name: 'para la heladera' })).toBeTruthy()
    expect(posted(fetchMock)).toHaveLength(1)
  })
})

async function openComposerIfClosed() {
  if (!screen.queryByRole('complementary', { name: 'New note' })) await openComposer()
}

describe('after the server answers', () => {
  it('puts the note on the fridge, closes the composer and starts the next draft empty', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await screen.findByText(/The fridge is empty/)
    await openComposer()
    fireEvent.click(screen.getByRole('radio', { name: 'Mint paper' }))
    type('recién pegada')

    await pinWithEnter(fetchMock)

    const note = await screen.findByRole('article', { name: 'recién pegada' })
    expect(note.style.getPropertyValue('--paper')).toBe('#d5f5df')
    expect(screen.queryByRole('group', { name: 'Note to pin' })).toBeNull()
    expect(screen.queryByRole('complementary', { name: 'New note' })).toBeNull()
    expect(screen.getByRole('button', { name: 'New note' })).toBe(document.activeElement)
    expect(screen.getByText('Your note is on the fridge.')).toBeTruthy()
    const notesReads = fetchMock.mock.calls.filter(([url, init]) => String(url).endsWith('/notes') && !init?.method)
    expect(notesReads).toHaveLength(1)

    await openComposer()
    expect(textBox().value).toBe('')
    expect(pinButton().disabled).toBe(true)
    expect((screen.getByRole('radio', { name: 'Yellow paper' }) as HTMLInputElement).checked).toBe(true)
  })

  it('shows the note of a visitor who pins while others are already on the fridge', async () => {
    const fetchMock = mockApi({ notes: { body: notesBody([makeNote('older', 3_600_000)]) } })
    render(<App />)
    await screen.findByRole('article', { name: 'body older' })
    await openComposer()
    type('la mía')

    await pinWithEnter(fetchMock)

    expect(await screen.findByRole('article', { name: 'la mía' })).toBeTruthy()
    expect(screen.getByRole('article', { name: 'body older' })).toBeTruthy()
  })
})

describe('errors keep the draft and speak es and en', () => {
  async function failOnce(route: ReturnType<typeof created>) {
    let calls = 0
    const fetchMock = mockApi({ post: (body) => (++calls === 1 ? route : created(body)) })
    render(<App />)
    await screen.findByText(/The fridge is empty/)
    await openComposer()
    type('no pierdas esto')
    fireEvent.click(pinButton())
    fireEvent.keyDown(overlay(), { key: 'Enter' })
    await screen.findByRole('alert')
    return fetchMock
  }

  const cases: [string, number, unknown, string, string][] = [
    ['text_rejected', 422, { error: { code: 'text_rejected' } }, 'That text cannot be posted. Try different words.', 'Ese texto no se puede publicar. Prueba con otras palabras.'],
    ['invalid_note on the text', 422, { error: { code: 'invalid_note', field: 'text.body' } }, 'The text is not valid. Check that it is not empty or only spaces.', 'El texto no es válido. Revisa que no esté vacío ni solo con espacios.'],
    ['invalid_note on the drawing', 422, { error: { code: 'invalid_note', field: 'drawing.strokes.0.points' } }, 'The drawing is not valid. Try fewer strokes.', 'El dibujo no es válido. Prueba con menos trazos.'],
    ['invalid_note on a sticker', 422, { error: { code: 'invalid_note', field: 'stickers.2.scale' } }, 'One of the stickers is not valid.', 'Uno de los stickers no es válido.'],
    ['invalid_note elsewhere', 422, { error: { code: 'invalid_note', field: 'paper' } }, 'That note is not valid.', 'La nota no es válida.'],
    ['payload_too_large', 413, { error: { code: 'payload_too_large' } }, 'That note is too big. Remove some drawing or stickers and try again.', 'La nota es demasiado grande. Quita parte del dibujo o de los stickers e inténtalo de nuevo.'],
    ['payload_too_large without a body', 413, '', 'That note is too big. Remove some drawing or stickers and try again.', 'La nota es demasiado grande. Quita parte del dibujo o de los stickers e inténtalo de nuevo.'],
    ['fridge_not_found', 404, { error: { code: 'fridge_not_found' } }, 'We could not find that fridge.', 'No encontramos esa heladera.'],
  ]

  it.each(cases)('%s', async (_name, status, body, en, es) => {
    await failOnce({ status, body })

    expect(screen.getByRole('alert').textContent).toContain(en)
    fireEvent.click(screen.getByRole('button', { name: 'Español' }))
    expect(screen.getByRole('alert').textContent).toContain(es)
    fireEvent.click(screen.getByRole('button', { name: 'English' }))
    fireEvent.keyDown(overlay(), { key: 'Escape' })
    expect(textBox().value).toBe('no pierdas esto')
  })

  it('network failure: says so, keeps the draft and the next Enter posts it', async () => {
    let calls = 0
    const fetchMock = mockApi({
      post: (body) => {
        if (++calls === 1) throw new TypeError('Failed to fetch')
        return created(body)
      },
    })
    render(<App />)
    await screen.findByText(/The fridge is empty/)
    await openComposer()
    type('sin red')
    fireEvent.click(pinButton())
    fireEvent.keyDown(overlay(), { key: 'Enter' })

    expect((await screen.findByRole('alert')).textContent).toContain('We could not reach the server. Check your connection.')
    fireEvent.keyDown(overlay(), { key: 'Enter' })

    expect(await screen.findByRole('article', { name: 'sin red' })).toBeTruthy()
    expect(posted(fetchMock)).toHaveLength(2)
    expect(posted(fetchMock)[1]).toStrictEqual(posted(fetchMock)[0])
  })

  it('rate limit: counts down from retry_after, blocks posting meanwhile, then lets the same draft through', async () => {
    const fetchMock = await failOnce({ status: 429, body: { error: { code: 'rate_limited', retry_after: 2 } } })

    expect(screen.getByRole('alert').textContent).toContain('Too many requests. Try again in 2 s.')
    expect(confirm().disabled).toBe(true)
    fireEvent.keyDown(overlay(), { key: 'Enter' })
    expect(posted(fetchMock)).toHaveLength(1)

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('in 1 s.'), { timeout: 2500 })
    await waitFor(() => expect(confirm().disabled).toBe(false), { timeout: 2500 })
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.keyDown(overlay(), { key: 'Enter' })

    expect(await screen.findByRole('article', { name: 'no pierdas esto' })).toBeTruthy()
    expect(posted(fetchMock)).toHaveLength(2)
  })

  it('rate limit in Spanish', async () => {
    await failOnce({ status: 429, body: { error: { code: 'rate_limited', retry_after: 30 } } })

    fireEvent.click(screen.getByRole('button', { name: 'Español' }))

    expect(screen.getByRole('alert').textContent).toContain('Demasiadas solicitudes seguidas. Vuelve a intentarlo en 30 s.')
  })

  it('shows the error in the composer too after going back to edit', async () => {
    await failOnce({ status: 422, body: { error: { code: 'text_rejected' } } })

    fireEvent.keyDown(overlay(), { key: 'Escape' })

    expect(within(screen.getByRole('complementary', { name: 'New note' })).getByRole('alert').textContent).toContain(
      'That text cannot be posted.',
    )
    type('otras palabras')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('supported D2 stickers', () => {
  it('renders each sticker of a note as its local D2 image, named in es and en', async () => {
    mockApi({
      notes: {
        body: notesBody([
          makeNote('s', 3_600_000, {
            stickers: [
              { id: 'd2-apple', x: 0.2, y: 0.3, rotation: 15, scale: 1.5 },
              { id: 'd2-carrot', x: 0.7, y: 0.6, rotation: 0, scale: 1 },
            ],
          }),
        ]),
      },
    })
    render(<App />)

    const note = await screen.findByRole('article')
    const images = Array.from(note.querySelectorAll('img'))
    expect(images.map((i) => i.getAttribute('src'))).toEqual(['/stickers/d2/apple.svg', '/stickers/d2/carrot.svg'])
    expect(images.map((i) => i.getAttribute('alt'))).toEqual(['Apple', 'Carrot'])
    const first = images[0].closest<HTMLElement>('[data-sticker]')!
    expect(first.style.left).toBe('20%')
    expect(first.style.top).toBe('30%')

    fireEvent.click(screen.getByRole('button', { name: 'Español' }))
    expect(Array.from(note.querySelectorAll('img')).map((i) => i.getAttribute('alt'))).toEqual(['Manzana', 'Zanahoria'])
  })

  it('lists the supported catalog sticker groups and shows the chosen artwork on the note canvas', async () => {
    mockApi({})
    render(<App />)
    await openComposer()

    fireEvent.click(screen.getByRole('button', { name: 'Stickers' }))
    const [tray, groups] = screen.getAllByRole('group', { name: 'Stickers' })
    const tabs = within(groups).getAllByRole('button')
    expect(tabs).toHaveLength(CATALOG.sticker_groups!.length)
    const artwork = CATALOG.sticker_groups!.flatMap((_group, i) => {
      fireEvent.click(tabs[i])
      return Array.from(tray.querySelectorAll('img'), (img) => img.getAttribute('src'))
    })
    expect(artwork).toEqual(CATALOG.stickers.map((id) => `/stickers/d2/${id.slice(3)}.svg`))

    fireEvent.click(within(groups).getByRole('button', { name: 'Food' }))
    fireEvent.click(within(tray).getByRole('button', { name: 'Apple' }))
    expect(within(canvas()).getByRole('img', { name: 'Apple' }).getAttribute('src')).toBe('/stickers/d2/apple.svg')
  })
})

describe('dev proxy', () => {
  it('forwards the real client address on /api and /ws', async () => {
    const path = '../../../vite.config.ts'
    const { default: config } = (await import(/* @vite-ignore */ path)) as {
      default: { server: { proxy: Record<string, { xfwd?: boolean }> } }
    }

    expect(config.server.proxy['/api'].xfwd).toBe(true)
    expect(config.server.proxy['/ws'].xfwd).toBe(true)
  })
})

describe('the key to withdraw a pinned note stays in this browser (S7)', () => {
  const PIN_KEY = 'PIN-KEY-secret-0123456789abcdefghijklmnopq'
  /** What the server answers to a pin: the note, plus the one-time withdrawal key. */
  const withKey = (body: NoteIn, key: unknown) => {
    const route = created(body)
    return { ...route, body: { ...(route.body as object), withdraw_key: key } }
  }
  beforeEach(() => {
    localStorage.clear()
    useOwnNotes.setState({ keys: {} })
  })

  it('stores {note id: key} in localStorage when the note is pinned, sends it nowhere, and the pinned note offers the trash', async () => {
    const logs = [vi.spyOn(console, 'log'), vi.spyOn(console, 'info'), vi.spyOn(console, 'warn'), vi.spyOn(console, 'error')]
    const fetchMock = mockApi({ post: (body) => withKey(body, PIN_KEY) })
    render(<App />)
    await screen.findByText(/The fridge is empty/)
    await openComposer()
    type('mía')

    await pinWithEnter(fetchMock)

    const note = await screen.findByRole('article', { name: 'mía' })
    expect(ownNoteKey('posted-1')).toBe(PIN_KEY)
    expect(Object.keys(JSON.parse(localStorage.getItem(OWN_NOTES_STORAGE_KEY)!) as object)).toEqual(['posted-1'])
    expect(localStorage.getItem(OWN_NOTES_STORAGE_KEY)).toContain(PIN_KEY)
    expect(JSON.stringify(fetchMock.mock.calls)).not.toContain(PIN_KEY)
    expect(document.documentElement.outerHTML).not.toContain(PIN_KEY)
    expect(logs.flatMap((spy) => spy.mock.calls).flat().join(' ')).not.toContain(PIN_KEY)
    fireEvent.mouseEnter(note)
    expect(within(note).getByRole('button', { name: 'Withdraw my note' })).toBeTruthy()
  })

  it('keeps the key out of the notes the query cache holds', async () => {
    mockApi({ post: (body) => withKey(body, PIN_KEY) })
    const qc = new QueryClient()
    qc.setQueryData(notesKey, notesBody([]))
    qc.setQueryData(fridgeKey, fridge)
    useComposer.setState({ phase: 'placing', texts: [{ body: 'mía', x: 0.1, y: 0.1, rotation: 0, color: 'black', font: 'caveat' }] })

    await pinNote(qc)

    expect(ownNoteKey('posted-1')).toBe(PIN_KEY)
    const cached = JSON.stringify(qc.getQueryCache().getAll().map((query) => [query.queryKey, query.state.data]))
    expect(cached).toContain('posted-1')
    expect(cached).not.toContain(PIN_KEY)
    expect(cached).not.toContain('withdraw_key')
  })

  it.each([
    ['has no key (a server that does not offer withdrawal)', undefined],
    ['has an empty key', ''],
    ['has a key that is not text', 42],
  ])('remembers nothing when the answer %s, and the note is still pinned', async (_name, key) => {
    const fetchMock = mockApi({ post: (body) => withKey(body, key) })
    render(<App />)
    await screen.findByText(/The fridge is empty/)
    await openComposer()
    type('sin llave')

    await pinWithEnter(fetchMock)

    const note = await screen.findByRole('article', { name: 'sin llave' })
    expect(localStorage.getItem(OWN_NOTES_STORAGE_KEY)).toBeNull()
    fireEvent.mouseEnter(note)
    expect(within(note).queryByRole('button', { name: 'Withdraw my note' })).toBeNull()
  })

  it('remembers nothing when the pin fails', async () => {
    const fetchMock = mockApi({ post: () => ({ status: 500, body: { error: { code: 'server_unavailable' } } }) })
    render(<App />)
    await screen.findByText(/The fridge is empty/)
    await openComposer()
    type('falla')

    await pinWithEnter(fetchMock)
    await screen.findByRole('alert')

    expect(localStorage.getItem(OWN_NOTES_STORAGE_KEY)).toBeNull()
  })
})
