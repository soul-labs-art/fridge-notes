import { render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'

import i18n from '../i18n'
import { ZoomControls } from './ZoomControls'

describe('the fit control of the zoom controls (S20)', () => {
  it.each([
    ['en', 'Fit the whole fridge', 'Fit'],
    ['es', 'Ajustar: la heladera completa', 'Ajustar'],
  ] as const)('is named and labelled in %s', async (lang, name, label) => {
    await i18n.changeLanguage(lang)
    render(<I18nextProvider i18n={i18n}><ZoomControls /></I18nextProvider>)

    const fit = screen.getByRole('button', { name })
    expect(fit.textContent).toBe(label)
    expect(fit.getAttribute('data-tip')).toBe(name)
    expect(screen.queryByText('Ver todo')).toBeNull()
  })
})
