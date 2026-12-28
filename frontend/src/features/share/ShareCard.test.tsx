/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '../../App'
import i18n from '../../i18n'
import { HOURS, NOW, SAVED_STICKERS, makeNote, mockApi } from '../../test/fixtures'

const css = readFileSync('src/styles/share.css', 'utf8')
const tokens = readFileSync('src/styles/tokens.css', 'utf8')
const chrome = readFileSync('src/styles/chrome.css', 'utf8')
const NOTE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

const notes = [
  makeNote('a', HOURS, { stamps: [{ stamp: 'heart', x: 0.3, y: 0.6 }], stickers: SAVED_STICKERS, texts: [
    { body: 'uno', x: 0.1, y: 0.1, rotation: 30, color: 'black', font: 'caveat' },
    { body: 'dos', x: 0.1, y: 0.5, rotation: -12, color: 'red', font: 'gaegu' },
  ] }),
  makeNote('b', 2 * HOURS, { x: 0.2, y: 0.3, stamps: [{ stamp: 'star', x: 0.4, y: 0.2 }] }),
]

function openCard(path: string, options: Parameters<typeof mockApi>[0] = {}) {
  history.replaceState(null, '', path)
  mockApi({
    shareView: () => ({ body: { at: NOW.toISOString(), notes: path.startsWith('/n/') ? [{ ...notes[1], id: NOTE_ID }] : notes } }),
    visitors: () => ({ body: { date: '2026-12-22', count: 4218 } }),
    ...options,
  })
  return render(<App />)
}

const card = () => document.querySelector<HTMLElement>('main.share-card')!
const AT = encodeURIComponent(NOW.toISOString())

