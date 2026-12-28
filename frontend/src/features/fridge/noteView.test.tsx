/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, within } from '@testing-library/react'
import { Trash } from 'pixelarticons/react/Trash.js'
import { I18nextProvider } from 'react-i18next'
import { beforeEach, describe, expect, it } from 'vitest'

import type { Note } from '../../api/types'
import i18n from '../../i18n'
import { rememberOwnNote, useOwnNotes } from '../../store/ownNotes'
import { DAYS, HOURS, NOW, SAVED_STICKERS, makeNote } from '../../test/fixtures'
import { AGED_MAPS, CRUMPLE_MAPS, wearOf } from './ageing'
import { NoteView } from './NoteView'
import { buildPalette } from './palette'
import { tapFridgeNote } from './useReveal'

const realtimeCss = readFileSync('src/styles/realtime.css', 'utf8')
const palette = buildPalette({ papers: [{ key: 'yellow', color: '#fff2a0' }], inks: [{ key: 'black', color: '#1f2937' }] } as never)

function show(note: Note, props: { staticNote?: boolean; readOnly?: boolean; leaving?: 'fall' | 'fade' } = {}) {
  const view = render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient()}>
        <NoteView note={note} rank={1} now={NOW.getTime()} palette={palette} {...props} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return { ...view, article: within(view.container).getByRole('article'), time: () => view.container.querySelector('time') }
}

describe('retired and unknown sticker ids (S13)', () => {
  it.each([
    ['a live note', {}],
    ['a memory', { readOnly: true }],
    ['a share card', { staticNote: true }],
  ])('draws only supported artwork on %s without changing either placement', (_name, props) => {
    const note = makeNote('saved', HOURS, { x: 0.4, y: 0.6, rotation: -10, stickers: SAVED_STICKERS })
    const saved = structuredClone(note)
    const { article } = show(note, props)

    expect(article.getAttribute('aria-label')).toBe('body saved')
    expect(article.textContent).toContain('body saved')
    expect(article.style.left).toBe('40%')
    expect(article.style.top).toBe('60%')
    expect(article.style.getPropertyValue('--r')).toBe('-10deg')
    const stickers = Array.from(article.querySelectorAll<HTMLElement>('.note__sticker'))
    expect(stickers.map((el) => el.dataset.sticker)).toEqual(['d2-apple'])
    expect(Array.from(article.querySelectorAll('img'), (img) => img.getAttribute('src'))).toEqual(['/stickers/d2/apple.svg'])
    expect(stickers[0].style.left).toBe('20%')
    expect(stickers[0].style.top).toBe('30%')
    expect(stickers[0].style.transform).toBe('translate(-50%, -50%) rotate(15deg) scale(1.5)')
    expect(note).toStrictEqual(saved)
  })

  it('keeps the paper mounted when its only content was a retired sticker', () => {
    const { article } = show(makeNote('sticker-only', HOURS, { text: null, stickers: [SAVED_STICKERS[0]] }))
    expect(article.querySelector('.note__paper')).not.toBeNull()
    expect(article.querySelector('.note__sticker, img')).toBeNull()
  })
})

describe('the age label shows only when the note is revealed (S3)', () => {
  const note = makeNote('label', 5 * HOURS)

  it('is not in the page at rest, so it is neither seen nor read nor takes room', () => {
    const { time, container, queryByText } = show(note)
    expect(time()).toBeNull()
    expect(queryByText('5 h ago')).toBeNull()
    expect(container.querySelector('.note__foot')).toBeNull()
  })

  it('appears with keyboard focus on the note and goes when focus leaves', () => {
    const { article, time } = show(note)
    fireEvent.focus(article)
    expect(time()?.textContent).toBe('5 h ago')
    expect(time()?.getAttribute('datetime')).toBe(note.created_at)
    fireEvent.blur(article, { relatedTarget: document.body })
    expect(time()).toBeNull()
  })

  it('appears with a hover and goes when the pointer leaves', () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: () => ({ matches: false }) })
    const { article, time } = show(note)
    fireEvent.mouseEnter(article)
    expect(time()?.textContent).toBe('5 h ago')
    fireEvent.mouseLeave(article)
    expect(time()).toBeNull()
  })

  it('appears after a touch tap and stays until the next tap elsewhere', () => {
    const { time } = show(note)
    act(() => tapFridgeNote(note.id))
    expect(time()?.textContent).toBe('5 h ago')
    act(() => tapFridgeNote('another'))
    expect(time()).toBeNull()
  })

  it('hangs on the paper tag outside the silhouette of a shaped note, again only when revealed', () => {
    const heart = makeNote('heart', 2 * DAYS, { paper_shape: 'heart' })
    const { article, time, container } = show(heart)
    expect(time()).toBeNull()
    fireEvent.focus(article)
    expect(time()?.textContent).toBe('2 d ago')
    expect(time()?.closest('[data-paper-shape]')).toBeNull()
    expect(container.querySelector('.note--shaped .note__foot time')).toBe(time())
  })

  it('never shows on a card or a placement preview, which cannot be revealed', () => {
    const { article, time } = show(note, { staticNote: true })
    fireEvent.focus(article)
    expect(time()).toBeNull()
  })
})

