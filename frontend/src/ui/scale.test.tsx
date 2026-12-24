/// <reference types="node" />
import { readFileSync, readdirSync } from 'node:fs'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '../App'
import { HOVER_DELAY_MS } from '../components/Tooltip'
import { DOOR, pointerToDoor } from '../features/fridge/view'
import { useFridgeView } from '../store/fridgeView'
import { NOW, mockApi } from '../test/fixtures'
import { MockSocket, lastSocket } from '../test/mockSocket'
import { UI_SCALE, applyUiScale, toLocal, uiScale } from './scale'

// The stylesheets as text (vitest turns a CSS import into nothing, even with ?raw).
const styles = 'src/styles/'
const css = readdirSync(styles)
  .filter((name) => name.endsWith('.css'))
  .map((name) => readFileSync(styles + name, 'utf8'))
  .join('\n')

const supportsZoom = () => vi.stubGlobal('CSS', { supports: (property: string) => property === 'zoom' })
const region = () => screen.getByRole('region', { name: /Whole fridge/ })

describe('the default UI scale (S29)', () => {
  it('is 90 %, one constant', () => {
    expect(UI_SCALE).toBe(0.9)
  })

  it('is applied to the document root as a CSS variable and an attribute when the browser has CSS zoom', () => {
    supportsZoom()
    const root = document.createElement('html')

    expect(applyUiScale(root)).toBe(0.9)

    expect(root.style.getPropertyValue('--ui-scale')).toBe('0.9')
    expect(root.dataset.uiScale).toBe('0.9')
  })

  it('is not applied, and the pointer math stays at 1, in a browser without CSS zoom', () => {
    vi.stubGlobal('CSS', { supports: () => false })
    const root = document.createElement('html')

    expect(applyUiScale(root)).toBe(1)

    expect(root.dataset.uiScale).toBeUndefined()
    expect(uiScale()).toBe(1)
    expect(toLocal(90)).toBe(90)
  })

  it('turns screen pixels into the pixels the page is laid out in', () => {
    supportsZoom()
    applyUiScale()

    expect(uiScale()).toBe(0.9)
    expect(toLocal(90)).toBeCloseTo(100, 10)
  })

  it('is wired in the stylesheets: zoom from the variable, viewport units and media queries in the same scale', () => {
    expect(css).toMatch(/html\[data-ui-scale\]\s*{[^}]*zoom:\s*var\(--ui-scale\)/)
    // Zoom does not scale vw/vh: every one goes through --vw / --vh, which divide by the scale.
    expect(css).toMatch(/--vw:\s*calc\(1vw \/ var\(--ui-scale\)\)/)
    const stray = css.replace(/--v[wh]:[^;]*;/g, '').match(/(?<![\w.-])\d[\d.]*v[wh]\b/g)
    expect(stray).toBeNull()
    // A media query sees the real window: its sizes are the 100 % ones times the scale, as at 90 % browser zoom.
    const queries = [...css.matchAll(/@media([^{]*)\{/g)].map((m) => m[1])
    const sizes = queries.flatMap((query) =>
      [...query.matchAll(/\((?:min|max)-(?:width|height):\s*(calc\([^)]*\)|[^)]*)\)/g)].map((m) => m[1]),
    )
    expect(sizes.length).toBeGreaterThan(0)
    for (const size of sizes) expect(size).toMatch(new RegExp(`^calc\\(\\d+px \\* ${UI_SCALE}\\)$`))
  })
})

describe('pointer to door', () => {
  const view = { zoom: 0.5, tx: 100, ty: 20 }
  const box = { left: 10, top: 5 }
  // Where the door's centre is in the page's own pixels, from the view alone.
  const centre = { x: view.tx + (DOOR.x + DOOR.w / 2) * view.zoom, y: view.ty + (DOOR.y + DOOR.h / 2) * view.zoom }

  it('is the door fraction under the pointer at scale 1', () => {
    const at = pointerToDoor(view, box, box.left + centre.x, box.top + centre.y)

    expect(at.x).toBeCloseTo(0.5, 10)
    expect(at.y).toBeCloseTo(0.5, 10)
  })

  it('is the same fraction when the page is shown at 90 %: the pointer is 10 % closer to the corner in screen pixels', () => {
    supportsZoom()
    applyUiScale()

    const at = pointerToDoor(view, box, box.left + centre.x * 0.9, box.top + centre.y * 0.9)

    expect(at.x).toBeCloseTo(0.5, 10)
    expect(at.y).toBeCloseTo(0.5, 10)
  })
})

