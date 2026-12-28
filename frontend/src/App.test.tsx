import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import App from './App'
import { DAYS, HOURS, makeNote, mockApi, notesBody } from './test/fixtures'

function setLanguage(lang: 'es' | 'en') {
  const name = lang === 'es' ? 'Español' : 'English'
  fireEvent.click(screen.getByRole('button', { name }))
}

function cssVar(el: HTMLElement, name: string) {
  return el.style.getPropertyValue(name)
}

describe('shell', () => {
  it('still renders the project name', async () => {
    mockApi({})
    render(<App />)

    expect(screen.getByRole('heading', { level: 1, name: 'fridge-notes' })).toBeTruthy()
    await screen.findByText(/The fridge is empty|La heladera está vacía/)
  })

  it('labels the fridge region and shows static frames without invented numbers', async () => {
    mockApi({})
    render(<App />)
    setLanguage('es')

    expect(screen.getByRole('region', { name: /Heladera completa/ })).toBeTruthy()
    expect(screen.getByText('Hecho con amor desde un banco del internet')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Visitas totales: —' })).toBeTruthy()
    expect(screen.getByText('— personas en la cocina')).toBeTruthy()
    const tab = screen.getByRole('button', { name: 'Nota nueva' })
    expect(tab.hasAttribute('disabled')).toBe(false)
    expect(tab.getAttribute('aria-expanded')).toBe('false')
    await screen.findByText(/La heladera está vacía…/)
  })

  it('picks the browser language on first load', async () => {
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('es-AR')
    vi.resetModules()
    const rtl = await import('@testing-library/react')
    const { default: FreshApp } = await import('./App')
    mockApi({})

    rtl.render(<FreshApp />)

    expect(rtl.screen.getByText('Hecho con amor desde un banco del internet')).toBeTruthy()
    expect(document.documentElement.lang).toBe('es')
    await rtl.screen.findByText(/La heladera está vacía…/)
    rtl.cleanup()
  })

  it('switches every string with the ES/EN toggle', async () => {
    mockApi({})
    render(<App />)

    setLanguage('en')
    expect(screen.getByText('Made with love from an internet bench')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'English' }).getAttribute('aria-pressed')).toBe('true')
    expect(await screen.findByText(/The fridge is empty…/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'New note' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Zoom in' })).toBeTruthy()
    expect(document.documentElement.lang).toBe('en')

    setLanguage('es')
    expect(screen.getByText('Hecho con amor desde un banco del internet')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Español' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText(/La heladera está vacía…/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Nota nueva' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Acercar' })).toBeTruthy()
    expect(document.documentElement.lang).toBe('es')
  })
})

describe('fridge states', () => {
  it('shows a loading state until the notes arrive', async () => {
    mockApi({})
    render(<App />)
    setLanguage('es')

    expect(screen.getByText('Cargando la heladera…')).toBeTruthy()
    await waitFor(() => expect(screen.queryByText('Cargando la heladera…')).toBeNull())
  })

  it('shows the empty state when there are no notes', async () => {
    mockApi({})
    render(<App />)
    setLanguage('es')

    expect(await screen.findByText(/La heladera está vacía…/)).toBeTruthy()
    expect(screen.queryAllByRole('article')).toHaveLength(0)
  })

  it('shows the empty state when every note has expired', async () => {
    mockApi({
      notes: { body: notesBody([makeNote('old', 8 * DAYS, { text: { body: 'caducada', x: 0, y: 0, color: 'black', font: 'caveat' } })]) },
    })
    render(<App />)
    setLanguage('es')

    expect(await screen.findByText(/La heladera está vacía…/)).toBeTruthy()
  })

  it.each([
    ['es', 429, { code: 'rate_limited', retry_after: 30 }, 'Demasiadas solicitudes seguidas. Vuelve a intentarlo en 30 s.'],
    ['en', 429, { code: 'rate_limited', retry_after: 30 }, 'Too many requests. Try again in 30 s.'],
    ['es', 404, { code: 'fridge_not_found' }, 'No encontramos esa heladera.'],
    ['en', 404, { code: 'fridge_not_found' }, 'We could not find that fridge.'],
  ] as const)('translates API error codes (%s, %s)', async (lang, status, error, message) => {
    mockApi({ notes: { status, body: { error } } })
    render(<App />)
    setLanguage(lang)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(message)
    expect(screen.queryAllByRole('article')).toHaveLength(0)
  })

  it('offers a retry that loads the fridge after an error', async () => {
    const fetchMock = mockApi({ notes: { status: 429, body: { error: { code: 'rate_limited' } } } })
    render(<App />)
    setLanguage('en')
    await screen.findByRole('alert')

    fetchMock.mockImplementation(async (input) => {
      const path = new URL(String(input), 'http://localhost').pathname
      if (path.endsWith('/notes')) return Response.json(notesBody([makeNote('a', HOURS)]))
      return Response.json({ slug: 'global', name: 'global', capacity: 150, note_ttl_seconds: 604800, visible_count: 1 })
    })
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('article', { name: 'body a' })).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  const withVisible = (visible_count: number) => ({
    fridge: { body: { slug: 'global', name: 'global', capacity: 150, note_ttl_seconds: 604800, visible_count } },
  })

  it.each([
    ['es', 42, 'Espacio para 108 notas más'],
    ['en', 42, 'Room for 108 more notes'],
    ['es', 149, 'Espacio para 1 nota más'],
    ['en', 149, 'Room for 1 more note'],
    ['es', 150, 'La heladera está llena'],
    ['en', 150, 'The fridge is full'],
    ['en', 151, 'The fridge is full'],
  ] as const)('says how much room is left in plain words (%s, %s notes)', async (lang, visible, text) => {
    mockApi(withVisible(visible))
    render(<App />)
    setLanguage(lang)

    expect(await screen.findByText(text)).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.queryByText(/\d+ \/ \d+/)).toBeNull()
  })

  it('has no capacity bar and shows no placeholder number before the fridge loads', async () => {
    mockApi(withVisible(42))
    render(<App />)

    expect(screen.getByText('Room for — more notes')).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(await screen.findByText('Room for 108 more notes')).toBeTruthy()
  })
})

describe('notes', () => {
  it('renders each note at its place, rotation and stacking order with an accessible name', async () => {
    mockApi({
      notes: {
        body: notesBody([
          makeNote('under', 2 * HOURS, {
            z: 4,
            // float32 values as the backend returns them: never rendered or compared raw
            x: 0.25,
            y: 0.10000000149011612,
            rotation: 5.300000190734863,
            text: { body: 'Hola desde la cocina', x: 0.1, y: 0.1, color: 'blue', font: 'caveat' },
          }),
          makeNote('over', 2 * HOURS, {
            z: 9,
            x: 0.6000000238418579,
            y: 0.5,
            rotation: -7.5,
            text: { body: 'Encima de todo', x: 0.1, y: 0.1, color: 'black', font: 'gaegu' },
          }),
        ]),
      },
    })
    render(<App />)

    const first = await screen.findByRole('article', { name: 'Hola desde la cocina' })
    const second = screen.getByRole('article', { name: 'Encima de todo' })
    expect(first.style.left).toBe('25%')
    expect(first.style.top).toBe('10%')
    expect(cssVar(first, '--r')).toBe('5.3deg')
    expect(second.style.left).toBe('60%')
    expect(second.style.top).toBe('50%')
    expect(cssVar(second, '--r')).toBe('-7.5deg')
    expect(Number(cssVar(second, '--z'))).toBeGreaterThan(Number(cssVar(first, '--z')))
    expect(first.getAttribute('tabindex')).toBe('0')
  })

  it.each([
    ['caveat', 'Caveat'],
    ['gaegu', 'Gaegu'],
    ['patrick-hand', 'Patrick Hand'],
    ['reenie-beanie', 'Reenie Beanie'],
    ['shadows-into-light', 'Shadows Into Light'],
    ['not-in-catalog', 'cursive'],
  ])('maps the %s font slug to the %s family', async (slug, family) => {
    mockApi({
      notes: {
        body: notesBody([
          makeNote('a', HOURS, { text: { body: 'Letra', x: 0.1, y: 0.1, color: 'black', font: slug } }),
        ]),
      },
    })
    render(<App />)

    expect((await screen.findByText('Letra')).style.fontFamily).toContain(family)
  })

  it('draws the text with its font, colour and position inside the note', async () => {
    mockApi({
      notes: {
        body: notesBody([
          makeNote('a', HOURS, {
            text: { body: 'Con letra', x: 0.2, y: 0.3, color: 'red', font: 'reenie-beanie' },
          }),
        ]),
      },
    })
    render(<App />)

    const text = await screen.findByText('Con letra')
    expect(text.style.fontFamily).toContain('Reenie Beanie')
    expect(text.style.left).toBe('20%')
    expect(text.style.top).toBe('30%')
    expect(cssVar(text, '--ink')).toBe('#c0262d')
  })

  it('never renders note text as HTML', async () => {
    mockApi({
      notes: {
        body: notesBody([
          makeNote('a', HOURS, {
            text: { body: '<img src=x onerror=alert(1)>', x: 0.1, y: 0.1, color: 'black', font: 'caveat' },
          }),
        ]),
      },
    })
    const { container } = render(<App />)

    await screen.findByRole('article')
    expect(container.querySelector('img[src="x"]')).toBeNull()
  })

  it.each([
    ['es', 'Nota con dibujo y stickers'],
    ['en', 'Note with a drawing and stickers'],
  ] as const)('names notes without text from what they hold (%s)', async (lang, bothName) => {
    mockApi({
      notes: {
        body: notesBody([
          makeNote('both', HOURS, {
            text: null,
            drawing: { strokes: [{ points: [[0.1, 0.1], [0.5, 0.5]], color: 'red' }], shapes: [] },
            stickers: [{ id: '1F600', x: 0.5, y: 0.5, rotation: 0, scale: 1 }],
          }),
          makeNote('draw', HOURS, {
            text: null,
            drawing: { strokes: [{ points: [[0.1, 0.1], [0.5, 0.5]], color: 'red' }], shapes: [] },
          }),
          makeNote('stick', HOURS, {
            text: null,
            stickers: [{ id: '1F600', x: 0.5, y: 0.5, rotation: 0, scale: 1 }],
          }),
        ]),
      },
    })
    render(<App />)
    setLanguage(lang)

    expect(await screen.findByRole('article', { name: bothName })).toBeTruthy()
    const names = screen.getAllByRole('article').map((n) => n.getAttribute('aria-label'))
    expect(names).toHaveLength(3)
    expect(new Set(names).size).toBe(3)
  })

  it('renders strokes and drawing shapes as vector paths in their colours', async () => {
    mockApi({
      notes: {
        body: notesBody([
          makeNote('d', HOURS, {
            text: null,
            drawing: {
              strokes: [{ points: [[0.1, 0.1], [0.3, 0.4], [0.5, 0.5]], color: 'red' }],
              shapes: [{ shape: 'heart', x: 0.5, y: 0.5, size: 0.3, rotation: 10, color: 'green' }],
            },
          }),
        ]),
      },
    })
    render(<App />)

    const note = await screen.findByRole('article')
    expect(note.querySelectorAll('svg path[stroke="#c0262d"]')).toHaveLength(1)
    expect(note.querySelectorAll('svg [stroke="#1f7a3a"]')).toHaveLength(1)
  })

  it('does not render expired notes and fades older ones more', async () => {
    mockApi({
      notes: {
        body: notesBody([
          makeNote('expired', 8 * DAYS, {
            text: { body: 'ya caducó', x: 0.1, y: 0.1, color: 'black', font: 'caveat' },
          }),
          makeNote('old', 5 * DAYS, {
            text: { body: 'nota vieja', x: 0.1, y: 0.1, color: 'black', font: 'caveat' },
          }),
          makeNote('fresh', HOURS, {
            text: { body: 'nota nueva', x: 0.1, y: 0.1, color: 'black', font: 'caveat' },
          }),
        ]),
      },
    })
    render(<App />)

    const old = await screen.findByRole('article', { name: 'nota vieja' })
    const fresh = screen.getByRole('article', { name: 'nota nueva' })
    expect(screen.queryByRole('article', { name: 'ya caducó' })).toBeNull()
    expect(screen.getAllByRole('article')).toHaveLength(2)
    const age = (n: HTMLElement) => Number(cssVar(n, '--age'))
    const fade = (n: HTMLElement) => Number(cssVar(n, '--fade'))
    expect(age(old)).toBeGreaterThan(age(fresh))
    expect(fade(old)).toBeGreaterThan(fade(fresh))
    expect(age(old)).toBeCloseTo(5 / 7, 1)
    expect(fade(fresh)).toBeLessThan(0.01)
    expect(fade(old)).toBeLessThanOrEqual(0.9)
  })

  it('labels the age of each note, only once it is revealed (S3)', async () => {
    mockApi({
      notes: {
        body: notesBody([
          makeNote('d', 3 * DAYS + HOURS),
          makeNote('h', 5 * HOURS, { x: 0.2 }),
          makeNote('m', 12 * 60_000, { x: 0.3 }),
          makeNote('n', 10_000, { x: 0.4 }),
        ]),
      },
    })
    render(<App />)
    setLanguage('es')

    const notes = await screen.findAllByRole('article')
    expect(notes.flatMap((n) => [...n.querySelectorAll('time')])).toHaveLength(0)
    const labels = notes.map((n) => {
      fireEvent.mouseEnter(n)
      const label = within(n).getByText(/^(hace|ahora)/).textContent
      fireEvent.mouseLeave(n)
      expect(within(n).queryByText(/^(hace|ahora)/)).toBeNull()
      return label
    })
    expect(labels.sort()).toEqual(['ahora', 'hace 12 min', 'hace 3 d', 'hace 5 h'])
  })

  it('keeps shaped notes clipped and moves their metadata to a tag outside the silhouette', async () => {
    mockApi({
      notes: {
        body: notesBody([
          makeNote('heart', 2 * DAYS, {
            paper_shape: 'heart',
            text: { body: 'con forma', x: 0.3, y: 0.4, color: 'black', font: 'caveat' },
          }),
        ]),
      },
    })
    render(<App />)
    setLanguage('es')

    const note = await screen.findByRole('article', { name: 'con forma' })
    const body = within(note).getByText('con forma')
    expect(within(note).queryByText('hace 2 d')).toBeNull()
    fireEvent.focus(note)
    const age = within(note).getByText('hace 2 d')
    expect(body.closest('[data-paper-shape]')?.getAttribute('data-paper-shape')).toBe('heart')
    expect(age.closest('[data-paper-shape]')).toBeNull()
  })

  it('has no on-note actions at rest', async () => {
    mockApi({ notes: { body: notesBody([makeNote('a', HOURS)]) } })
    render(<App />)

    const note = await screen.findByRole('article')
    expect(within(note).queryAllByRole('button')).toHaveLength(0)
  })
})

describe('zoom and pan', () => {
  async function renderFridge() {
    mockApi({ notes: { body: notesBody([makeNote('a', HOURS)]) } })
    render(<App />)
    setLanguage('en')
    await screen.findByRole('article')
    return screen.getByRole('region', { name: /Whole fridge/ })
  }
  const zoomValue = () => screen.getByText(/^\d+ %$/).textContent

  it('starts fitted to the whole fridge, edges included', async () => {
    await renderFridge()

    // 1000x800 viewport over a 1090x1580 fridge world: height is the limit.
    expect(zoomValue()).toBe('51 %')
    expect(screen.getByRole('button', { name: 'Zoom out' }).getAttribute('aria-disabled')).toBe('false')
  })

  it('zooms with the buttons and restores the fit view', async () => {
    await renderFridge()

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(zoomValue()).toBe('63 %')
    expect(screen.getByRole('button', { name: 'Zoom out' }).getAttribute('aria-disabled')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(zoomValue()).toBe('79 %')
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    expect(zoomValue()).toBe('63 %')

    fireEvent.click(screen.getByRole('button', { name: 'Fit the whole fridge' }))
    expect(zoomValue()).toBe('51 %')
  })

  it('zooms out two steps past fit and stops there', async () => {
    await renderFridge()

    const zoomOut = screen.getByRole('button', { name: 'Zoom out' })
    fireEvent.click(zoomOut)
    expect(zoomValue()).toBe('41 %')
    fireEvent.click(zoomOut)
    expect(zoomValue()).toBe('32 %')
    expect(zoomOut.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(zoomOut)
    expect(zoomValue()).toBe('32 %')

    fireEvent.click(screen.getByRole('button', { name: 'Fit the whole fridge' }))
    expect(zoomValue()).toBe('51 %')
  })

  it('zooms and fits with + − 0 and pans with the arrow keys', async () => {
    const region = await renderFridge()
    const world = region.querySelector<HTMLElement>('[data-world]')!

    fireEvent.keyDown(region, { key: '+' })
    expect(zoomValue()).toBe('63 %')
    const before = world.style.transform
    fireEvent.keyDown(region, { key: 'ArrowDown' })
    expect(world.style.transform).not.toBe(before)
    fireEvent.keyDown(region, { key: '-' })
    expect(zoomValue()).toBe('51 %')
    fireEvent.keyDown(region, { key: '+' })
    fireEvent.keyDown(region, { key: '0' })
    expect(zoomValue()).toBe('51 %')
  })

  it('zooms with the mouse wheel', async () => {
    const region = await renderFridge()

    fireEvent.wheel(region, { deltaY: -100 })
    expect(zoomValue()).toBe('59 %')
    fireEvent.wheel(region, { deltaY: 100 })
    expect(zoomValue()).toBe('51 %')
  })

  it('pans a focused note into view when zoomed in, and leaves the fit view alone', async () => {
    mockApi({ notes: { body: notesBody([makeNote('far', HOURS, { x: 0.9, y: 0.9 })]) } })
    render(<App />)
    setLanguage('en')
    const note = await screen.findByRole('article')
    const region = screen.getByRole('region', { name: /Whole fridge/ })
    const world = region.querySelector<HTMLElement>('[data-world]')!

    const fitTransform = world.style.transform
    fireEvent.focus(note)
    expect(world.style.transform).toBe(fitTransform)

    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    const zoomed = world.style.transform
    fireEvent.focus(note)

    expect(world.style.transform).not.toBe(zoomed)
  })

  it('pans by dragging once zoomed in', async () => {
    const region = await renderFridge()
    const world = region.querySelector<HTMLElement>('[data-world]')!
    fireEvent.keyDown(region, { key: '+' })
    const before = world.style.transform

    fireEvent.pointerDown(region, { pointerId: 1, button: 0, clientX: 300, clientY: 300 })
    fireEvent.pointerMove(region, { pointerId: 1, clientX: 300, clientY: 240 })
    fireEvent.pointerUp(region, { pointerId: 1, clientX: 300, clientY: 240 })

    expect(world.style.transform).not.toBe(before)
    expect(zoomValue()).toBe('63 %')
  })
})
