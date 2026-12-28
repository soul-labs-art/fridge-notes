import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import App from '../../App'
import type { Catalog, NoteIn } from '../../api/types'
import { createI18n } from '../../i18n'
import { type Tool, useComposer } from '../../store/composer'
import { CATALOG, HOURS, created, makeNote, mockApi, notesBody, posted } from '../../test/fixtures'
import { MockSocket, lastSocket } from '../../test/mockSocket'
import { stickerName } from '../fridge/stickerLabels'
import { buildNoteIn, hasContent, pointsUsed } from './draft'

/** The API's schema for a pinned note, written out by hand (backend/app/api/schemas.py): the composer must satisfy it. */
function violations(note: NoteIn, c: Catalog): string[] {
  const bad: string[] = []
  const keys = (o: object, expected: string[], where: string) => {
    const got = Object.keys(o).sort().join()
    if (got !== [...expected].sort().join()) bad.push(`${where}: keys ${got}`)
  }
  const num = (v: unknown, min: number, max: number, where: string, openMin = false) => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (openMin && v === min)) bad.push(`${where}: ${String(v)}`)
  }
  const unit = (v: unknown, where: string) => num(v, 0, 1, where)
  const member = (v: string, list: string[], where: string) => {
    if (!list.includes(v)) bad.push(`${where}: unknown ${v}`)
  }
  const inks = c.inks.map((i) => i.key)

  keys(note, ['paper', 'paper_shape', 'x', 'y', 'rotation', 'texts', 'drawing', 'stickers'], 'note')
  member(note.paper, c.papers.map((p) => p.key), 'paper')
  member(note.paper_shape, c.paper_shapes, 'paper_shape')
  unit(note.x, 'x')
  unit(note.y, 'y')
  num(note.rotation, -c.limits.rotation_max, c.limits.rotation_max, 'rotation')
  if (note.texts.length > 6) bad.push(`${note.texts.length} text boxes`)
  let characters = 0
  note.texts.forEach((text, i) => {
    const where = `texts[${i}]`
    keys(text, ['body', 'x', 'y', 'rotation', 'color', 'font', ...(text.size === undefined ? [] : ['size'])], where)
    const { body } = text
    characters += body.length
    if (body.length < 1 || body.length > c.limits.text_max) bad.push(`${where}.body length ${body.length}`)
    if (/^[\p{Z}\p{C}\s]*$/u.test(body)) bad.push(`${where}.body blank or invisible`)
    if (body.includes('\u0000')) bad.push(`${where}.body NUL`)
    unit(text.x, `${where}.x`)
    unit(text.y, `${where}.y`)
    num(text.rotation, -180, 180, `${where}.rotation`)
    member(text.color, inks, `${where}.color`)
    member(text.font, c.fonts, `${where}.font`)
    if (text.size !== undefined) num(text.size, 16, 48, `${where}.size`)
  })
  if (characters > c.limits.text_max) bad.push(`${characters} characters in all`)
  keys(note.drawing, ['strokes', 'shapes'], 'drawing')
  if (note.drawing.strokes.length > c.limits.strokes_max) bad.push('too many strokes')
  if (note.drawing.shapes.length > c.limits.strokes_max) bad.push('too many shapes')
  if (pointsUsed(note.drawing.strokes) > c.limits.points_max) bad.push('too many points')
  for (const s of note.drawing.strokes) {
    keys(s, ['points', 'color', ...(s.size === undefined ? [] : ['size'])], 'stroke')
    if (s.size !== undefined && ![3, 6, 10].includes(s.size)) bad.push('stroke.size')
    member(s.color, inks, 'stroke.color')
    if (s.points.length < 1) bad.push('empty stroke')
    for (const p of s.points) {
      if (p.length !== 2) bad.push('point arity')
      p.forEach((v) => unit(v, 'point'))
    }
  }
  for (const s of note.drawing.shapes) {
    keys(s, ['shape', 'x', 'y', 'size', 'rotation', 'color'], 'shape')
    member(s.shape, c.shapes, 'shape.shape')
    member(s.color, inks, 'shape.color')
    unit(s.x, 'shape.x')
    unit(s.y, 'shape.y')
    num(s.size, 0, 1, 'shape.size', true)
    num(s.rotation, -360, 360, 'shape.rotation')
  }
  if (note.stickers.length > c.limits.stickers_max) bad.push('too many stickers')
  for (const s of note.stickers) {
    keys(s, ['id', 'x', 'y', 'rotation', 'scale'], 'sticker')
    member(s.id, c.stickers, 'sticker.id')
    unit(s.x, 'sticker.x')
    unit(s.y, 'sticker.y')
    num(s.rotation, -360, 360, 'sticker.rotation')
    num(s.scale, 0.4, 3.5, 'sticker.scale')
  }
  if (JSON.stringify(JSON.parse(JSON.stringify(note))) !== JSON.stringify(note)) bad.push('not plain JSON')
  return bad
}

