import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import i18n from '../i18n'
import { AppErrorBoundary } from './AppErrorBoundary'

function Broken(): never {
  throw new Error('boom')
}

function crash() {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  return render(
    <AppErrorBoundary>
      <Broken />
    </AppErrorBoundary>,
  )
}

describe('AppErrorBoundary (S26)', () => {
  it('shows its children while nothing fails', () => {
    render(<AppErrorBoundary><p>la heladera</p></AppErrorBoundary>)

    expect(screen.getByText('la heladera')).toBeTruthy()
    expect(document.querySelector('.errscreen')).toBeNull()
  })

  it.each([['en'], ['es']])('keeps the message, the heading and the reload button in %s', async (language) => {
    await i18n.changeLanguage(language)
    crash()

    expect(screen.getByRole('heading', { level: 1, name: 'fridge-notes' })).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toBe(i18n.t('errors.app_failed'))
    expect(screen.getByRole('button', { name: i18n.t('errors.reload_page') })).toBeTruthy()
    expect(document.querySelector('.errscreen')?.getAttribute('lang')).toBe(language)
  })

  it('reloads the page from the button', () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    crash()

    fireEvent.click(screen.getByRole('button', { name: 'Reload page' }))

    expect(reload).toHaveBeenCalledOnce()
  })

  it('uses the shared collage panel centred over the kitchen backdrop, not the plain grey window', () => {
    const { container } = crash()

    const screen_ = container.querySelector('.errscreen')!
    expect(screen_.querySelector(':scope > .stage__bg')).toBeTruthy()
    expect(screen_.querySelector(':scope > .errscreen__world .fridge')).toBeTruthy()
    const panel = within(screen_.querySelector('main.errscreen__main') as HTMLElement)
    expect(panel.getByRole('alert').closest('.cut.errpanel .window.collage-window')).toBeTruthy()
    expect(container.querySelector('main.about')).toBeNull()
  })
})
