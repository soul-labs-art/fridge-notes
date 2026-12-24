import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '../../App'
import { useComposer } from '../../store/composer'
import { HOURS, makeNote, mockApi, notesBody, posted } from '../../test/fixtures'
import { applyUiScale } from '../../ui/scale'

/** The scale the page is shown at (1, or the 90 % default): jsdom has no layout, so the boxes below are in screen px. */
let k = 1
const canvasRect = () => ({ left: 0, top: 0, right: 360 * k, bottom: 368 * k, width: 360 * k, height: 368 * k, x: 0, y: 0, toJSON: () => ({}) })
const noteRect = () => ({ left: 450 * k, top: 350 * k, right: 550 * k, bottom: 450 * k, width: 100 * k, height: 100 * k, x: 450 * k, y: 350 * k, toJSON: () => ({}) })
const none = { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }

function setScale(scale: number) {
  k = scale
  if (scale !== 1) {
    vi.stubGlobal('CSS', { supports: () => true })
    applyUiScale()
  }
}

beforeEach(() => {
  k = 1
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const label = this.getAttribute('aria-label')
    return label === 'Note canvas' ? canvasRect() : label === 'Note to pin' ? noteRect() : none
  })
})

afterEach(() => {
  k = 1
})

/** A pointer position on the note canvas, in px of the canvas (360 x 368), as the pointer reports it on screen. */
const onCanvasAt = (x: number, y: number) => ({ clientX: x * k, clientY: y * k })

async function openComposer() {
  await waitFor(() => expect(screen.queryByText('Loading the fridge…')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'New note' }))
  await screen.findByRole('textbox', { name: 'Note text' })
}

const boxes = () => screen.getAllByRole('textbox') as HTMLTextAreaElement[]
const addButton = () => screen.getByRole('button', { name: 'Add a text box' }) as HTMLButtonElement
const handles = () => screen.getAllByRole('button', { name: 'Move the text' })
const say = (box: HTMLElement, value: string) => fireEvent.change(box, { target: { value } })
const pinButton = () => screen.getByRole('button', { name: 'Pin it on the fridge' }) as HTMLButtonElement
const letters = () => screen.getByText('Letters left').nextElementSibling?.textContent

async function pin(fetchMock: ReturnType<typeof mockApi>) {
  fireEvent.click(pinButton())
  fireEvent.keyDown(screen.getByRole('group', { name: 'Note to pin' }), { key: 'Enter' })
  await waitFor(() => expect(posted(fetchMock).length).toBeGreaterThan(0))
  return posted(fetchMock)[0]
}