describe('the wear a note shows follows its seeded traits (S5, L18)', () => {
  const ids = Array.from({ length: 40 }, (_, i) => `wear-${i}`)
  const hasFold = (id: string) => wearOf(id, 0.95).fold !== null
  const seeded = () => ({
    folded: ids.find(hasFold)!,
    plain: ids.find((id) => !hasFold(id))!,
  })
  const wearOn = (container: HTMLElement) => container.querySelector('.note__wear')
  const layer = (container: HTMLElement, name: string) => container.querySelector<HTMLElement>(`.note__tex--${name}`)

  it('puts nothing on a fresh note', () => {
    const { folded } = seeded()
    const { container, article } = show(makeNote(folded, 0))
    expect(wearOn(container)).toBeNull()
    expect(container.querySelector('.note__tex')).toBeNull()
    expect(article.hasAttribute('data-fold')).toBe(false)
  })

  it('lays the seeded crumple and aged-paper scans inside the paper, under the ink, from the id', () => {
    const { plain } = seeded()
    const { container } = show(makeNote(plain, 6 * DAYS))
    const wear = wearOf(plain, 6 / 7)
    const wearEl = wearOn(container)!
    expect(wearEl.getAttribute('aria-hidden')).toBe('true')
    expect(wearEl.closest('.note__paper')).not.toBeNull()
    expect(wearEl.compareDocumentPosition(container.querySelector('.note__canvas')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const crumple = layer(container, 'crumple')!
    expect(crumple.getAttribute('data-map')).toBe(CRUMPLE_MAPS[wear.crumple!.map])
    expect(crumple.style.getPropertyValue('--tex-rot')).toBe(`${wear.crumple!.rotation}deg`)
    expect(crumple.style.getPropertyValue('--tex-x')).toBe(`${wear.crumple!.x}%`)
    expect(crumple.style.getPropertyValue('--tex-y')).toBe(`${wear.crumple!.y}%`)
    expect(Number(crumple.style.getPropertyValue('--tex-s'))).toBeCloseTo(wear.crumple!.scale, 3)
    expect(Number(crumple.style.opacity)).toBeCloseTo(wear.crumple!.alpha, 2)

    const aged = layer(container, 'aged')!
    expect(aged.getAttribute('data-map')).toBe(AGED_MAPS[wear.aged!.map])
    expect(aged.style.getPropertyValue('--tex-rot')).toBe(`${wear.aged!.rotation}deg`)
    expect(Number(aged.style.opacity)).toBeCloseTo(wear.aged!.alpha, 2)
  })

  it('shows more texture on an older note and the same variant, turn and place', () => {
    const { plain } = seeded()
    const young = show(makeNote(plain, 1.5 * DAYS))
    const old = show(makeNote(plain, 6.5 * DAYS))
    const [a, b] = [layer(young.container, 'crumple')!, layer(old.container, 'crumple')!]
    expect(Number(b.style.opacity)).toBeGreaterThan(Number(a.style.opacity))
    for (const v of ['--tex-rot', '--tex-x', '--tex-y', '--tex-s']) expect(b.style.getPropertyValue(v)).toBe(a.style.getPropertyValue(v))
    expect(b.getAttribute('data-map')).toBe(a.getAttribute('data-map'))
    expect(old.article.style.getPropertyValue('--edge')).not.toBe('')
    expect(Number(old.article.style.getPropertyValue('--edge'))).toBeGreaterThan(Number(young.article.style.getPropertyValue('--edge')))
  })

  it('never draws a coffee ring on an old note, whatever its id or paper (L31)', () => {
    for (const id of ids) {
      for (const paper_shape of ['square', 'star']) {
        const { container, unmount } = show(makeNote(id, 6.5 * DAYS, { paper_shape }))
        expect(container.querySelector('.note__stain')).toBeNull()
        expect(wearOn(container)?.querySelectorAll('.note__tex').length).toBe(2)
        unmount()
      }
    }
  })

  it('no longer draws the gradient wrinkles, rings and curls (svg lines and inline gradients) of the first ageing', () => {
    const { container } = show(makeNote(seeded().plain, 6.5 * DAYS))
    expect(wearOn(container)?.querySelector('svg')).toBeNull()
    expect(wearOn(container)?.getAttribute('style') ?? '').not.toContain('gradient')
  })

  it('folds a corner of an old square note and marks the back of the flap decorative', () => {
    const { folded } = seeded()
    const note = makeNote(folded, 6.5 * DAYS)
    const { container, article } = show(note)
    const fold = wearOf(folded, 6.5 / 7)!.fold!
    expect(article.getAttribute('data-fold')).toBe(fold.corner)
    expect(Number(article.style.getPropertyValue('--fold'))).toBeCloseTo(fold.size, 2)
    expect(container.querySelector('.note__flap')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('leaves the corner of an old note that was seeded without one, but still ages its paper', () => {
    const { plain } = seeded()
    const { container, article } = show(makeNote(plain, 6.5 * DAYS))
    expect(article.hasAttribute('data-fold')).toBe(false)
    expect(container.querySelector('.note__flap')).toBeNull()
    expect(layer(container, 'crumple')).not.toBeNull()
  })

  it('keeps a shaped paper clipped to its silhouette: textures inside, no dog-ear', () => {
    const { folded } = seeded()
    const { container, article } = show(makeNote(folded, 6.5 * DAYS, { paper_shape: 'star' }))
    expect(article.hasAttribute('data-fold')).toBe(false)
    expect(container.querySelector('.note__flap')).toBeNull()
    expect(layer(container, 'crumple')!.closest('[data-paper-shape="star"]')).not.toBeNull()
    expect(layer(container, 'aged')!.closest('[data-paper-shape="star"]')).not.toBeNull()
  })

  it('paints a card or placement preview the same way, textures included', () => {
    const { folded } = seeded()
    const note = makeNote(folded, 5 * DAYS)
    const door = show(note).container.querySelector('.note__wear')!.outerHTML
    expect(show(note, { staticNote: true }).container.querySelector('.note__wear')!.outerHTML).toBe(door)
  })

  it('draws the same note the same way every time', () => {
    const { folded } = seeded()
    const note = makeNote(folded, 5 * DAYS)
    const first = show(note)
    const html = first.container.innerHTML
    first.unmount()
    expect(show(note).container.innerHTML).toBe(html)
  })
})

describe('the withdraw icon on a note this browser pinned (S7, L22)', () => {
  const note = makeNote('mine', 2 * HOURS)
  const trash = (article: HTMLElement) => within(article).queryByRole('button', { name: 'Withdraw my note' })
  const own = (id = note.id) => rememberOwnNote(id, 'KEY-MINE', new Date(NOW.getTime() + HOURS).toISOString())
  beforeEach(() => {
    localStorage.clear()
    useOwnNotes.setState({ keys: {} })
  })

  it('is one icon button named for assistive technology with a Win98 tooltip, no visible label, from pixelarticons', () => {
    own()
    const { article } = show(note)
    fireEvent.focus(article)

    const button = trash(article)!
    expect(button.getAttribute('data-tip')).toBe('Withdraw my note')
    expect(button.textContent).toBe('')
    expect(article.querySelectorAll('.note__act--withdraw')).toHaveLength(1)
    expect(button.classList.contains('note__act')).toBe(true)
    const expected = render(<Trash />).container.querySelector('path')!.getAttribute('d')
    expect(button.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
    expect(button.querySelector('svg path')!.getAttribute('d')).toBe(expected)
  })

  it('sits in its own top-right corner container, apart from the bottom actions (L34)', () => {
    own()
    const { article } = show(note)
    fireEvent.focus(article)

    const corner = article.querySelector('.note__top-actions')!
    const bottom = article.querySelector('.note__actions')!
    expect(corner.querySelectorAll('button')).toHaveLength(1)
    expect(corner.contains(trash(article))).toBe(true)
    expect(bottom.contains(trash(article))).toBe(false)
    expect(bottom.querySelector('.note__act--withdraw')).toBeNull()
    // Reading order: the corner first, then the bottom row; the bottom row stays the last child of the note.
    expect(corner.compareDocumentPosition(bottom) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(article.lastElementChild).toBe(bottom)
  })

  it('keeps share and report together in the bottom-right container, with the trash gone from it', () => {
    own()
    const { article } = show(note)
    fireEvent.focus(article)

    const labels = Array.from(article.querySelectorAll('.note__actions .note__end-actions button'), (b) => b.getAttribute('aria-label'))
    expect(labels).toEqual(['Share this note', 'Report this note'])
  })

  it('mounts no corner container when there is nothing to put in it: at rest, on a note that is not mine', () => {
    const mine = show(note)
    own()
    expect(mine.article.querySelector('.note__top-actions')).toBeNull()
    mine.unmount()

    useOwnNotes.setState({ keys: {} })
    const other = show(note)
    fireEvent.focus(other.article)
    expect(other.article.querySelector('.note__top-actions')).toBeNull()
    expect(within(other.article).getByRole('button', { name: 'Share this note' })).toBeTruthy()
  })

  it('puts the corner container flush at the top right, above the tape, clear of a dog-ear, and chips it on a silhouette', () => {
    const block = (selector: string) => {
      const start = realtimeCss.indexOf(`${selector} {`)
      expect(start, selector).toBeGreaterThanOrEqual(0)
      return realtimeCss.slice(start, realtimeCss.indexOf('}', start))
    }
    const corner = block('.note__top-actions')
    expect(corner).toMatch(/position:\s*absolute/)
    expect(corner).toMatch(/\n\s*top:\s*3px/)
    expect(corner).toMatch(/\n\s*right:\s*3px/)
    // The bottom row keeps the same margin, so the two corners match; the tape has no z-index, so a higher one puts the trash over it.
    expect(block('.note__actions')).toMatch(/\n\s*right:\s*3px/)
    expect(Number(/z-index:\s*(\d+)/.exec(corner)?.[1])).toBeGreaterThan(5)
    expect(block(".note[data-fold='tr'] .note__top-actions")).toContain('var(--fs)')
    expect(block('.note--shaped .note__act--withdraw')).toMatch(/background:\s*rgba\(255, 255, 255/)
    expect(block('.note__act--withdraw')).toMatch(/background:\s*transparent/)
  })

  it('lifts share and report above a dog-eared bottom-right corner instead of squeezing them into the age label', () => {
    const lifted = realtimeCss.slice(realtimeCss.indexOf(".note[data-fold='br'] .note__end-actions {"))
    expect(lifted.slice(0, lifted.indexOf('}'))).toContain('var(--fs)')
    expect(realtimeCss).not.toMatch(/data-fold='br'\] \.note__actions \{/)
  })

  it('is red, at rest and under the pointer', () => {
    const red = (selector: string) => {
      const start = realtimeCss.indexOf(`${selector} {`)
      expect(start, selector).toBeGreaterThanOrEqual(0)
      const block = realtimeCss.slice(start, realtimeCss.indexOf('}', start))
      const hex = /\n\s*color:\s*#([0-9a-f]{6})/i.exec(block)
      expect(hex, selector).not.toBeNull()
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex![1].slice(i, i + 2), 16))
      return r > 150 && g < 70 && b < 70
    }
    expect(red('.note__act--withdraw')).toBe(true)
    expect(red('.note__act--withdraw:hover:not(:disabled)')).toBe(true)
  })

  it('is named in Spanish too', async () => {
    own()
    await i18n.changeLanguage('es')
    const { article } = show(note)
    fireEvent.focus(article)

    expect(within(article).getByRole('button', { name: 'Retirar mi nota' }).getAttribute('data-tip')).toBe('Retirar mi nota')
  })

  it('is not there at rest, and goes when the note is no longer revealed', () => {
    own()
    const { article } = show(note)
    expect(trash(article)).toBeNull()
    expect(article.querySelector('.note__act--withdraw')).toBeNull()

    fireEvent.focus(article)
    expect(trash(article)).not.toBeNull()
    fireEvent.blur(article, { relatedTarget: document.body })
    expect(trash(article)).toBeNull()
  })

  it('is never on a note this browser did not pin', () => {
    own('someone-elses')
    const { article } = show(note)
    fireEvent.focus(article)

    expect(trash(article)).toBeNull()
    expect(within(article).getByRole('button', { name: 'Share this note' })).toBeTruthy()
  })

  it.each([
    ['a memory (read-only)', { readOnly: true }],
    ['a card or placement preview', { staticNote: true }],
    ['a note that is leaving', { leaving: 'fade' as const }],
  ])('is never on %s, even when the note is this browser\'s own', (_name, props) => {
    own()
    const { article } = show(note, props)
    fireEvent.focus(article)

    expect(trash(article)).toBeNull()
    expect(article.querySelector('.note__act--withdraw')).toBeNull()
  })
})

describe('the fruit a note hangs from comes from its id (S21)', () => {
  const keyOf = (id: string) => show(makeNote(id, HOURS)).container.querySelector<HTMLElement>('.note__magnet')?.dataset.magnet

  it('uses only the four existing magnet keys, all of them across notes, the same one for the same id', () => {
    const ids = Array.from({ length: 24 }, (_, i) => `fruit-${i}`)
    const keys = ids.map(keyOf)

    expect(new Set(keys.filter(Boolean))).toEqual(new Set(['red', 'blue', 'gold', 'green']))
    expect(ids.map(keyOf)).toEqual(keys)
    // About half of the square notes hang from tape instead and show no magnet.
    expect(keys.filter((key) => key === undefined).length).toBeGreaterThan(0)
  })
})