/** mulberry32: a small seeded generator, so a failing round can be replayed. */
function rng(seed: number) {
  let a = seed
  const next = () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    between: (min: number, max: number) => min + next() * (max - min),
    int: (n: number) => Math.floor(next() * n),
    pick: <T,>(list: readonly T[]) => list[Math.floor(next() * list.length)],
    /** A coordinate as the canvas hands it over: inside 0-1, with the edges now and then. */
    unit: () => {
      const r = next()
      return r < 0.05 ? 0 : r > 0.95 ? 1 : next()
    },
  }
}

const TOOLS: Tool[] = ['select', 'pen', 'eraser', 'text']
const WORDS = ['hola', 'heladera', '  ', '\n', 'ñandú', '😀', 'té', '\u0000', '<b>', '   ', 'a'.repeat(40)]

describe('every note the composer can build satisfies the API schema', () => {
  const limits = CATALOG.limits

  it('holds over 60 seeded rounds of 400 random operations', () => {
    for (let round = 1; round <= 60; round++) {
      useComposer.setState(useComposer.getInitialState(), true)
      const r = rng(round)
      const point = (): [number, number] => [r.unit(), r.unit()]
      const store = () => useComposer.getState()
      const ops: (() => void)[] = [
        () => store().setTool(r.pick(TOOLS)),
        () => store().setInk(r.pick(CATALOG.inks).key),
        () => store().setPaper(r.pick(CATALOG.papers).key),
        () => store().setPaperShape(r.pick(CATALOG.paper_shapes)),
        () => store().setFont(r.pick(CATALOG.fonts)),
        // The textarea stops at text_max letters; the store takes what the textarea lets through.
        () => store().setBody(r.int(8) - 1, Array.from({ length: r.int(30) }, () => r.pick(WORDS)).join(' ').slice(0, limits.text_max), limits),
        () => store().placeText(r.int(8) - 1, point()),
        () => store().addText(r.int(3) === 0 ? point() : undefined),
        () => store().writeAt(point()),
        () => store().select({ kind: 'text', index: r.int(8) - 1 }),
        () => store().rotateText(r.int(8) - 1, r.between(-1000, 1000)),
        () => store().removeText(r.int(8) - 1),
        () => {
          if (!store().startStroke(point(), limits)) return
          for (let i = r.int(60); i > 0; i--) store().extendStroke(point(), limits)
        },
        () => store().addShape(r.pick(CATALOG.shapes), point(), limits),
        () => store().addSticker(r.pick(CATALOG.stickers), point(), limits),
        () => store().select({ kind: 'sticker', index: r.int(14) - 1 }),
        () => store().nudgeSelection(r.between(-0.6, 0.6), r.between(-0.6, 0.6)),
        () => store().turnSelection(r.between(-500, 500)),
        () => store().scaleSelection(r.between(-6, 6)),
        () => store().patchSticker(r.int(14) - 1, { x: r.between(-2, 3), y: r.between(-2, 3), rotation: r.between(-3000, 3000), scale: r.between(-4, 9) }),
        () => store().removeSelection(),
        () => {
          for (let i = r.int(8); i > 0; i--) store().erase(point(), limits)
          store().endErase()
        },
        () => store().undo(),
        () => store().checkpoint(),
        () => store().startPlacing(),
        () => store().moveDoor(r.between(-1, 2), r.between(-1, 2)),
        () => store().nudgeDoor(r.between(-0.2, 0.2), r.between(-0.2, 0.2)),
        () => store().turnDoor(r.between(-30, 30), limits.rotation_max),
        () => store().cancelPlacing(),
      ]
      for (let step = 1; step <= 400; step++) {
        r.pick(ops)()
        if (step % 20 === 0 || step === 400) {
          const state = store()
          const note = buildNoteIn(state, state.door)
          expect(violations(note, CATALOG), `round ${round}, step ${step}`).toEqual([])
          if (!hasContent(state)) expect(note.texts).toEqual([])
        }
      }
    }
  })

  it('also holds when the catalog gives tighter limits', () => {
    const tight = { ...limits, strokes_max: 3, points_max: 25, stickers_max: 2, text_max: 20 }
    for (let round = 1; round <= 20; round++) {
      useComposer.setState(useComposer.getInitialState(), true)
      const r = rng(1000 + round)
      for (let step = 0; step < 300; step++) {
        const s = useComposer.getState()
        const roll = r.int(6)
        if (roll === 0 && s.startStroke([r.next(), r.next()], tight)) for (let i = 0; i < 12; i++) useComposer.getState().extendStroke([r.next(), r.next()], tight)
        else if (roll === 1) s.addShape('heart', [r.next(), r.next()], tight)
        else if (roll === 2) s.addSticker(r.pick(CATALOG.stickers), [r.next(), r.next()], tight)
        else if (roll === 3) {
          s.erase([r.next(), r.next()], tight)
          useComposer.getState().endErase()
        } else if (roll === 4) s.undo()
        else {
          if (r.int(3) === 0) s.addText()
          s.setBody(r.int(s.texts.length), 'x'.repeat(r.int(40)), tight)
        }
      }
      const state = useComposer.getState()
      const note = buildNoteIn(state, state.door)
      expect(violations(note, { ...CATALOG, limits: { ...tight, strokes_max: tight.strokes_max } }), `round ${round}`).toEqual([])
    }
  })
})

