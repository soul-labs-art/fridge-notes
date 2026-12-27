import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import App from '../../App'
import { DAYS, NOW, makeNote, mockApi, notesBody } from '../../test/fixtures'
import { fadeOf, lifeFraction, peelOf, sagOf, wearOf } from './ageing'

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

const IDS = Array.from({ length: 60 }, (_, i) => `0b7e${i.toString(16)}c1-4d2a-49f3-b1c5-${(i * 7919 + 13).toString(16).padStart(12, '0')}`)
const CORNERS = ['tl', 'tr', 'bl', 'br']

describe('seeded wear: folded corners, creases and stains (S5)', () => {
  it('is fixed by the id: the same note ages the same way on every client, reload and past view', () => {
    const first = IDS.map((id) => wearOf(id, 0.8))
    wearOf('something else', 0.3)
    expect(IDS.map((id) => wearOf(id, 0.8))).toEqual(first)
    expect(wearOf(IDS[3], 0.8, { shaped: true })).toEqual(wearOf(IDS[3], 0.8, { shaped: true }))
  })

  it('leaves a fresh note untouched: no fold, crease, stain, scuff or curl', () => {
    for (const id of IDS) {
      for (const life of [0, 0.04]) {
        expect(wearOf(id, life)).toEqual({ fold: null, creases: [], spots: [], edge: 0, curl: null })
      }
    }
  })

  it('differs from note to note: corner, fold, crease count and pattern, stains', () => {
    const worn = IDS.map((id) => wearOf(id, 0.95))
    const folded = worn.filter((w) => w.fold)
    expect(new Set(folded.map((w) => w.fold!.corner)).size).toBe(4)
    expect(folded.length).toBeGreaterThan(IDS.length * 0.3)
    expect(folded.length).toBeLessThan(IDS.length * 0.9)
    expect(new Set(folded.map((w) => Math.round(w.fold!.size * 100))).size).toBeGreaterThan(4)
    expect(new Set(worn.map((w) => w.creases.length)).size).toBeGreaterThanOrEqual(3)
    expect(worn.every((w) => w.creases.length >= 1)).toBe(true)
    expect(worn.some((w) => w.spots.length > 0) && worn.some((w) => w.spots.length === 0)).toBe(true)
    expect(worn.some((w) => w.curl) && worn.some((w) => !w.curl)).toBe(true)
    expect(new Set(worn.map((w) => JSON.stringify(w))).size).toBe(IDS.length)
  })

  it('grows with the life: corners fold further, creases and stains darken, edges scuff more, nothing goes back', () => {
    const lives = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1]
    for (const id of IDS) {
      const steps = lives.map((life) => wearOf(id, life))
      steps.slice(1).forEach((now, i) => {
        const before = steps[i]
        expect(now.fold?.size ?? 0).toBeGreaterThanOrEqual(before.fold?.size ?? 0)
        expect(now.edge).toBeGreaterThanOrEqual(before.edge)
        expect(now.creases.length).toBeGreaterThanOrEqual(before.creases.length)
        expect(now.spots.length).toBeGreaterThanOrEqual(before.spots.length)
        expect(now.curl?.amount ?? 0).toBeGreaterThanOrEqual(before.curl?.amount ?? 0)
        before.creases.forEach((crease, c) => {
          // The same wrinkle in the same place, only darker.
          expect({ ...now.creases[c], alpha: 0 }).toEqual({ ...crease, alpha: 0 })
          expect(now.creases[c].alpha).toBeGreaterThanOrEqual(crease.alpha)
        })
        before.spots.forEach((spot, s) => expect(now.spots[s].alpha).toBeGreaterThanOrEqual(spot.alpha))
        if (before.fold) expect(now.fold?.corner).toBe(before.fold.corner)
      })
    }
    const old = IDS.map((id) => wearOf(id, 1))
    const middle = IDS.map((id) => wearOf(id, 0.5))
    expect(old.filter((w) => w.fold).length).toBeGreaterThan(middle.filter((w) => w.fold).length)
    expect(old.reduce((n, w) => n + w.creases.length, 0)).toBeGreaterThan(middle.reduce((n, w) => n + w.creases.length, 0))
    expect(Math.max(...old.map((w) => w.edge))).toBeGreaterThan(0.5)
    expect(old.every((w) => w.fold === null || w.fold.size > 0.04)).toBe(true)
  })

  it('keeps every trait inside the paper', () => {
    for (const id of IDS) {
      const w = wearOf(id, 1)
      if (w.fold) {
        expect(CORNERS).toContain(w.fold.corner)
        expect(w.fold.size).toBeLessThanOrEqual(0.2)
      }
      for (const c of w.creases) {
        for (const v of [c.x1, c.y1, c.x2, c.y2]) {
          expect(v).toBeGreaterThanOrEqual(0)
          expect(v).toBeLessThanOrEqual(100)
        }
        expect(c.alpha).toBeGreaterThan(0)
        expect(c.alpha).toBeLessThanOrEqual(0.4)
      }
      for (const s of w.spots) {
        for (const v of [s.x, s.y]) {
          expect(v).toBeGreaterThanOrEqual(0)
          expect(v).toBeLessThanOrEqual(100)
        }
        expect(s.alpha).toBeLessThanOrEqual(0.4)
      }
      expect(w.edge).toBeLessThanOrEqual(1)
    }
  })

  it('gives shaped papers creases and wear but never a dog-ear or a curled corner', () => {
    const shaped = IDS.map((id) => wearOf(id, 1, { shaped: true }))
    expect(shaped.every((w) => w.fold === null && w.curl === null)).toBe(true)
    expect(shaped.every((w) => w.creases.length >= 1)).toBe(true)
    expect(shaped.some((w) => w.spots.length > 0)).toBe(true)
    // The shape does not move the wrinkles: a heart and a square with the same id crease alike.
    expect(shaped.map((w) => w.creases)).toEqual(IDS.map((id) => wearOf(id, 1).creases))
  })

  it('keeps the dog-ears of taped notes off the corners the tape holds', () => {
    const taped = IDS.map((id) => wearOf(id, 1, { taped: true }).fold).filter(Boolean)
    expect(taped.length).toBeGreaterThan(10)
    expect(new Set(taped.map((f) => f!.corner))).toEqual(new Set(['bl', 'br']))
    expect(IDS.map((id) => wearOf(id, 1, { taped: true }).creases)).toEqual(IDS.map((id) => wearOf(id, 1).creases))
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