describe('several text boxes on one note (S23)', () => {
  it('posts texts with each box\'s rotation and no text key', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()

    say(boxes()[0], 'uno')
    fireEvent.click(addButton())
    say(boxes()[1], 'dos')
    fireEvent.keyDown(handles()[1], { key: ']' })
    fireEvent.keyDown(handles()[1], { key: ']' })
    const body = await pin(fetchMock)

    expect('text' in body).toBe(false)
    expect(body.texts.map((t) => [t.body, t.rotation])).toEqual([['uno', 0], ['dos', 20]])
    expect(body.texts.every((t) => t.x >= 0 && t.x <= 1 && t.y >= 0 && t.y <= 1)).toBe(true)
  })

  it('posts texts as an empty list for a note with only a drawing, and drops blank and invisible boxes', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    say(boxes()[0], '\u200b\u200b \u2060')
    fireEvent.click(addButton())
    say(boxes()[1], '   ')
    fireEvent.click(screen.getByRole('button', { name: 'Stickers' }))
    fireEvent.click(screen.getByRole('button', { name: 'Red apple' }))

    const body = await pin(fetchMock)

    expect(body.texts).toEqual([])
    expect(body.stickers).toHaveLength(1)
  })

  it('does not let a note of only invisible text be pinned', async () => {
    mockApi({})
    render(<App />)
    await openComposer()

    say(boxes()[0], '\u200b\u200b')

    expect(pinButton().disabled).toBe(true)
  })

  it('adds boxes up to six and then the add control is disabled', async () => {
    mockApi({})
    render(<App />)
    await openComposer()

    for (let i = 1; i < 6; i++) {
      expect(addButton().disabled).toBe(false)
      fireEvent.click(addButton())
      expect(boxes()).toHaveLength(i + 1)
    }

    expect(addButton().disabled).toBe(true)
    fireEvent.click(addButton())
    expect(boxes()).toHaveLength(6)
    expect(boxes()[0].getAttribute('aria-label')).toBe('Note text 1 of 6')
  })

  it('shares 280 characters among all the boxes: the counter, the limit of each box and the payload', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()

    say(boxes()[0], 'a'.repeat(270))
    expect(letters()).toBe('10')
    fireEvent.click(addButton())
    say(boxes()[1], 'b'.repeat(50))

    expect(boxes()[1].value).toBe('b'.repeat(10))
    expect(boxes()[1].maxLength).toBe(10)
    expect(boxes()[0].maxLength).toBe(270)
    expect(letters()).toBe('0')
    say(boxes()[0], 'a'.repeat(275))
    expect(boxes()[0].value).toBe('a'.repeat(270))
    const body = await pin(fetchMock)
    expect(body.texts.reduce((n, t) => n + t.body.length, 0)).toBe(280)
  })

  it('moves, rotates and deletes a box with the keyboard on its handle', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    say(boxes()[0], 'uno')
    fireEvent.click(addButton())
    say(boxes()[1], 'dos')
    const before = useComposer.getState().texts[1]

    fireEvent.keyDown(handles()[1], { key: 'ArrowRight' })
    fireEvent.keyDown(handles()[1], { key: '[' })
    fireEvent.keyDown(handles()[1], { key: '[' })
    fireEvent.keyDown(handles()[1], { key: ']' })

    const moved = useComposer.getState().texts[1]
    expect(moved.x).toBeCloseTo(before.x + 4 / 360, 3)
    expect(moved.rotation).toBe(-10)
    expect(useComposer.getState().texts[0].rotation).toBe(0)

    fireEvent.keyDown(handles()[0], { key: 'Delete' })

    expect(boxes()).toHaveLength(1)
    expect(boxes()[0].value).toBe('dos')
    expect(boxes()[0].getAttribute('aria-label')).toBe('Note text')
    const body = await pin(fetchMock)
    expect(body.texts.map((t) => t.body)).toEqual(['dos'])
  })

  it('removes the selected box with the Remove button too', async () => {
    mockApi({})
    render(<App />)
    await openComposer()
    say(boxes()[0], 'uno')
    fireEvent.click(addButton())
    say(boxes()[1], 'dos')

    fireEvent.click(screen.getByRole('button', { name: 'Delete selected element' }))

    expect(boxes().map((b) => b.value)).toEqual(['uno'])
  })

  it('keeps its own ink, font and size in each box', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    say(boxes()[0], 'uno')
    fireEvent.focus(boxes()[0])
    fireEvent.click(screen.getByRole('radio', { name: 'Blue ink' }))
    fireEvent.click(addButton())
    say(boxes()[1], 'dos')
    fireEvent.click(screen.getByRole('radio', { name: 'Red ink' }))
    fireEvent.click(screen.getByRole('combobox', { name: /Handwriting/ }))
    fireEvent.click(screen.getByRole('option', { name: /Gaegu/ }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Letter size' }), { target: { value: '27' } })

    fireEvent.focus(boxes()[0])
    expect((screen.getByRole('radio', { name: 'Blue ink' }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getByRole('combobox', { name: /Handwriting/ }).textContent).toContain('Caveat')
    const body = await pin(fetchMock)

    expect(body.texts[0]).toMatchObject({ body: 'uno', color: 'blue', font: 'caveat' })
    expect('size' in body.texts[0]).toBe(false)
    expect(body.texts[1]).toMatchObject({ body: 'dos', color: 'red', font: 'gaegu', size: 27 })
  })

  describe.each([1, 0.9])('the rotate handle at UI scale %s', (scale) => {
    beforeEach(() => setScale(scale))

    async function textAt(x: number, y: number) {
      await openComposer()
      fireEvent.click(screen.getByRole('button', { name: 'Write' }))
      fireEvent.pointerDown(screen.getByRole('group', { name: 'Note canvas' }), { pointerId: 1, button: 0, ...onCanvasAt(x * 360, y * 368) })
      fireEvent.pointerUp(screen.getByRole('group', { name: 'Note canvas' }), { pointerId: 1, ...onCanvasAt(x * 360, y * 368) })
      say(boxes()[0], 'girada')
    }

    it('turns the selected box about its corner by the angle the pointer sweeps', async () => {
      const fetchMock = mockApi({})
      render(<App />)
      await textAt(0.3, 0.4)
      const handle = screen.getByRole('button', { name: 'Rotate the text' })
      const pivot = [0.3 * 360, 0.4 * 368]

      // From straight right of the corner to straight below it: a quarter turn clockwise.
      fireEvent.pointerDown(handle, { pointerId: 2, button: 0, ...onCanvasAt(pivot[0] + 100, pivot[1]) })
      fireEvent.pointerMove(handle, { pointerId: 2, ...onCanvasAt(pivot[0], pivot[1] + 100) })
      fireEvent.pointerUp(handle, { pointerId: 2, ...onCanvasAt(pivot[0], pivot[1] + 100) })
      const body = await pin(fetchMock)

      expect(body.texts).toHaveLength(1)
      expect(body.texts[0].rotation).toBeCloseTo(90, 0)
      expect(body.texts[0].x).toBeCloseTo(0.3, 2)
    })

    it('keeps turning past a half turn and wraps inside -180..180', async () => {
      mockApi({})
      render(<App />)
      await textAt(0.3, 0.4)
      const handle = screen.getByRole('button', { name: 'Rotate the text' })
      const pivot = [0.3 * 360, 0.4 * 368]

      fireEvent.pointerDown(handle, { pointerId: 2, button: 0, ...onCanvasAt(pivot[0] + 100, pivot[1]) })
      fireEvent.pointerMove(handle, { pointerId: 2, ...onCanvasAt(pivot[0] - 100, pivot[1] - 10) })
      fireEvent.pointerMove(handle, { pointerId: 2, ...onCanvasAt(pivot[0], pivot[1] - 100) })

      const rotation = useComposer.getState().texts[0].rotation
      expect(rotation).toBeGreaterThanOrEqual(-180)
      expect(rotation).toBeLessThanOrEqual(180)
      expect(rotation).toBeCloseTo(-90, 0)
    })
  })
})

describe('rotating the note while placing it (S24)', () => {
  async function placing() {
    const fetchMock = mockApi({})
    render(<App />)
    await openComposer()
    say(boxes()[0], 'hola')
    fireEvent.click(pinButton())
    return { fetchMock, handle: screen.getByRole('button', { name: 'Rotate the note' }) }
  }
  /** The note sits at 500,400 with its handle straight above; the pointer sweeps `degrees` clockwise round it. */
  const sweep = (handle: HTMLElement, degrees: number) => {
    const a = (degrees * Math.PI) / 180
    fireEvent.pointerDown(handle, { pointerId: 7, button: 0, clientX: 500 * k, clientY: 300 * k })
    fireEvent.pointerMove(handle, { pointerId: 7, clientX: (500 + 100 * Math.sin(a)) * k, clientY: (400 - 100 * Math.cos(a)) * k })
    fireEvent.pointerUp(handle, { pointerId: 7 })
  }
  const enter = () => fireEvent.keyDown(screen.getByRole('group', { name: 'Note to pin' }), { key: 'Enter' })

  describe.each([1, 0.9])('at UI scale %s', (scale) => {
    beforeEach(() => setScale(scale))

    it('turns the note with the pointer', async () => {
      const { fetchMock, handle } = await placing()

      sweep(handle, -7)
      enter()
      await waitFor(() => expect(posted(fetchMock)).toHaveLength(1))

      expect(posted(fetchMock)[0].rotation).toBeCloseTo(-7, 0)
    })

    it.each([[40, 12], [-90, -12]])('never past ±12°: a sweep of %s° gives %s', async (degrees, expected) => {
      const { fetchMock, handle } = await placing()

      sweep(handle, degrees)
      enter()
      await waitFor(() => expect(posted(fetchMock)).toHaveLength(1))

      expect(posted(fetchMock)[0].rotation).toBe(expected)
    })
  })

  it('still turns with [ ] and with the buttons', async () => {
    const { fetchMock } = await placing()
    const group = screen.getByRole('group', { name: 'Note to pin' })

    fireEvent.keyDown(group, { key: ']' })
    fireEvent.click(screen.getByRole('button', { name: 'Rotate right' }))
    enter()
    await waitFor(() => expect(posted(fetchMock)).toHaveLength(1))

    expect(posted(fetchMock)[0].rotation).toBe(6)
  })

  it('names the handle in both languages with a tooltip', async () => {
    const { handle } = await placing()

    expect(handle.getAttribute('data-tip')).toBe('Rotate the note')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Español' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pegar en la heladera' }))
    expect(screen.getByRole('button', { name: 'Girar la nota' }).getAttribute('data-tip')).toBe('Girar la nota')
  })
})