async function toPlacement(text = 'no pierdas esto') {
  await waitFor(() => expect(screen.queryByText('Loading the fridge…')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'New note' }))
  fireEvent.change(await screen.findByRole('textbox', { name: 'Note text' }), { target: { value: text } })
  fireEvent.click(screen.getByRole('button', { name: 'Pin it on the fridge' }))
}
const overlay = () => screen.getByRole('group', { name: 'Note to pin' })

describe('submitting', () => {
  it('posts once however many times Enter and the button are pressed at once', async () => {
    const fetchMock = mockApi({})
    render(<App />)
    await toPlacement()

    fireEvent.keyDown(overlay(), { key: 'Enter' })
    fireEvent.keyDown(overlay(), { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: /Pin here/ }))
    fireEvent.click(screen.getByRole('button', { name: /Pin here/ }))
    await screen.findByRole('article', { name: 'no pierdas esto' })

    expect(posted(fetchMock)).toHaveLength(1)
    expect(violations(posted(fetchMock)[0], CATALOG)).toEqual([])
  })

  const failures = [
    ['a bare 413', { status: 413, body: '' }, 'That note is too big. Remove some drawing or stickers and try again.'],
    ['text_rejected', { status: 422, body: { error: { code: 'text_rejected' } } }, 'That text cannot be posted. Try different words.'],
    ['an HTML 502', { status: 502, body: '<html><body>Bad gateway</body></html>' }, 'Something went wrong. Please try again.'],
    ['a bare 429 with only Retry-After', { status: 429, body: '', headers: { 'Retry-After': '3' } }, 'Too many requests. Try again in 3 s.'],
    ['an HTML 429 with only Retry-After', { status: 429, body: '<html>slow down</html>', headers: { 'Retry-After': '3' } }, 'Too many requests. Try again in 3 s.'],
  ] as const

  it.each(failures)('keeps the draft after %s', async (_name, route, message) => {
    let calls = 0
    mockApi({ post: (body) => (++calls === 1 ? route : created(body)) })
    render(<App />)
    await toPlacement()

    fireEvent.keyDown(overlay(), { key: 'Enter' })

    expect((await screen.findByRole('alert')).textContent).toContain(message)
    fireEvent.keyDown(overlay(), { key: 'Escape' })
    expect((screen.getByRole('textbox', { name: 'Note text' }) as HTMLTextAreaElement).value).toBe('no pierdas esto')
  })

  it('a 429 that only has Retry-After counts down and then lets the same draft through', async () => {
    let calls = 0
    const fetchMock = mockApi({ post: (body) => (++calls === 1 ? { status: 429, body: '', headers: { 'Retry-After': '2' } } : created(body)) })
    render(<App />)
    await toPlacement()
    fireEvent.keyDown(overlay(), { key: 'Enter' })

    expect((await screen.findByRole('alert')).textContent).toContain('in 2 s.')
    expect((screen.getByRole('button', { name: /Pin here/ }) as HTMLButtonElement).disabled).toBe(true)
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('in 1 s.'), { timeout: 2500 })
    await waitFor(() => expect((screen.getByRole('button', { name: /Pin here/ }) as HTMLButtonElement).disabled).toBe(false), { timeout: 2500 })
    fireEvent.keyDown(overlay(), { key: 'Enter' })

    expect(await screen.findByRole('article', { name: 'no pierdas esto' })).toBeTruthy()
    expect(posted(fetchMock)).toHaveLength(2)
    expect(posted(fetchMock)[1]).toStrictEqual(posted(fetchMock)[0])
  })

  it('a network failure keeps the draft', async () => {
    let calls = 0
    mockApi({
      post: (body) => {
        if (++calls === 1) throw new TypeError('Failed to fetch')
        return created(body)
      },
    })
    render(<App />)
    await toPlacement()

    fireEvent.keyDown(overlay(), { key: 'Enter' })

    expect((await screen.findByRole('alert')).textContent).toContain('We could not reach the server.')
    fireEvent.keyDown(overlay(), { key: 'Escape' })
    expect((screen.getByRole('textbox', { name: 'Note text' }) as HTMLTextAreaElement).value).toBe('no pierdas esto')
  })
})