describe('the share card looks like the canvas artboard (S22)', () => {
  it.each(['story', 'square', 'wide'])('has the artboard\'s composition in %s', async (format) => {
    openCard(`/_render/share?at=${AT}&format=${format}&publicHost=example.com`)

    await screen.findByText('2 notes')
    const root = card()
    expect(root.classList.contains(`share-card--${format}`)).toBe(true)
    expect(root.textContent).not.toContain('example.com')
    // A taped paper title with the site name, the picture of the fridge, an info window and the bench postmark.
    const head = root.querySelector('.sc-head')!
    expect(head.querySelectorAll('.sc-tp')).toHaveLength(2)
    expect(within(head as HTMLElement).getByText('fridge-notes')).toBeTruthy()
    expect(within(head as HTMLElement).getByRole('heading', { level: 1 }).textContent).toBe('A moment on the fridge')
    expect(root.querySelector('.sc-hero .world')).not.toBeNull()
    const win = root.querySelector('.sc-win') as HTMLElement
    expect(win.querySelector('.sc-tb')?.textContent).toBe('fridge.txt')
    // The phrase is the postmark's accessible name; it is stamped on the paper body of the info window, not a strip of text.
    const stamp = within(root).getByRole('img', { name: 'Made with love from an internet bench' })
    expect(stamp.classList.contains('stamp')).toBe(true)
    expect(stamp.closest('.sc-info .sc-win .collage-window')).not.toBeNull()
    expect(stamp.closest('.title-bar, .sc-st')).toBeNull()
    expect(root.querySelector('.share-card__phrase, .sc-phrase')).toBeNull()
  })

  it.each(['en', 'es'])('draws the bottom panels as the page\'s paper cut-outs, in %s (S25)', async (lang) => {
    await i18n.changeLanguage(lang)
    openCard(`/_render/share?at=${AT}&format=story`)

    await screen.findByText(lang === 'en' ? '2 notes' : '2 notas')
    const win = card().querySelector('.sc-win') as HTMLElement
    // The same markup as the visitors window: torn paper and tape; the printed grid is `.cut::after`.
    expect(win.classList.contains('cut')).toBe(true)
    expect(win.querySelector(':scope > .cut__paper')).not.toBeNull()
    expect(win.querySelectorAll(':scope > .cut__tape')).toHaveLength(1)
    expect(win.querySelector('.window.collage-window > .title-bar .title-bar-text')?.textContent).toBe(lang === 'en' ? 'fridge.txt' : 'heladera.txt')
    expect(win.querySelector('.window > .window-body time')).not.toBeNull()
    const stamp = within(card()).getByRole('img', { name: lang === 'en' ? 'Made with love from an internet bench' : 'Hecho con amor desde un banco del internet' })
    expect(win.contains(stamp)).toBe(true)
    expect(win.querySelector('.title-bar')!.contains(stamp)).toBe(false)
  })

  it.each([
    ['en', 'This moment or note is unavailable.', 'We could not load this card.'],
    ['es', 'Este momento o nota ya no está disponible.', 'No pudimos cargar esta tarjeta.'],
  ])('shows the unavailable and failed states on the page\'s collage panel, in %s (S25, S26)', async (lang, missing, failed) => {
    await i18n.changeLanguage(lang)
    const gone = { status: 404, body: { error: { code: 'note_not_found' } } }
    for (const [path, message] of [[`/n/${NOTE_ID}`, missing], [`/_render/share?at=${AT}&format=story`, failed]]) {
      const view = openCard(path, { shareView: () => gone })

      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toBe(message)
      const panel = alert.closest('.cut') as HTMLElement
      expect(panel).not.toBeNull()
      expect(panel.querySelector(':scope > .cut__paper')).not.toBeNull()
      expect(panel.querySelectorAll(':scope > .cut__tape')).toHaveLength(1)
      expect(panel.querySelector('.window.collage-window > .title-bar .title-bar-text')?.textContent).toBe('fridge-notes')
      expect(alert.closest('.window-body')).not.toBeNull()
      expect(card().contains(panel)).toBe(true)
      // No empty stats window under an error: the error panel is the only cut-out and nothing is stamped.
      expect(card().querySelector('.sc-win')).toBeNull()
      expect(card().querySelectorAll('.cut')).toHaveLength(1)
      expect(card().querySelector('.stamp')).toBeNull()
      view.unmount()
    }
  })

  it('preserves note and visit totals and the timestamp without a reaction total', async () => {
    openCard(`/_render/share?at=${AT}&format=square`)

    const win = (await screen.findByText('2 notes')).closest('.sc-win') as HTMLElement
    await waitFor(() => expect(win.textContent).toContain('Total visits: 4218'))
    expect([...win.querySelectorAll('.sc-st li')].map((li) => li.textContent)).toEqual([
      expect.stringMatching(/Dec 22, 2026.*UTC/), '2 notes', 'Total visits: 4218',
    ])
    const when = win.querySelector('time')!
    expect(when.getAttribute('datetime')).toBe(NOW.toISOString())
    expect(when.textContent).toMatch(/Dec 22, 2026.*UTC/)
  })

  it('speaks Spanish, with the phrase of the canvas', async () => {
    await i18n.changeLanguage('es')
    openCard(`/_render/share?at=${AT}&format=story`)

    await screen.findByText('2 notas')
    expect(screen.getByRole('img', { name: 'Hecho con amor desde un banco del internet' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Un momento en la heladera')
    expect(card().querySelector('.sc-tb')?.textContent).toBe('heladera.txt')
  })

  it('shows a single note with its date, age, stamp and where it hangs on the fridge', async () => {
    openCard(`/n/${NOTE_ID}`)

    await screen.findByRole('article')
    const win = card().querySelector('.sc-win') as HTMLElement
    expect(win.classList.contains('cut')).toBe(true)
    expect(win.querySelector('.sc-tb')?.textContent).toBe('note.txt')
    expect([...win.querySelectorAll('.sc-st li')].map((li) => li.textContent)).toEqual([
      expect.stringMatching(/Dec 22, 2026.*UTC/), '2 h ago',
    ])
    expect(screen.getByRole('img', { name: 'Star stamp' })).toBeTruthy()
    // The silhouette marks the note's place on the door: 20 % across and 30 % down.
    const marker = card().querySelector('.sc-sil rect[data-note]')!
    expect(Number(marker.getAttribute('x'))).toBeCloseTo(4 + 0.2 * 20, 1)
    expect(Number(marker.getAttribute('y'))).toBeCloseTo(3 + 0.3 * 40, 1)
    expect(card().querySelectorAll('.note')).toHaveLength(1)
    expect(within(card()).getByRole('img', { name: 'Made with love from an internet bench' })).toBeTruthy()
  })

  it('draws notes with every rotated text box', async () => {
    openCard(`/_render/share?at=${AT}&format=wide`)

    await screen.findByText('2 notes')
    const boxes = [...card().querySelectorAll<HTMLElement>('.note__text')]
    expect(boxes.map((b) => [b.textContent, b.style.transform])).toContainEqual(['uno', 'rotate(30deg)'])
    expect(boxes.map((b) => [b.textContent, b.style.transform])).toContainEqual(['dos', 'rotate(-12deg)'])
  })

  it('keeps the shared note and draws only supported sticker artwork (S13)', async () => {
    openCard(`/_render/share?at=${AT}&format=story`)

    await screen.findByText('2 notes')
    const note = within(card()).getByRole('article', { name: 'uno dos' })
    expect(Array.from(note.querySelectorAll('[data-sticker]'), (el) => el.getAttribute('data-sticker'))).toEqual(['d2-apple'])
    expect(Array.from(note.querySelectorAll('img'), (img) => img.getAttribute('src'))).toEqual(['/stickers/d2/apple.svg'])
  })

  it('shows no licence or credit text, even with stickers on the fridge, in any language', async () => {
    for (const lang of ['en', 'es']) {
      await i18n.changeLanguage(lang)
      const view = openCard(`/_render/share?at=${AT}&format=story`)
      await screen.findByText(lang === 'en' ? '2 notes' : '2 notas')

      expect(card().querySelectorAll('img[src="/stickers/d2/apple.svg"]')).toHaveLength(1)
      expect(card().textContent).not.toMatch(/CC BY|OpenMoji|licen[cs]|creative commons|credit|crédito/i)
      expect(card().querySelector('.share-card__credit, a[href*="creativecommons"]')).toBeNull()
      view.unmount()
    }
    expect(css).not.toMatch(/share-card__credit|CC BY|OpenMoji/)
  })

  it('is one fixed-size picture: the layout is in the card\'s own units and each format has its own', () => {
    expect(css).toMatch(/\.share-card {[^}]*container-type: size/)
    for (const format of ['story', 'square', 'wide']) expect(css).toContain(`.share-card--${format}`)
    expect(css).toMatch(/\.sc-tp {[^}]*background: var\(--tape-photo\)/)
    expect(css).toMatch(/\.sc-head {[^}]*radial-gradient/)
    expect(css).toMatch(/\.sc-hero \.world,[^{]*{[^}]*drop-shadow/)
  })

  it('titles the card in the font of the page\'s fridge-notes plate (S25)', () => {
    expect(/--font-brand: ([^;]+);/.exec(tokens)![1]).toContain('Courier New')
    expect(chrome).toMatch(/\.brand h1 {[^}]*font: 900 30px\/1 var\(--font-brand\)/)
    expect(css).toMatch(/\.sc-head :is\(h1, ?h3\) {[^}]*font: 900 var\(--ts\)\/1\.15 var\(--font-brand\)/)
    expect(css).toMatch(/\.sc-site {[^}]*font: 900 calc\(var\(--ts\) ?\* ?\.62\)\/1 var\(--font-brand\)/)
    expect(css).not.toMatch(/Courier/)
  })

  it('does not redraw the page panels: paper, tape and the printed grid come from the page (S25, S26)', () => {
    expect(css).not.toMatch(/#000080|#1084d0|#f8d8e6|#ad6a83/)
    expect(css).not.toMatch(/^[^/\n]*\.cut(::after|__paper|__tape)[^\n]*{/m)
    // `.cut` is absolutely placed on the page; inside the card it flows with the layout.
    expect(css).toMatch(/\.sc-panels \.cut,\s*\.share-card__message \.cut {[^}]*position: relative/)
    expect(css).not.toMatch(/share-card__phrase|share-card__bench|sc-phrase|--c-pink/)
    // The PNG strips every filter but the notes' shadows and the postmark's own wear (SVG filters on its inks).
    expect(css).toMatch(/\.share-render :not\(\.note__shadow, \.stamp \[filter\]\)/)
  })

  it('picks the format by the window when the link is opened in a browser', async () => {
    vi.stubGlobal('innerHeight', 2000)
    vi.stubGlobal('innerWidth', 900)
    openCard(`/n/${NOTE_ID}`)

    await screen.findByRole('heading', { level: 1, name: 'A note from the fridge' })
    expect(card().classList.contains('share-card--story')).toBe(true)
  })
})

describe('the card says when it is ready to be photographed', () => {
  const later = <T,>() => {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((r) => (resolve = r))
    return { promise, resolve }
  }
  const fonts = later<void>()
  const images = later<void>()
  const originalDecode = HTMLImageElement.prototype.decode

  beforeEach(() => {
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: fonts.promise, load: vi.fn(() => Promise.resolve([])) },
    })
    HTMLImageElement.prototype.decode = () => images.promise
  })

  afterEach(() => {
    // @ts-expect-error jsdom has no document.fonts: put things back as they were.
    delete document.fonts
    HTMLImageElement.prototype.decode = originalDecode
  })

  it('sets data-ready only once the data is in, the fonts are ready and every image has decoded', async () => {
    openCard(`/_render/share?at=${AT}&format=story`)
    await screen.findByText('2 notes')
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(card().dataset.ready).toBeUndefined()

    fonts.resolve()
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })
    expect(card().dataset.ready).toBeUndefined()
    expect(card().hasAttribute('data-share-ready')).toBe(false)

    images.resolve()
    await waitFor(() => expect(card().dataset.ready).toBe('true'))
    // The renderer waits for this one too.
    expect(card().hasAttribute('data-share-ready')).toBe(true)
  })

  it('loads the brand title font and both weights of the stats font before it is ready (S25)', async () => {
    openCard(`/_render/share?at=${AT}&format=story`)
    await screen.findByText('2 notes')
    await waitFor(() => expect(document.fonts.load).toHaveBeenCalledWith(expect.stringMatching(/^900 \S+ "Courier New"/)))
    const loaded = vi.mocked(document.fonts.load).mock.calls.map(([font]) => font)
    expect(loaded).toContainEqual(expect.stringMatching(/^400 \S+ "Pixelated MS Sans Serif"/))
    expect(loaded).toContainEqual(expect.stringMatching(/^700 \S+ "Pixelated MS Sans Serif"/))
  })

  it('does not call a card with nothing to show ready', async () => {
    openCard(`/_render/share?at=${AT}&format=story`, { shareView: () => ({ status: 404, body: { error: { code: 'note_not_found' } } }) })

    await screen.findByRole('alert')
    await act(async () => { fonts.resolve(); images.resolve(); await new Promise((r) => setTimeout(r, 30)) })

    expect(card().dataset.ready).toBeUndefined()
  })
})

describe('the exported door has the same magnets as the live one (S11)', () => {
  it('draws three decorative magnets below the notes and no kraft scraps', async () => {
    openCard(`/_render/share?at=${AT}&format=story`)

    await screen.findByText('2 notes')
    const door = card().querySelector('.door')!
    const layer = door.querySelector('.door-magnets')!
    expect(layer.getAttribute('aria-hidden')).toBe('true')
    expect(layer.querySelectorAll('img[src^="/collage/magnets/"]')).toHaveLength(3)
    expect(door.querySelectorAll('.scrap')).toHaveLength(0)
    expect(layer.querySelectorAll('.washi')).toHaveLength(1)
    // The magnets come before every note in the door, so they are painted under them.
    for (const note of door.querySelectorAll('.note')) {
      expect(layer.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
    expect(door.querySelectorAll('.note')).toHaveLength(2)
  })
})

describe('the exported card waits for the fruit magnets of its notes (S21)', () => {
  const FRUITS: Record<string, string> = { red: 'orange', blue: 'kiwi', gold: 'orange', green: 'kiwi' }
  const requested: string[] = []

  beforeEach(() => {
    requested.length = 0
    const original = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!
    vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(function (this: HTMLImageElement, value: string) {
      requested.push(value)
      original.set!.call(this, value)
    })
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve(), load: () => Promise.resolve([]) } })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    // @ts-expect-error jsdom has no document.fonts: put things back as they were.
    delete document.fonts
  })

  it('preloads the fruit image of every magnet drawn and none of the old tinted ones', async () => {
    const many = Array.from({ length: 24 }, (_, i) => makeNote(`fruit-${i}`, HOURS))
    openCard(`/_render/share?at=${AT}&format=story`, { shareView: () => ({ body: { at: NOW.toISOString(), notes: many } }) })

    await screen.findByText('24 notes')
    await waitFor(() => expect(card().dataset.ready).toBe('true'))
    const keys = new Set(Array.from(card().querySelectorAll<HTMLElement>('.note__magnet[data-magnet]'), (el) => el.dataset.magnet!))
    expect(keys).toEqual(new Set(Object.keys(FRUITS)))
    for (const key of keys) expect(requested).toContain(`/collage/fasteners/fruit-${FRUITS[key]}.webp`)
    expect(requested.filter((url) => /fasteners\/magnet-/.test(url))).toEqual([])
  })
})

