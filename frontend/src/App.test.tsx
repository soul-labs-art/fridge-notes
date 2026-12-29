/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import App from './App'
import { CATALOG, DAYS, HOURS, makeNote, mockApi, notesBody } from './test/fixtures'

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

describe('the first load', () => {
  // index.html: the blurred kitchen over everything, the crawlable text parked in a <noscript> inside #root.
  const STATIC_PAGE = '<div class="boot" aria-hidden="true"></div>'
    + '<div id="root"><noscript><main class="boot__card"><h1>fridge-notes</h1></main></noscript></div>'
  const backdrop = () => document.querySelector('.boot')
  const MOTION = '(prefers-reduced-motion: reduce)'
  const PHOTOS = '<link rel="preload" as="image" href="/collage/kitchen-blur3-v2.webp" media="not all and (max-aspect-ratio: 1/1)">'
    + '<link rel="preload" as="image" href="/collage/kitchen-mobile-blur3-v2.webp" media="(max-aspect-ratio: 1/1)">'
    + '<link rel="preload" as="image" href="/collage/fridge.webp">'

  /** A landscape window, with or without reduced motion; every photo decodes through `decode`. */
  function stubBrowser(options: { reduced?: boolean; decode?: (path: string) => Promise<void>; asked?: string[] } = {}) {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === MOTION ? Boolean(options.reduced) : query.startsWith('not all') }))
    vi.stubGlobal('Image', class {
      path = ''
      set src(value: string) {
        this.path = new URL(value, location.href).pathname
        options.asked?.push(this.path)
      }
      decode() { return options.decode?.(this.path) ?? Promise.resolve() }
    })
  }

  /** The app of the tests: a fridge region that is ready when told to, like FridgeViewport's. */
  function stubApp(notes: ReactNode = null) {
    const scene = { ready: () => document.getElementById('fridge')!.setAttribute('data-ready', 'true') }
    vi.doMock('./App', () => ({ default: () => <div id="fridge">the app{notes}</div> }))
    return scene
  }

  // Long enough for the few animation frames the backdrop waits for to have gone by.
  const leave = () => new Promise((resolve) => setTimeout(resolve, 150))

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
    document.head.querySelectorAll('link[rel="preload"], link[rel="stylesheet"]').forEach((link) => link.remove())
    vi.doUnmock('./App')
    vi.doUnmock('./features/share/RenderShare')
    vi.resetModules()
  })

  it('starts the route-specific module before waiting for styles', () => {
    const main = readFileSync('src/main.tsx', 'utf8')
    expect(main).not.toMatch(/^import App from '\.\/App'$/m)
    expect(main).toMatch(/location\.pathname === '\/_render\/share'\s*\?\s*import\('\.\/features\/share\/RenderShare'\)\s*:\s*import\('\.\/App'\)/)
    expect(main.indexOf("import('./features/share/RenderShare')")).toBeLessThan(main.indexOf('Promise.all([stylesheetsLoaded()'))
  })

  it.each([
    ['/_render/share?format=wide', 'renderer', 'app'],
    ['/_render/share/', 'app', 'renderer'],
    ['/', 'app', 'renderer'],
  ])('warms only the chosen page for %s before styles arrive', async (path, chosen, other) => {
    document.body.innerHTML = STATIC_PAGE
    document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="/assets/index-test.css" media="print">')
    const sheet = document.head.querySelector('link[rel="stylesheet"]')!
    history.replaceState(null, '', path)
    stubBrowser()
    const loaded: string[] = []
    vi.doMock('./App', () => { loaded.push('app'); return { default: () => <p>app page</p> } })
    vi.doMock('./features/share/RenderShare', () => { loaded.push('renderer'); return { default: () => <p>renderer page</p> } })

    await import('./main')
    await waitFor(() => expect(loaded).toEqual([chosen]))
    expect(screen.queryByText(`${chosen} page`)).toBeNull()
    expect(loaded).not.toContain(other)
    sheet.dispatchEvent(new Event('load'))
    expect(await screen.findByText(`${chosen} page`)).toBeTruthy()
    expect(loaded).toEqual([chosen])
  })

  it.each([
    ['/_render/share?format=wide', './features/share/RenderShare'],
    ['/', './App'],
  ])('shows the error boundary when the page import fails for %s', async (path, module) => {
    document.body.innerHTML = STATIC_PAGE
    document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="/assets/index-test.css" media="print">')
    const sheet = document.head.querySelector('link[rel="stylesheet"]')!
    history.replaceState(null, '', path)
    stubBrowser()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const failure = new Error('page import failed')
    let attempted = false
    vi.doMock(module, () => { attempted = true; throw failure })

    await import('./main')
    await waitFor(() => expect(attempted).toBe(true))
    expect(screen.queryByRole('alert')).toBeNull()
    sheet.dispatchEvent(new Event('load'))

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Reload page|Recargar página/ })).toBeTruthy()
  })

  it('starts the app only once the stylesheet, loaded without blocking the first paint, has arrived', async () => {
    document.body.innerHTML = STATIC_PAGE
    document.head.insertAdjacentHTML('beforeend', '<link rel="stylesheet" href="/assets/index-test.css" media="print">')
    const sheet = document.head.querySelector('link[rel="stylesheet"]')!
    stubBrowser()
    stubApp()

    await import('./main')
    await leave()
    expect(screen.queryByText('the app')).toBeNull()

    sheet.dispatchEvent(new Event('load'))

    expect(await screen.findByText('the app')).toBeTruthy()
  })

  it('keeps the blurred backdrop over the app until the scene is ready, then fades it out once', async () => {
    document.body.innerHTML = STATIC_PAGE
    document.head.insertAdjacentHTML('beforeend', PHOTOS)
    const asked: string[] = []
    stubBrowser({ asked })
    const scene = stubApp()

    await import('./main')
    await screen.findByText('the app')
    // The photos of a landscape window are asked for, the portrait crop is not.
    expect(asked.sort()).toEqual(['/collage/fridge.webp', '/collage/kitchen-blur3-v2.webp'])
    await leave()
    expect(backdrop()).not.toBeNull()
    expect(backdrop()!.classList.contains('boot--leaving')).toBe(false)

    scene.ready()
    await waitFor(() => expect(backdrop()!.classList.contains('boot--leaving')).toBe(true))
    // The fade finishes with the transition; only then is the backdrop dropped.
    expect(backdrop()).not.toBeNull()
    fireEvent.transitionEnd(backdrop()!)
    expect(backdrop()).toBeNull()
  })

  it('lifts the backdrop as soon as the error screen is up, without waiting for a fridge that will not come', async () => {
    document.body.innerHTML = STATIC_PAGE
    stubBrowser()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.doMock('./App', () => ({ default: () => { throw new Error('the app crashed') } }))

    await import('./main')

    expect(await screen.findByRole('alert')).toBeTruthy()
    await waitFor(() => expect(backdrop()!.classList.contains('boot--leaving')).toBe(true))
  })

  it('waits for the photos too, not only the data', async () => {
    document.body.innerHTML = STATIC_PAGE
    document.head.insertAdjacentHTML('beforeend', PHOTOS)
    let decoded!: () => void
    const photos = new Promise<void>((resolve) => { decoded = resolve })
    stubBrowser({ decode: () => photos })
    const scene = stubApp()

    await import('./main')
    await screen.findByText('the app')
    scene.ready()
    await leave()
    expect(backdrop()!.classList.contains('boot--leaving')).toBe(false)

    decoded()
    await waitFor(() => expect(backdrop()!.classList.contains('boot--leaving')).toBe(true))
  })

  it('waits for the pictures the notes draw too: stickers, magnets and paper textures', async () => {
    document.body.innerHTML = STATIC_PAGE
    stubBrowser({ decode: (path) => (path === '/stickers/d2/rabbit.svg' || path.endsWith('/aged-foxed.webp') ? notePictures : Promise.resolve()) })
    let drawn!: () => void
    const notePictures = new Promise<void>((resolve) => { drawn = resolve })
    const scene = stubApp(
      <div className="note">
        <img src="/stickers/d2/rabbit.svg" alt="" />
        <i className="note__tex" style={{ backgroundImage: 'url(/collage/paper/aged-foxed.webp)' }} />
      </div>,
    )

    await import('./main')
    await screen.findByText('the app')
    scene.ready()
    await leave()
    expect(backdrop()!.classList.contains('boot--leaving')).toBe(false)

    drawn()
    await waitFor(() => expect(backdrop()!.classList.contains('boot--leaving')).toBe(true))
  })

  it('swaps without a fade for people who ask for reduced motion', async () => {
    document.body.innerHTML = STATIC_PAGE
    stubBrowser({ reduced: true })
    const scene = stubApp()

    await import('./main')
    await screen.findByText('the app')
    scene.ready()

    await waitFor(() => expect(backdrop()).toBeNull())
  })

  it('reveals the app even if a photo cannot be decoded', async () => {
    document.body.innerHTML = STATIC_PAGE
    document.head.insertAdjacentHTML('beforeend', PHOTOS)
    stubBrowser({ decode: () => Promise.reject(new Error('broken')) })
    const scene = stubApp()

    await import('./main')
    await screen.findByText('the app')
    scene.ready()

    await waitFor(() => expect(backdrop()!.classList.contains('boot--leaving')).toBe(true))
  })

  it('never waits more than four seconds for a scene that does not get ready', async () => {
    document.body.innerHTML = STATIC_PAGE
    stubBrowser()
    stubApp()
    vi.useFakeTimers()

    await import('./main')
    await vi.advanceTimersByTimeAsync(3900)
    expect(backdrop()!.classList.contains('boot--leaving')).toBe(false)

    await vi.advanceTimersByTimeAsync(300)
    expect(backdrop()!.classList.contains('boot--leaving')).toBe(true)
  })

  it('drops the backdrop at once on the renderer page, whose screenshot must show only the card', async () => {
    document.body.innerHTML = STATIC_PAGE
    history.replaceState(null, '', '/_render/share?at=2026-12-22T12:00:00Z&format=wide')
    stubBrowser()
    vi.doMock('./features/share/RenderShare', () => ({ default: () => <p>renderer page</p> }))

    await import('./main')

    expect(backdrop()).toBeNull()
    expect(await screen.findByText('renderer page')).toBeTruthy()
  })

  it('marks the fridge region ready once the notes and the catalog have arrived', async () => {
    mockApi({ notes: { body: notesBody([makeNote('a', HOURS)]) } })
    render(<App />)
    const region = screen.getByRole('region', { name: /Whole fridge/ })
    expect(region.getAttribute('data-ready')).toBeNull()

    await screen.findByRole('article')

    expect(region.getAttribute('data-ready')).toBe('true')
  })

  it('marks an empty fridge ready too, and one that failed to load', async () => {
    mockApi({})
    const empty = render(<App />)
    await screen.findByText(/The fridge is empty/)
    expect(screen.getByRole('region', { name: /Whole fridge/ }).getAttribute('data-ready')).toBe('true')
    empty.unmount()

    mockApi({ notes: { status: 429, body: { error: { code: 'rate_limited' } } } })
    render(<App />)
    await screen.findByRole('alert')
    expect(screen.getByRole('region', { name: /Whole fridge/ }).getAttribute('data-ready')).toBe('true')
  })
})

