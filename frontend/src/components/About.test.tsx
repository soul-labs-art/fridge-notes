import { fireEvent, render, screen, within } from '@testing-library/react'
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

describe('the credits list the fridge magnets (S11)', () => {
  const credit = (label: string) =>
    screen.getByText((_, element) => element?.tagName === 'LI' && element.textContent?.startsWith(label) === true)

  it.each([
    ['en', 'Sun and crab fridge magnets (cropped and cut out)', 'Alphabet fridge magnet (cropped and cut out)', 'Public domain'],
    ['es', 'Imanes de heladera de sol y cangrejo (recortados)', 'Imán de heladera con letra (recortado)', 'Dominio público'],
  ] as const)('names each photo, its author and its licence in %s', async (lang, souvenir, letter, publicDomain) => {
    mockApi({})
    history.replaceState(null, '', '/about')
    await i18n.changeLanguage(lang)
    render(<App />)

    const sunAndCrab = credit(souvenir)
    expect(within(sunAndCrab).getByRole('link', { name: 'Rumensz' }).getAttribute('href'))
      .toBe('https://commons.wikimedia.org/wiki/File:Refrigerator_magnets_1.JPG')
    expect(within(sunAndCrab).getByRole('link', { name: publicDomain }).getAttribute('href'))
      .toBe('https://commons.wikimedia.org/wiki/Template:PD-self')

    const alphabet = credit(letter)
    expect(within(alphabet).getByRole('link', { name: 'lylamerle' }).getAttribute('href'))
      .toBe('https://commons.wikimedia.org/wiki/File:Magnetic_letters_scattered_on_a_refrigerator_door.jpg')
    expect(within(alphabet).getByRole('link', { name: 'CC BY 2.0' }).getAttribute('href'))
      .toBe('https://creativecommons.org/licenses/by/2.0/')
  })

  it('keeps the kraft paper credit while the stage and the share card still print it', () => {
    mockApi({})
    history.replaceState(null, '', '/about')
    render(<App />)

    expect(screen.getByText(/Kraft paper · Heather Green/)).toBeTruthy()
  })
})
