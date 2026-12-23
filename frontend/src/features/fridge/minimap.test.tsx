import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import App from '../../App'
import { useFridgeView } from '../../store/fridgeView'
import { mockApi } from '../../test/fixtures'
import { WORLD } from './view'

const MAP = { left: 0, top: 0, right: 104, bottom: 150, width: 104, height: 150, x: 0, y: 0, toJSON: () => ({}) }
const NONE = { ...MAP, right: 0, bottom: 0, width: 0, height: 0 }

beforeEach(() => {
  // jsdom has no layout: the minimap is a 104x150 box at the origin.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute('data-minimap') ? MAP : NONE
  })
})

async function fridge() {
  mockApi({})
  render(<App />)
  await screen.findByText(/The fridge is empty/)
}
const zoomIn = (times: number) => {
  for (let i = 0; i < times; i++) fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
}
const minimap = () => screen.getByRole('group', { name: 'Minimap' })
const visible = () => screen.getByRole('application', { name: /Visible area/ })
const pct = (el: HTMLElement, prop: 'left' | 'top' | 'width' | 'height') => parseFloat(el.style[prop])

describe('minimap (L22)', () => {
  it('is not there at the fit view, appears when zoomed in and goes when zoomed back out', async () => {
    await fridge()
    expect(screen.queryByRole('group', { name: 'Minimap' })).toBeNull()

    zoomIn(2)
    expect(minimap()).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Fit the whole fridge' }))

    expect(screen.queryByRole('group', { name: 'Minimap' })).toBeNull()
  })

  it('draws the part of the fridge on screen as a rectangle', async () => {
    await fridge()
    zoomIn(3)

    const { zoom, tx, ty, viewport } = useFridgeView.getState()
    const rect = visible()

    // The outline is the part of the fridge on screen, clipped to the fridge (at some zooms the screen is wider).
    const x0 = Math.max(0, -tx / zoom)
    const x1 = Math.min(WORLD.w, (viewport.w - tx) / zoom)
    const y0 = Math.max(0, -ty / zoom)
    const y1 = Math.min(WORLD.h, (viewport.h - ty) / zoom)
    expect(pct(rect, 'left')).toBeCloseTo((x0 / WORLD.w) * 100, 1)
    expect(pct(rect, 'top')).toBeCloseTo((y0 / WORLD.h) * 100, 1)
    expect(pct(rect, 'width')).toBeCloseTo(((x1 - x0) / WORLD.w) * 100, 1)
    expect(pct(rect, 'height')).toBeCloseTo(((y1 - y0) / WORLD.h) * 100, 1)
  })

  it('follows the view when it pans', async () => {
    await fridge()
    zoomIn(3)
    const before = pct(visible(), 'top')

    fireEvent.keyDown(screen.getByRole('region', { name: /Whole fridge/ }), { key: 'ArrowUp' })
    fireEvent.keyDown(screen.getByRole('region', { name: /Whole fridge/ }), { key: 'ArrowUp' })

    expect(pct(visible(), 'top')).toBeLessThan(before)
  })

  it('pans the fridge to where it is pressed, and follows a drag', async () => {
    await fridge()
    zoomIn(2)
    const state = () => useFridgeView.getState()
    // Centred on the pressed point, but the world never leaves the viewport.
    const expectedTy = (fy: number) =>
      Math.min(0, Math.max(state().viewport.h - WORLD.h * state().zoom, state().viewport.h / 2 - fy * WORLD.h * state().zoom))

    fireEvent.pointerDown(minimap(), { pointerId: 1, button: 0, clientX: 52, clientY: 135 })
    expect(state().ty).toBeCloseTo(expectedTy(0.9), 3)
    fireEvent.pointerMove(minimap(), { pointerId: 1, clientX: 52, clientY: 15 })
    expect(state().ty).toBeCloseTo(expectedTy(0.1), 3)
    fireEvent.pointerUp(minimap(), { pointerId: 1, clientX: 52, clientY: 15 })
    fireEvent.pointerMove(minimap(), { pointerId: 1, clientX: 52, clientY: 135 })

    expect(state().ty).toBeCloseTo(expectedTy(0.1), 3)
  })

  it('pans with the arrow keys on the rectangle, further with Shift', async () => {
    await fridge()
    zoomIn(3)
    const start = useFridgeView.getState().ty

    fireEvent.keyDown(visible(), { key: 'ArrowDown' })
    const one = useFridgeView.getState().ty
    fireEvent.keyDown(visible(), { key: 'ArrowDown', shiftKey: true })
    const two = useFridgeView.getState().ty

    expect(one).toBeLessThan(start)
    expect(start - one).toBeLessThan(one - two)
    fireEvent.keyDown(visible(), { key: 'ArrowUp' })
    expect(useFridgeView.getState().ty).toBeGreaterThan(two)
  })

  it('can be reached with the keyboard and says what it is for', async () => {
    await fridge()
    zoomIn(2)

    expect(visible().getAttribute('tabindex')).toBe('0')
    expect(visible().getAttribute('aria-label')).toContain('Arrow keys')
    fireEvent.click(screen.getByRole('button', { name: 'Español' }))
    expect(screen.getByRole('group', { name: 'Minimapa' })).toBeTruthy()
  })
})