describe('hostile keys from the server', () => {
  const hostile = makeNote('evil', HOURS, {
    paper: 'url(javascript:alert(1))',
    paper_shape: '__proto__',
    text: { body: 'texto', x: 0.1, y: 0.1, color: 'red;background:url(//evil.example/x)', font: '"><script>alert(1)</script>' },
    drawing: {
      strokes: [{ points: [[0.1, 0.1], [0.5, 0.5]], color: 'expression(alert(1))' }],
      shapes: [{ shape: 'constructor', x: 0.5, y: 0.5, size: 0.3, rotation: 0, color: 'red"onload="alert(1)' }],
    },
    stickers: [
      { id: '../../secret', x: 0.2, y: 0.2, rotation: 0, scale: 1 },
      { id: '1F34E"onerror="alert(1)', x: 0.3, y: 0.3, rotation: 0, scale: 1 },
      { id: 'https://evil.example/x', x: 0.4, y: 0.4, rotation: 0, scale: 1 },
      { id: 'd2-apple', x: 0.6, y: 0.6, rotation: 0, scale: 1 },
    ],
  })

  function expectClean(note: HTMLElement) {
    const html = note.outerHTML
    for (const needle of ['javascript', 'evil.example', 'expression(', 'onerror', 'onload', '<script', 'secret', 'url(']) {
      expect(html, needle).not.toContain(needle)
    }
    expect(note.style.getPropertyValue('--paper')).toBe('#ffffff')
    expect(within(note).getByText('texto').style.getPropertyValue('--ink')).toBe('#1f2937')
    expect(Array.from(note.querySelectorAll('img')).map((i) => i.getAttribute('src'))).toEqual(['/stickers/d2/apple.svg'])
    expect(note.querySelectorAll('svg path[stroke="#1f2937"]').length).toBeGreaterThan(0)
  }

  it('never reach CSS, an <img> src or an attribute of a note read from the API', async () => {
    mockApi({ notes: { body: notesBody([hostile]) } })
    render(<App />)

    expectClean(await screen.findByRole('article', { name: 'texto' }))
  })

  it('nor when the note arrives live', async () => {
    mockApi({})
    render(<App />)
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))
    await screen.findByText(/The fridge is empty/)

    act(() => lastSocket().receive({ type: 'note.pinned', note: hostile }))

    expectClean(await screen.findByRole('article', { name: 'texto' }))
  })
})

