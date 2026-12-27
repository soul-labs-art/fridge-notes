import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'

import type { Note } from '../../api/types'
import i18n from '../../i18n'
import { DAYS, HOURS, NOW, makeNote } from '../../test/fixtures'
import { wearOf } from './ageing'
import { NoteView } from './NoteView'
import { buildPalette } from './palette'
import { tapFridgeNote } from './useReveal'

const palette = buildPalette({ papers: [{ key: 'yellow', color: '#fff2a0' }], inks: [{ key: 'black', color: '#1f2937' }] } as never)

function show(note: Note, props: { staticNote?: boolean; leaving?: 'fall' | 'fade' } = {}) {
  const view = render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={new QueryClient()}>
        <NoteView note={note} rank={1} now={NOW.getTime()} palette={palette} {...props} />
      </QueryClientProvider>
    </I18nextProvider>,
  )
  return { ...view, article: view.getByRole('article'), time: () => view.container.querySelector('time') }
}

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

describe('the wear a note shows follows its seeded traits (S5)', () => {
  const ids = Array.from({ length: 40 }, (_, i) => `wear-${i}`)
  const hasFold = (id: string) => wearOf(id, 0.95).fold !== null
  const seeded = () => ({ folded: ids.find(hasFold)!, plain: ids.find((id) => !hasFold(id))! })
  const wearOn = (container: HTMLElement) => container.querySelector('.note__wear')

  it('puts nothing on a fresh note', () => {
    const { folded } = seeded()
    const { container, article } = show(makeNote(folded, 0))
    expect(wearOn(container)).toBeNull()
    expect(article.hasAttribute('data-fold')).toBe(false)
  })

  it('folds a corner of an old square note and marks it decorative', () => {
    const { folded } = seeded()
    const note = makeNote(folded, 6.5 * DAYS)
    const { container, article } = show(note)
    const fold = wearOf(folded, 6.5 / 7)!.fold!
    expect(article.getAttribute('data-fold')).toBe(fold.corner)
    expect(Number(article.style.getPropertyValue('--fold'))).toBeCloseTo(fold.size, 2)
    expect(container.querySelector('.note__flap')?.getAttribute('aria-hidden')).toBe('true')
    expect(wearOn(container)?.getAttribute('aria-hidden')).toBe('true')
    expect(wearOn(container)?.querySelectorAll('line').length).toBe(wearOf(folded, 6.5 / 7).creases.length)
  })

  it('leaves the corner of an old note that was seeded without one, but still creases it', () => {
    const { plain } = seeded()
    const { container, article } = show(makeNote(plain, 6.5 * DAYS))
    expect(article.hasAttribute('data-fold')).toBe(false)
    expect(container.querySelector('.note__flap')).toBeNull()
    expect(wearOn(container)).not.toBeNull()
  })

  it('keeps a shaped paper clipped to its silhouette: wear inside, no dog-ear', () => {
    const { folded } = seeded()
    const { container, article } = show(makeNote(folded, 6.5 * DAYS, { paper_shape: 'star' }))
    expect(article.hasAttribute('data-fold')).toBe(false)
    expect(container.querySelector('.note__flap')).toBeNull()
    expect(wearOn(container)?.closest('[data-paper-shape="star"]')).not.toBeNull()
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
