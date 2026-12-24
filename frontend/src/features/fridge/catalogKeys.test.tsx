import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import App from '../../App'
import { DAYS, HOURS, makeNote, mockApi, notesBody } from '../../test/fixtures'

const cssVar = (el: HTMLElement, name: string) => el.style.getPropertyValue(name)

async function renderNotes(...notes: ReturnType<typeof makeNote>[]) {
  mockApi({ notes: { body: notesBody(notes) } })
  render(<App />)
  return screen.findAllByRole('article')
}

describe('catalog keys resolve to their swatches', () => {
  it('paints the paper with the hex of its key', async () => {
    const [note] = await renderNotes(makeNote('a', HOURS, { paper: 'sky' }))

    expect(cssVar(note, '--paper')).toBe('#cfeaff')
  })

  it('writes the text in the hex of its ink key', async () => {
    await renderNotes(
      makeNote('a', HOURS, { text: { body: 'violeta', x: 0.1, y: 0.1, color: 'violet', font: 'caveat' } }),
    )

    expect(cssVar(await screen.findByText('violeta'), '--ink')).toBe('#6d28a8')
  })

  it('strokes and shapes take the hex of their ink key', async () => {
    const [note] = await renderNotes(
      makeNote('a', HOURS, {
        text: null,
        drawing: {
          strokes: [{ points: [[0.1, 0.1], [0.5, 0.5]], color: 'red' }],
          shapes: [{ shape: 'heart', x: 0.5, y: 0.5, size: 0.3, rotation: 0, color: 'green' }],
        },
      }),
    )

    expect(note.querySelectorAll('svg path[stroke="#c0262d"]')).toHaveLength(1)
    expect(note.querySelectorAll('svg path[stroke="#1f7a3a"]')).toHaveLength(1)
  })

  it('falls back to a neutral paper and ink for keys the catalog does not know', async () => {
    const [note] = await renderNotes(
      makeNote('a', HOURS, {
        paper: 'chartreuse',
        text: { body: 'rara', x: 0.1, y: 0.1, color: 'url(javascript:alert(1))', font: 'caveat' },
      }),
    )

    expect(cssVar(note, '--paper')).toBe('#ffffff')
    expect(cssVar(await screen.findByText('rara'), '--ink')).toBe('#1f2937')
  })
})

describe('boundaries of the read-only fridge', () => {
  it('leaves square notes unclipped and clips shaped ones', async () => {
    const notes = await renderNotes(
      makeNote('square', HOURS, { paper_shape: 'square', x: 0.3 }),
      makeNote('cloud', HOURS, { paper_shape: 'cloud', x: 0.6 }),
    )

    const [square, cloud] = notes.map((n) => n.querySelector<HTMLElement>('.note__paper')!)
    expect(square.hasAttribute('data-paper-shape')).toBe(false)
    expect(square.style.clipPath).toBe('')
    expect(cloud.getAttribute('data-paper-shape')).toBe('cloud')
    expect(cloud.style.clipPath).toContain('#paper-cloud')
    expect(document.querySelector('#paper-cloud path')?.getAttribute('d')).toContain('c')
  })

  it('does not crash on an unknown paper shape or drawing shape', async () => {
    const [note] = await renderNotes(
      makeNote('a', HOURS, {
        paper_shape: 'hexagon',
        drawing: { strokes: [], shapes: [{ shape: 'hexagon', x: 0.5, y: 0.5, size: 0.3, rotation: 0, color: 'red' }] },
      }),
    )

    expect(note).toBeTruthy()
    expect(note.querySelectorAll('svg path')).toHaveLength(0)
  })

  it('rounds float32 coordinates for display', async () => {
    const [note] = await renderNotes(makeNote('a', HOURS, { x: 0.30000001192 }))

    expect(note.style.left).toBe('30%')
  })

  it('hides a note at exactly its expires_at', async () => {
    mockApi({ notes: { body: notesBody([makeNote('edge', 7 * DAYS)]) } })
    render(<App />)

    expect(await screen.findByText(/The fridge is empty/)).toBeTruthy()
    expect(screen.queryAllByRole('article')).toHaveLength(0)
  })

  it('shows the Spanish rate limit text and a retry button for a 429 with retry_after 7', async () => {
    mockApi({ notes: { status: 429, body: { error: { code: 'rate_limited', retry_after: 7 } } } })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Español' }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('Demasiadas solicitudes seguidas. Vuelve a intentarlo en 7 s.')
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy()
  })
})