describe('the exported card waits for the title font and the cut-out tape (S25)', () => {
  const requested: string[] = []

  beforeEach(() => {
    requested.length = 0
    const original = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!
    vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(function (this: HTMLImageElement, value: string) {
      requested.push(value)
      original.set!.call(this, value)
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    // @ts-expect-error jsdom has no document.fonts: put things back as they were.
    delete document.fonts
  })

  it('is not ready while the brand font is still loading, even when every other font is', async () => {
    let brand!: () => void
    const pending = new Promise<unknown[]>((resolve) => (brand = () => resolve([])))
    const load = vi.fn((font: string) => (/Courier New/.test(font) ? pending : Promise.resolve([])))
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve(), load } })
    openCard(`/_render/share?at=${AT}&format=square`)

    await screen.findByText('2 notes')
    // The card asked for the brand font and is now waiting for it.
    await waitFor(() => expect(load).toHaveBeenCalledWith(expect.stringContaining('Courier New')))
    await act(async () => { await new Promise((r) => setTimeout(r, 100)) })
    expect(card().dataset.ready).toBeUndefined()

    brand()
    await waitFor(() => expect(card().dataset.ready).toBe('true'))
  })

  it('decodes the tape the panels and the title label are taped with', async () => {
    Object.defineProperty(document, 'fonts', { configurable: true, value: { ready: Promise.resolve(), load: () => Promise.resolve([]) } })
    openCard(`/_render/share?at=${AT}&format=wide`)

    await screen.findByText('2 notes')
    await waitFor(() => expect(card().dataset.ready).toBe('true'))
    expect(card().querySelectorAll('.cut__tape, .sc-tp').length).toBeGreaterThan(0)
    expect(requested).toContain('/collage/fasteners/tape.webp')
  })
})