describe('the share card code stays off the first load', () => {
  afterEach(() => {
    vi.doUnmock('./features/share/ShareCard')
    vi.doUnmock('./features/share/RenderShare')
    vi.resetModules()
  })

  /** A fresh app whose two lazy share modules are stand-ins that count how often they are evaluated. */
  async function freshApp(path: string) {
    vi.resetModules()
    const loaded = { card: 0, render: 0 }
    vi.doMock('./features/share/ShareCard', () => {
      loaded.card++
      return { ShareCard: () => <p>share card</p> }
    })
    vi.doMock('./features/share/RenderShare', () => {
      loaded.render++
      return { default: () => <p>render share</p> }
    })
    history.replaceState(null, '', path)
    mockApi({})
    const { default: FreshApp } = await import('./App')
    return { FreshApp, loaded }
  }

  it('loads none of it for the fridge', async () => {
    const { FreshApp, loaded } = await freshApp('/')
    render(<FreshApp />)
    await screen.findByText(/The fridge is empty/)

    expect(loaded).toEqual({ card: 0, render: 0 })
  })

  it('loads only the card for a note link', async () => {
    const { FreshApp, loaded } = await freshApp('/n/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    render(<FreshApp />)

    expect(await screen.findByText('share card')).toBeTruthy()
    expect(loaded).toEqual({ card: 1, render: 0 })
  })

  it('loads only the renderer page for /_render/share', async () => {
    const { FreshApp, loaded } = await freshApp('/_render/share?at=2026-12-22T12:00:00Z&format=wide')
    render(<FreshApp />)

    expect(await screen.findByText('render share')).toBeTruthy()
    expect(loaded).toEqual({ card: 0, render: 1 })
  })
})

describe('reads started from index.html', () => {
  const asked = (fetchMock: ReturnType<typeof mockApi>) => fetchMock.mock.calls.map(([url]) => String(url))
  const early = (path: string, body: unknown) => {
    window.__early = {
      ...window.__early,
      [path]: { response: Promise.resolve(Response.json(body)), signal: AbortSignal.timeout(15_000), done: Date.now() },
    }
  }

  afterEach(() => {
    delete window.__early
  })

  it('shows the fridge from the notes and catalog the page already asked for, and does not ask for them again', async () => {
    const fetchMock = mockApi({ notes: { body: notesBody([makeNote('late', HOURS, { text: { body: 'From the network', x: 0.1, y: 0.1, color: 'black', font: 'caveat' } })]) } })
    early('/api/fridges/global/notes', notesBody([makeNote('early', HOURS, { text: { body: 'From the page', x: 0.1, y: 0.1, color: 'black', font: 'caveat' } })]))
    early('/api/catalog', CATALOG)

    render(<App />)

    await screen.findByRole('article', { name: 'From the page' })
    expect(screen.queryByRole('article', { name: 'From the network' })).toBeNull()
    expect(asked(fetchMock)).not.toContain('/api/fridges/global/notes')
    expect(asked(fetchMock)).not.toContain('/api/catalog')
    expect(window.__early).toEqual({})
  })

  it('opens a past view from its own read, not from the live notes the page started', async () => {
    history.replaceState(null, '', '/?at=2026-12-20T23:59:59.999Z')
    const fetchMock = mockApi({ notesAt: (at) => ({ body: { at, notes: [makeNote('then', 2 * DAYS, { text: { body: 'From the past', x: 0.1, y: 0.1, color: 'black', font: 'caveat' } })] } }) })
    early('/api/catalog', CATALOG)

    render(<App />)

    await screen.findByRole('article', { name: 'From the past' })
    expect(asked(fetchMock).some((url) => url.startsWith('/api/fridges/global/notes?at='))).toBe(true)
    expect(asked(fetchMock)).not.toContain('/api/catalog')
  })
})
