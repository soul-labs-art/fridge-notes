import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import App from '../../App'
import { DAYS, NOW, makeNote, mockApi, notesBody } from '../../test/fixtures'
import { fadeOf, lifeFraction, peelOf, sagOf } from './ageing'

describe('ageing curves (S31, L6)', () => {
  it('ink fades gently at first, strongly near the end, and is almost gone at expiry', () => {
    expect(fadeOf(0)).toBe(0)
    expect(fadeOf(0.5)).toBeCloseTo(0.243, 2)
    expect(fadeOf(0.9)).toBeCloseTo(0.749, 2)
    expect(fadeOf(0.99)).toBeCloseTo(0.928, 2)
    expect(fadeOf(0.99)).toBeGreaterThan(0.9)
    expect(fadeOf(1)).toBeLessThanOrEqual(0.95)
    // Already visible after the first days, and the last tenth of the life fades more than the middle tenth.
    expect(fadeOf(0.3)).toBeGreaterThan(0.1)
    expect(fadeOf(0.99) - fadeOf(0.9)).toBeGreaterThan(fadeOf(0.5) - fadeOf(0.41))
  })

  it('the tape lifts slowly and lets go near the end', () => {
    expect(peelOf(0)).toBe(0)
    expect(peelOf(0.5)).toBeCloseTo(0.25, 5)
    expect(peelOf(0.9)).toBeCloseTo(0.81, 5)
    expect(peelOf(0.99)).toBeCloseTo(0.98, 2)
  })

  it('the note droops a little more as its fixing loosens', () => {
    expect(sagOf(0)).toBe(0)
    expect(sagOf(0.5)).toBeCloseTo(0.75, 5)
    expect(sagOf(0.9)).toBeCloseTo(2.43, 2)
    expect(sagOf(0.99)).toBeCloseTo(2.94, 2)
  })

  it('life is the share of created_at..expires_at lived, never outside 0..1 (a memory reads it at its own instant)', () => {
    const note = makeNote('a', 0)
    const created = Date.parse(note.created_at)
    const expires = Date.parse(note.expires_at)
    expect(lifeFraction(note, created - DAYS)).toBe(0)
    expect(lifeFraction(note, created + (expires - created) / 2)).toBeCloseTo(0.5, 10)
    expect(lifeFraction(note, expires + DAYS)).toBe(1)
  })
})

describe('ageing on the door', () => {
  const vars = (el: HTMLElement) => ({
    age: Number(el.style.getPropertyValue('--age')),
    fade: Number(el.style.getPropertyValue('--fade')),
    peel: Number(el.style.getPropertyValue('--peel')),
    sag: el.style.getPropertyValue('--sag'),
  })

  it('shows paper, ink and tape at 0, 50, 90 and 99 % of the life, from created_at and expires_at', async () => {
    const lives = [0, 0.5, 0.9, 0.99]
    mockApi({
      notes: {
        body: notesBody(lives.map((life, i) => makeNote(`n${i}`, life * 7 * DAYS, {
          x: 0.15 + i * 0.2,
          text: { body: `life ${life}`, x: 0.1, y: 0.1, color: 'black', font: 'caveat' },
        }))),
      },
    })
    render(<App />)

    for (const life of lives) {
      const note = await screen.findByRole('article', { name: `life ${life}` })
      const v = vars(note)
      expect(v.age).toBeCloseTo(life, 2)
      expect(v.fade).toBeCloseTo(fadeOf(life), 2)
      expect(v.peel).toBeCloseTo(peelOf(life), 2)
      expect(Math.abs(parseFloat(v.sag))).toBeCloseTo(sagOf(life), 1)
    }
  })

  it('shows a memory as it aged at the viewed instant', async () => {
    const at = new Date(NOW.getTime() - 10 * DAYS)
    history.replaceState(null, '', `/?at=${encodeURIComponent(at.toISOString())}`)
    const created = at.getTime() - 3 * DAYS
    const note = makeNote('then', 0, {
      created_at: new Date(created).toISOString(),
      expires_at: new Date(created + 7 * DAYS).toISOString(),
      text: { body: 'back then', x: 0.1, y: 0.1, color: 'black', font: 'caveat' },
    })
    mockApi({ notesAt: (instant) => ({ body: { at: instant, notes: [note] } }) })
    render(<App />)

    const el = await screen.findByRole('article', { name: 'back then' })

    expect(vars(el).age).toBeCloseTo(3 / 7, 2)
    expect(vars(el).fade).toBeCloseTo(fadeOf(3 / 7), 2)
    expect(el.classList.contains('note--fall')).toBe(false)
  })
})
