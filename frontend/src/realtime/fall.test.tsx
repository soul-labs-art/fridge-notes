/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import App from '../App'
import { DOOR } from '../features/fridge/view'
import { HOURS, NOW, makeNote, mockApi, notesBody } from '../test/fixtures'
import { MockSocket, lastSocket } from '../test/mockSocket'
import { FADE_MS, FALL_MS } from './notes'

const css = readFileSync('src/styles/realtime.css', 'utf8')
const keyframes = (name: string) => new RegExp(`@keyframes ${name} {([\\s\\S]*?)\\n}\\n`).exec(css)![1]
const frame = (body: string, offset: string) =>
  new RegExp(`(?:^|\\s)${offset}% {([^}]*)}`).exec(body)?.[1] ?? ''

async function connect(notes: ReturnType<typeof makeNote>[]) {
  mockApi({ notes: { body: notesBody(notes) } })
  render(<App />)
  await waitFor(() => expect(MockSocket.instances).toHaveLength(1))
  const socket = lastSocket()
  act(() => socket.open())
  return socket
}

const num = (el: HTMLElement, name: string) => parseFloat(el.style.getPropertyValue(name))

describe('the fall animation (S31, L33, L34)', () => {
  it('takes about 1.2 s, and the stylesheet plays it for exactly that long', () => {
    expect(FALL_MS).toBe(1200)
    expect(FALL_MS).toBeGreaterThan(FADE_MS)
    expect(css).toMatch(/\.note--fall {[^}]*animation: note-fall 1\.2s /)
  })

  it('lets go first: a small tilt and wobble, then a drop with rotation and a soft shadow', () => {
    const k = keyframes('note-fall')
    const early = [...k.matchAll(/(\d+)% {([^}]*)}/g)].filter((m) => Number(m[1]) <= 30).map((m) => m[2])
    const tilts = early.flatMap((body) => [...body.matchAll(/rotate\(calc\(var\(--tilt\) ([+-]) ([\d.]+)deg\)\)/g)])
    // Wobbles both ways by a few degrees, never more.
    expect(tilts.some(([, sign]) => sign === '-')).toBe(true)
    expect(tilts.some(([, sign]) => sign === '+')).toBe(true)
    for (const [, , degrees] of tilts) expect(Number(degrees)).toBeLessThanOrEqual(6)
    // Then gravity takes it off the bottom, turning, drifting, a softer and longer shadow, gone at the end.
    const end = frame(k, '100')
    expect(end).toMatch(/translate\(calc\(-50% \+ var\(--drift\)\), calc\(-50% \+ var\(--drop\)\)\)/)
    expect(end).toMatch(/rotate\(calc\(var\(--tilt\) \+ var\(--spin\)\)\)/)
    expect(end).toMatch(/drop-shadow\(/)
    expect(end).toMatch(/opacity: 0/)
    // It stays visible while it drops.
    expect(frame(k, '26')).toMatch(/opacity: 1/)
  })

  it('a capacity fall plays it with a drop that clears the bottom of the door', async () => {
    const socket = await connect([makeNote('a', HOURS, { y: 0.2 }), makeNote('b', HOURS, { x: 0.2 })])
    const a = await screen.findByRole('article', { name: 'body a' })

    act(() => socket.receive({ type: 'note.fallen', id: 'a', fell_at: NOW.toISOString(), reason: 'capacity' }))

    expect(a.classList.contains('note--fall')).toBe(true)
    expect(num(a, '--drop')).toBeGreaterThanOrEqual((1 - 0.2) * DOOR.h)
    expect(Math.abs(num(a, '--spin'))).toBeGreaterThanOrEqual(15)
    expect(Math.abs(num(a, '--spin'))).toBeLessThanOrEqual(40)
    expect(a.style.getPropertyValue('--spin')).toMatch(/deg$/)
    // The note that stays shows nothing of it.
    const b = screen.getByRole('article', { name: 'body b' })
    expect(b.classList.contains('note--fall')).toBe(false)
    expect(b.style.getPropertyValue('--drop')).toBe('')
  })

  it('an expiry fall is the same fall', async () => {
    const soon = new Date(NOW.getTime() + 400).toISOString()
    await connect([makeNote('a', HOURS, { expires_at: soon, y: 0.9 })])
    const a = await screen.findByRole('article', { name: 'body a' })

    await waitFor(() => expect(a.classList.contains('note--fall')).toBe(true), { timeout: 2000 })

    expect(num(a, '--drop')).toBeGreaterThanOrEqual((1 - 0.9) * DOOR.h)
    fireEvent.animationEnd(a)
    await waitFor(() => expect(screen.queryByRole('article')).toBeNull())
  })

  it('keeps a fade, not a fall, for a visitor who prefers reduced motion', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener() {}, removeEventListener() {} }))
    const socket = await connect([makeNote('a', HOURS)])
    const a = await screen.findByRole('article', { name: 'body a' })

    act(() => socket.receive({ type: 'note.fallen', id: 'a', fell_at: NOW.toISOString(), reason: 'capacity' }))

    expect(a.classList.contains('note--fade')).toBe(true)
    expect(a.classList.contains('note--fall')).toBe(false)
    expect(a.style.getPropertyValue('--drop')).toBe('')
    expect(css).toMatch(/prefers-reduced-motion: reduce\) {\s*\.note--fade {\s*animation-duration: 0\.5s !important/)
  })
})
