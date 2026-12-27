import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import App from '../App'
import i18n from '../i18n'
import { mockApi } from '../test/fixtures'

describe('"About this fridge"', () => {
  it.each([
    ['en', 'English', 'About this fridge'],
    ['es', 'Español', 'Sobre esta heladera'],
  ] as const)('names the footer link and the page heading the same in %s', async (lang, toggle, label) => {
    mockApi({})
    const view = render(<App />)
    fireEvent.click(screen.getByRole('button', { name: toggle }))

    const link = screen.getByRole('link', { name: label })
    expect(link.getAttribute('href')).toMatch(/^\/about/)
    expect(screen.queryByText(/About and credits|Sobre la heladera y créditos/)).toBeNull()
    view.unmount()

    history.replaceState(null, '', '/about')
    await i18n.changeLanguage(lang)
    render(<App />)
    expect(screen.getByRole('heading', { level: 1, name: label })).toBeTruthy()
  })
})