describe('a pinned note stays the fridge\'s (S8)', () => {
  it('offers reactions, sharing and reporting without making the note editable', async () => {
    mockApi({ notes: { body: notesBody([makeNote('a', HOURS, { stickers: [{ id: 'd2-apple', x: 0.5, y: 0.5, rotation: 0, scale: 1 }] })]) } })
    render(<App />)
    const note = await screen.findByRole('article', { name: 'body a' })
    const interactive = 'button, input, textarea, select, a[href], [contenteditable], [draggable="true"]'

    expect(note.querySelectorAll(interactive)).toHaveLength(0)
    fireEvent.mouseEnter(note)
    const found = Array.from(note.querySelectorAll(interactive))

    expect(found.map((e) => e.getAttribute('aria-label'))).toEqual([
      'Choose a stamp', 'Share this note', 'Report this note',
    ])
    expect(note.querySelector('.note__actions')).toBeTruthy()
  })
})

describe('translations cover everything the catalog and the server can name', () => {
  const keysOf = {
    inks: CATALOG.inks.map((i) => i.key),
    papers: CATALOG.papers.map((p) => p.key),
    paperShapes: CATALOG.paper_shapes,
    shapes: CATALOG.shapes,
  }

  it.each(['es', 'en'] as const)('has a name for every ink, paper, shape and drawing shape in %s', (lang) => {
    const i18n = createI18n(lang)
    const missing = Object.entries(keysOf).flatMap(([group, keys]) =>
      keys.filter((k) => !i18n.exists(`${group}.${k}`)).map((k) => `${group}.${k}`),
    )

    expect(missing).toEqual([])
  })

  it.each(['es', 'en'] as const)('has no empty or duplicate sticker names in %s', (lang) => {
    const i18n = createI18n(lang)
    const names = CATALOG.stickers.map((id) => i18n.t(`stickers.${id}`, {
      defaultValue: stickerName(id, lang) ?? i18n.t('sticker.fallback', { code: id }),
    }))

    expect(names.filter((name) => name.trim() === '')).toEqual([])
    expect(new Set(names).size).toBe(names.length)
  })

  it.each(['es', 'en'] as const)('has a message for every error code, field group and realtime state in %s', (lang) => {
    const i18n = createI18n(lang)
    const codes = [
      'invalid_note', 'fridge_not_found', 'note_not_found', 'rate_limited', 'rate_limited_in', 'text_rejected',
      'past_view_read_only', 'payload_too_large', 'network', 'unknown', 'invalid_note_field.text',
      'invalid_note_field.drawing', 'invalid_note_field.stickers',
    ]
    const others = ['presence.none', 'report.open', 'report.title', 'report.question', 'report.registered', 'report.removed']

    expect([...codes.map((c) => `errors.${c}`), ...others].filter((k) => !i18n.exists(k))).toEqual([])
    expect(i18n.exists('presence.count', { count: 1 })).toBe(true)
    expect(i18n.exists('presence.count', { count: 5 })).toBe(true)
  })
})