describe('pointer math under the 90 % scale', () => {
  beforeEach(() => {
    supportsZoom()
    mockApi({})
  })

  afterEach(() => vi.useRealTimers())

  /** The fridge's own pixels (what the page is laid out in) to the pointer's (screen pixels). */
  const screen90 = (local: number) => local * UI_SCALE
  const overDoor = (nx: number, ny: number) => {
    const { zoom, tx, ty } = useFridgeView.getState()
    return {
      clientX: screen90((DOOR.x + nx * DOOR.w) * zoom + tx),
      clientY: screen90((DOOR.y + ny * DOOR.h) * zoom + ty),
    }
  }

  async function fridge() {
    render(<App />)
    await screen.findByText(/The fridge is empty/)
  }

  it('lays the page out in 90 % pixels: the scale is on the root', async () => {
    await fridge()

    expect(document.documentElement.dataset.uiScale).toBe('0.9')
  })

  it('leaves the share card page at full size', () => {
    history.replaceState(null, '', '/_render/share?at=2026-12-22T12:00:00Z&format=wide')

    render(<App />)

    expect(document.documentElement.dataset.uiScale).toBeUndefined()
  })

  it('sends the pointer to the other visitors as the same fridge fraction', async () => {
    render(<App />)
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))
    const socket = lastSocket()
    act(() => socket.open())
    await screen.findByText(/The fridge is empty/)

    fireEvent.pointerMove(region(), { pointerId: 1, ...overDoor(0.25, 0.75) })

    expect(JSON.parse(socket.sent[0])).toEqual({ type: 'cursor', x: 0.25, y: 0.75 })
  })

  it('puts the note where the pointer taps on the door while placing', async () => {
    await fridge()
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Note text' }), { target: { value: 'hola' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pin it on the fridge' }))

    const tap = overDoor(0.3, 0.4)
    fireEvent.pointerDown(region(), { pointerId: 1, button: 0, ...tap })
    fireEvent.pointerUp(region(), { pointerId: 1, ...tap })

    const note = screen.getByRole('group', { name: 'Note to pin' })
    expect(parseFloat(note.style.left)).toBeCloseTo(30, 1)
    expect(parseFloat(note.style.top)).toBeCloseTo(40, 1)
  })

  it('drags the placed note by the distance the pointer travelled in fridge pixels', async () => {
    await fridge()
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Note text' }), { target: { value: 'hola' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pin it on the fridge' }))
    const note = screen.getByRole('group', { name: 'Note to pin' })
    const start = parseFloat(note.style.left)

    // 99 screen px are 110 page px, which at the fit zoom (800/1580) are 217.3 door px = 0.2195 of the 990 px door.
    fireEvent.pointerDown(note, { pointerId: 3, button: 0, pointerType: 'touch', clientX: 400, clientY: 300 })
    fireEvent.pointerMove(note, { pointerId: 3, pointerType: 'touch', clientX: 499, clientY: 300 })

    expect(parseFloat(note.style.left) - start).toBeCloseTo(21.95, 1)
  })

  it('pans the fridge by the page pixels the pointer moved', async () => {
    await fridge()
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    const before = useFridgeView.getState().tx

    fireEvent.pointerDown(region(), { pointerId: 1, button: 0, clientX: 500, clientY: 400 })
    fireEvent.pointerMove(region(), { pointerId: 1, clientX: 450, clientY: 400 })
    fireEvent.pointerUp(region(), { pointerId: 1, clientX: 450, clientY: 400 })

    // 50 screen px are 55.6 page px.
    expect(useFridgeView.getState().tx - before).toBeCloseTo(-50 / UI_SCALE, 5)
  })

  it('zooms around the pointer: the point of the fridge under it stays under it', async () => {
    await fridge()
    // Zoomed in until the fridge is wider than the screen, so it is not re-centred.
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    const pointer = { clientX: screen90(300), clientY: screen90(250) }
    const under = () => {
      const { zoom, tx, ty } = useFridgeView.getState()
      return [(300 - tx) / zoom, (250 - ty) / zoom]
    }
    const before = under()

    const zoomBefore = useFridgeView.getState().zoom

    fireEvent.wheel(region(), { deltaY: -100, ...pointer })

    expect(useFridgeView.getState().zoom).toBeGreaterThan(zoomBefore)
    expect(under()[0]).toBeCloseTo(before[0], 5)
    expect(under()[1]).toBeCloseTo(before[1], 5)
  })

  it('shows the dragged sticker under the pointer', async () => {
    await fridge()
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    fireEvent.click(screen.getByRole('button', { name: 'Stickers' }))
    const item = screen.getAllByRole('button', { name: /Red apple/ })[0]

    fireEvent.pointerDown(item, { pointerId: 4, button: 0, clientX: 450, clientY: 360 })
    fireEvent.pointerMove(document, { pointerId: 4, clientX: 540, clientY: 450 })

    const ghost = document.querySelector<HTMLElement>('.tray__ghost')!
    expect(parseFloat(ghost.style.left)).toBeCloseTo(540 / UI_SCALE, 5)
    expect(parseFloat(ghost.style.top)).toBeCloseTo(450 / UI_SCALE, 5)
  })

  it('places a tooltip next to its control in page pixels', async () => {
    await fridge()
    fireEvent.click(screen.getByRole('button', { name: 'New note' }))
    const eraser = screen.getByRole('button', { name: 'Eraser' })
    // The eraser is at 180,360 on screen: 36 px wide and tall.
    vi.spyOn(eraser, 'getBoundingClientRect').mockReturnValue(
      { left: 180, top: 360, right: 216, bottom: 396, width: 36, height: 36, x: 180, y: 360, toJSON: () => ({}) },
    )
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(NOW)

    fireEvent.pointerOver(eraser, { pointerType: 'mouse' })
    act(() => void vi.advanceTimersByTime(HOVER_DELAY_MS))

    // In page pixels it is at 200,400 (40 wide): the tip sits 6 above it, centred (jsdom gives it no size).
    const tip = screen.getByRole('tooltip')
    expect(parseFloat(tip.style.left)).toBeCloseTo(220, 5)
    expect(parseFloat(tip.style.top)).toBeCloseTo(394, 5)
  })
})
