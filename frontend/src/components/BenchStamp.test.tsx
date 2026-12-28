import { render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'

import i18n from '../i18n'
import { BenchStamp } from './BenchStamp'

describe('bench stamp', () => {
  it('is one image named by the full phrase, kept as real text; the ring text and artwork are decorative', async () => {
    await i18n.changeLanguage('en')
    render(<I18nextProvider i18n={i18n}><BenchStamp /></I18nextProvider>)

    const stamp = screen.getByRole('img', { name: 'Made with love from an internet bench' })
    expect(stamp.querySelector('textPath')?.textContent).toBe('\u00A0MADE WITH LOVE · FROM AN INTERNET BENCH ·')
    expect(stamp.querySelector('textPath')?.closest('[aria-hidden="true"]')).not.toBeNull()
    expect(screen.getByText('Made with love from an internet bench').tagName).toBe('title')
  })

  it('speaks Spanish with the same shape', async () => {
    await i18n.changeLanguage('es')
    render(<I18nextProvider i18n={i18n}><BenchStamp className="x" /></I18nextProvider>)

    const stamp = screen.getByRole('img', { name: 'Hecho con amor desde un banco del internet' })
    expect(stamp.getAttribute('class')).toContain('x')
    expect(stamp.querySelector('textPath')?.textContent).toBe('\u00A0HECHO CON AMOR · DESDE UN BANCO DEL INTERNET ·')
    await i18n.changeLanguage('en')
  })

  it('gives each stamp its own filter id so several can share a page', async () => {
    render(<I18nextProvider i18n={i18n}><BenchStamp /><BenchStamp /></I18nextProvider>)
    const ids = [...document.querySelectorAll('filter')].map((f) => f.id)
    expect(ids).toHaveLength(4)
    expect(new Set(ids).size).toBe(4)
  })
})
