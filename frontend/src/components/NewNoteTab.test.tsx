import { render, screen } from '@testing-library/react'
import { Pencil } from 'pixelarticons/react/Pencil.js'
import { describe, expect, it } from 'vitest'

import App from '../App'
import { mockApi } from '../test/fixtures'

/** The outline path the pixelarticons `pencil` icon draws. */
function pencilOutline() {
  const { container } = render(<Pencil />)
  return container.querySelector('path')!.getAttribute('d')!
}

describe('the "New note" tab pencil (S28)', () => {
  it('draws the pixelarticons pencil, over a warm two-tone body so its shape reads', () => {
    mockApi({})
    const outline = pencilOutline()
    render(<App />)

    const icon = screen.getByRole('button', { name: 'New note' }).querySelector('svg')!

    expect(icon.getAttribute('viewBox')).toBe('0 0 24 24')
    expect(icon.getAttribute('aria-hidden')).toBe('true')
    // The library's own outline path, unchanged.
    expect(icon.querySelector(`path[d="${outline}"]`)).not.toBeNull()
    // Behind it, filled cells in the warm paper palette: eraser, body and wood.
    const fills = [...icon.querySelectorAll('path[fill]')].map((p) => p.getAttribute('fill'))
    expect(fills.filter((f) => f !== 'currentColor')).toEqual(['#ff7f9f', '#ffd23f', '#f0d3a6'])
  })

  it('keeps the outline dark and the icon pixel-aligned', () => {
    mockApi({})
    render(<App />)

    const icon = screen.getByRole('button', { name: 'New note' }).querySelector('svg')!

    expect(icon.getAttribute('shape-rendering')).toBe('crispEdges')
    expect(icon.querySelector('svg')?.getAttribute('fill')).toBe('#2b1d00')
  })
})
