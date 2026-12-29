/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { ErrorPanel } from './ErrorPanel'

const css = () => readFileSync('src/styles/collage.css', 'utf8')
const rule = (selector: string) => new RegExp(`${selector.replace(/[.]/g, '\\.')}\\s*{([^}]*)}`).exec(css())?.[1] ?? ''

describe('ErrorPanel (S26)', () => {
  it('is one paper cut-out with the Win98 window of About and the editor, holding the message and the actions', () => {
    const { container } = render(
      <ErrorPanel lang="es" message="Algo se rompió">
        <button type="button">Volver</button>
      </ErrorPanel>,
    )

    const screen_ = container.querySelector('.errscreen')!
    expect(screen_.getAttribute('lang')).toBe('es')
    const cut = screen_.querySelector('main > .cut.errpanel')!
    expect(cut.querySelectorAll(':scope > .cut__tape')).toHaveLength(2)
    expect(cut.querySelector(':scope > .cut__paper')).toBeTruthy()
    const window_ = cut.querySelector('.window.collage-window')!
    expect(within(window_.querySelector('.title-bar') as HTMLElement).getByRole('heading', { level: 1, name: 'fridge-notes' })).toBeTruthy()
    expect(within(window_.querySelector('.window-body') as HTMLElement).getByRole('alert').textContent).toBe('Algo se rompió')
    expect(screen.getByRole('button', { name: 'Volver' })).toBeTruthy()
  })

  it('sits over the blurred kitchen and the fridge, never over a flat colour', () => {
    const { container } = render(<ErrorPanel message="x" />)

    const backdrop = container.querySelector('.errscreen')!
    expect(backdrop.querySelector(':scope > .stage__bg')?.getAttribute('aria-hidden')).toBe('true')
    expect(backdrop.querySelector(':scope > .errscreen__world[aria-hidden="true"] .fridge__top')).toBeTruthy()
    expect(css()).toMatch(/\.stage__bg {[^}]*url\(\/collage\/kitchen-blur3-v2\.webp\)/)
  })

  it('centres the panel on both axes and fills the window', () => {
    expect(rule('.errscreen')).toMatch(/position: fixed;\s*inset: 0/)
    expect(rule('.errscreen__main')).toMatch(/display: grid/)
    expect(rule('.errscreen__main')).toMatch(/place-items: center/)
    expect(rule('.errpanel')).toMatch(/position: relative/)
  })
})