describe('click outside collapses the composer (S26)', () => {
  const panel = () => screen.queryByRole('complementary', { name: 'New note' })

  it('collapses on a press outside and keeps the draft', async () => {
    mockApi({})
    render(<App />)
    await openComposer()
    say(boxes()[0], 'sigue aquí')

    fireEvent.pointerDown(screen.getByRole('region', { name: /Whole fridge/ }), { pointerId: 1, button: 0 })

    expect(panel()).toBeNull()
    const tab = screen.getByRole('button', { name: 'New note' })
    expect(tab.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(tab)
    expect(boxes()[0].value).toBe('sigue aquí')
  })

  it('stays open for presses inside the panel and inside its open picker', async () => {
    mockApi({})
    render(<App />)
    await openComposer()

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Draw' }), { pointerId: 1, button: 0 })
    fireEvent.click(screen.getByRole('button', { name: 'Stickers' }))
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Red apple' }), { pointerId: 2, button: 0 })
    fireEvent.pointerDown(screen.getByRole('group', { name: 'Note canvas' }), { pointerId: 3, button: 0 })
    fireEvent.click(screen.getByRole('combobox', { name: /Handwriting/ }))
    fireEvent.pointerDown(screen.getByRole('option', { name: /Gaegu/ }), { pointerId: 4, button: 0 })

    expect(panel()).not.toBeNull()
  })

  it('does not collapse while placing the note', async () => {
    mockApi({})
    render(<App />)
    await openComposer()
    say(boxes()[0], 'hola')
    fireEvent.click(pinButton())

    fireEvent.pointerDown(screen.getByRole('region', { name: /Whole fridge/ }), { pointerId: 1, button: 0 })

    expect(useComposer.getState().phase).toBe('placing')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(useComposer.getState().phase).toBe('open')
  })

  it('collapses on Escape and puts the keyboard on the tab; the open list takes the first Escape', async () => {
    mockApi({})
    render(<App />)
    await openComposer()
    say(boxes()[0], 'hola')
    fireEvent.click(screen.getByRole('combobox', { name: /Handwriting/ }))

    fireEvent.keyDown(screen.getByRole('combobox', { name: /Handwriting/ }), { key: 'Escape' })
    expect(panel()).not.toBeNull()
    expect(screen.queryByRole('listbox')).toBeNull()

    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Note text' }), { key: 'Escape' })

    expect(panel()).toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'New note' })))
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    expect(boxes()[0].value).toBe('hola')
  })

  it('does not take the keyboard to the tab after a press elsewhere', async () => {
    mockApi({})
    render(<App />)
    await openComposer()
    const zoomIn = screen.getByRole('button', { name: 'Zoom in' })
    zoomIn.focus()

    fireEvent.pointerDown(zoomIn, { pointerId: 1, button: 0 })

    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(zoomIn)
  })
})

describe('a note with several rotated boxes on the fridge', () => {
  it('draws every box turned about its corner and names the note after all of them', async () => {
    mockApi({
      notes: {
        body: notesBody([
          makeNote('a', HOURS, {
            texts: [
              { body: 'uno', x: 0.1, y: 0.1, rotation: 30, color: 'black', font: 'caveat' },
              { body: 'dos', x: 0.1, y: 0.5, rotation: -20, color: 'red', font: 'gaegu', size: 30 },
              { body: ' ', x: 0.5, y: 0.5, rotation: 0, color: 'black', font: 'caveat' },
            ],
          }),
        ]),
      },
    })
    render(<App />)

    const note = await screen.findByRole('article', { name: 'uno dos' })
    const one = within(note).getByText('uno')
    const two = within(note).getByText('dos')

    expect(one.style.transform).toBe('rotate(30deg)')
    expect(one.style.transformOrigin).toBe('0px 0px')
    expect(two.style.transform).toBe('rotate(-20deg)')
    expect(two.style.getPropertyValue('--ink')).toBe('#c0262d')
    expect(two.style.fontSize).toBe('30px')
    expect(note.querySelectorAll('.note__text')).toHaveLength(2)
  })
})
