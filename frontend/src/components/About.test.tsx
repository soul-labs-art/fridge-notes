import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import App from '../App'
import i18n from '../i18n'
import { mockApi } from '../test/fixtures'

beforeEach(() => {
  mockApi({})
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) { this.setAttribute('open', '') },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) { this.removeAttribute('open') },
    },
  })
})

describe('the fridge credits modal', () => {
  it.each([
    ['English', 'About this fridge', 'View the fridge'],
    ['Español', 'Sobre esta heladera', 'Ver la heladera'],
  ])('opens in %s and returns focus without leaving the fridge', (language, label, closeLabel) => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: language }))
    const trigger = screen.getByRole('link', { name: label })
    const fridge = document.getElementById('fridge')

    fireEvent.click(trigger)
    const dialog = screen.getByRole('dialog', { name: label })
    expect(document.getElementById('fridge')).toBe(fridge)
    expect(location.pathname).toBe('/')
    const close = within(dialog.querySelector('.title-bar') as HTMLElement).getByRole('button', { name: closeLabel })
    fireEvent.click(close)

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    expect(document.getElementById('fridge')).toBe(fridge)
  })

  it('opens the same dialog from a direct link and can close it with Escape', () => {
    history.replaceState(null, '', '/about?lang=en')
    render(<App />)

    const dialog = screen.getByRole('dialog', { name: 'About this fridge' })
    expect(document.getElementById('fridge')).not.toBeNull()
    fireEvent(dialog, new Event('cancel', { cancelable: true }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(location.pathname + location.search).toBe('/?lang=en')
  })
})

describe('the about page is a real page', () => {
  it.each([
    ['es', 'Preguntas frecuentes', ['¿Es anónimo?', '¿Necesito cuenta?', '¿Cuánto dura una nota?', '¿Qué pasa cuando la heladera se llena?', '¿Puedo borrar mi nota?'], ['Qué es fridge-notes', 'Cómo funciona', 'Communal computing: un banco en internet']],
    ['en', 'Frequently asked questions', ['Is it anonymous?', 'Do I need an account?', 'How long does a note last?', 'What happens when the fridge is full?', 'Can I delete my note?'], ['What fridge-notes is', 'How it works', 'Communal computing: a bench on the internet']],
  ] as const)('shows the sections, the questions and the Spencer Chang essay in %s', async (lang, faq, questions, sections) => {
    history.replaceState(null, '', '/about')
    await i18n.changeLanguage(lang)
    render(<App />)

    const dialog = screen.getByRole('dialog')
    for (const heading of sections) expect(within(dialog).getByRole('heading', { level: 2, name: heading })).not.toBeNull()
    expect(within(dialog).getByRole('heading', { level: 2, name: faq })).not.toBeNull()
    expect(within(dialog).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(questions)
    expect(within(dialog).getByRole('link', { name: /The Internet Has No Benches/ }).getAttribute('href'))
      .toBe('https://www.elysian.press/p/the-internet-has-no-benches')
    expect(dialog.textContent).toMatch(lang === 'es' ? /150 notas/ : /150 notes/)
  })
})

describe('the live fridge and memories', () => {
  it.each([
    ['es', 'Cada nota cae de la puerta en vivo a los siete días. Los recuerdos de momentos anteriores son de solo lectura.', 'Nada se archiva para siempre'],
    ['en', 'Each note falls from the live door after seven days. Memories of earlier moments are read-only.', 'Nothing is kept forever'],
  ] as const)('describes the note and memories without a retention promise in %s', async (lang, copy, unsupported) => {
    history.replaceState(null, '', '/about')
    await i18n.changeLanguage(lang)
    render(<App />)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(copy, { exact: false })).toBeTruthy()
    expect(dialog.textContent).not.toContain(unsupported)
  })
})

describe('the credits list the fridge magnets (S11)', () => {
  const credit = (label: string) =>
    screen.getByText((_, element) => element?.tagName === 'LI' && element.textContent?.startsWith(label) === true)

  it.each([
    ['en', 'Sun and fish fridge magnets (cropped and cut out)', 'Alphabet fridge magnet (cropped and cut out)', 'Public domain'],
    ['es', 'Imanes de heladera de sol y pez (recortados)', 'Imán de heladera con letra (recortado)', 'Dominio público'],
  ] as const)('names each photo, its author and its licence in %s', async (lang, souvenir, letter, publicDomain) => {
    history.replaceState(null, '', '/about')
    await i18n.changeLanguage(lang)
    render(<App />)

    const sunAndFish = credit(souvenir)
    expect(within(sunAndFish).getByRole('link', { name: 'Rumensz' }).getAttribute('href'))
      .toBe('https://commons.wikimedia.org/wiki/File:Refrigerator_magnets_1.JPG')
    expect(within(sunAndFish).getByRole('link', { name: publicDomain }).getAttribute('href'))
      .toBe('https://commons.wikimedia.org/wiki/Template:PD-self')

    const alphabet = credit(letter)
    expect(within(alphabet).getByRole('link', { name: 'lylamerle' }).getAttribute('href'))
      .toBe('https://commons.wikimedia.org/wiki/File:Magnetic_letters_scattered_on_a_refrigerator_door.jpg')
    expect(within(alphabet).getByRole('link', { name: 'CC BY 2.0' }).getAttribute('href'))
      .toBe('https://creativecommons.org/licenses/by/2.0/')
  })

  it.each([
    ['en', ['Orange note magnet (cropped and cut out)', 'Kiwi note magnet (cropped and cut out)'], 'Public domain'],
    ['es', ['Imán de naranja de las notas (recortado)', 'Imán de kiwi de las notas (recortado)'], 'Dominio público'],
  ] as const)('credits the two fruit note magnets with author, file page and licence in %s (S21)', async (lang, labels, publicDomain) => {
    history.replaceState(null, '', '/about')
    await i18n.changeLanguage(lang)
    render(<App />)

    const expected = [
      ['Paolo Neo', 'https://commons.wikimedia.org/wiki/File:Orange_sliced_on_white_background.jpg', publicDomain, 'https://commons.wikimedia.org/wiki/File:Orange_sliced_on_white_background.jpg'],
      ['Tiia Monto', 'https://commons.wikimedia.org/wiki/File:Kiwifruit_halved.jpg', 'CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/'],
    ] as const
    labels.forEach((label, i) => {
      const [author, page, licence, licenceUrl] = expected[i]
      const item = credit(label)
      expect(within(item).getByRole('link', { name: author }).getAttribute('href')).toBe(page)
      expect(within(item).getByRole('link', { name: licence }).getAttribute('href')).toBe(licenceUrl)
    })
    expect(screen.queryByText(/MichaelFrey|Ivar Leidus|Jiafei/)).toBeNull()
  })

  it('keeps the kraft paper credit while the stage and the share card still print it', () => {
    history.replaceState(null, '', '/about')
    render(<App />)

    expect(screen.getByText(/Kraft paper · Heather Green/)).toBeTruthy()
  })
})

describe('the credits list the paper textures (S5, L18)', () => {
  const credit = (label: string) =>
    screen.getByText((_, element) => element?.tagName === 'LI' && element.textContent?.startsWith(label) === true)

  it.each([
    ['en', 'Crumpled paper texture (Paper003, grey and relief maps)', 'Aged paper scan (Old paper 1, evened and cropped)', 'Public domain'],
    ['es', 'Textura de papel arrugado (Paper003, mapas gris y relieve)', 'Escaneo de papel antiguo (Old paper 1, uniformado y recortado)', 'Dominio público'],
  ] as const)('names each scan, its source and its licence in %s', async (lang, crumple, aged, publicDomain) => {
    history.replaceState(null, '', '/about')
    await i18n.changeLanguage(lang)
    render(<App />)

    const paper003 = credit(crumple)
    expect(within(paper003).getByRole('link', { name: 'ambientCG' }).getAttribute('href')).toBe('https://ambientcg.com/a/Paper003')
    expect(within(paper003).getByRole('link', { name: 'CC0 1.0' }).getAttribute('href'))
      .toBe('https://creativecommons.org/publicdomain/zero/1.0/')

    const oldPaper = credit(aged)
    expect(within(oldPaper).getByRole('link', { name: 'Old paper1.jpg' }).getAttribute('href'))
      .toBe('https://commons.wikimedia.org/wiki/File:Old_paper1.jpg')
    expect(within(oldPaper).getByRole('link', { name: publicDomain }).getAttribute('href'))
      .toBe('https://commons.wikimedia.org/wiki/Template:PD-author')
  })
})

describe('the page title follows the About dialog', () => {
  const TITLES = {
    en: { home: 'fridge-notes · anonymous notes on a shared fridge', about: 'About this fridge: anonymous notes · fridge-notes' },
    es: { home: 'fridge-notes · notas anónimas en una heladera compartida', about: 'Sobre esta heladera: notas anónimas · fridge-notes' },
  } as const
  const closeButton = (label: string) => {
    const dialog = screen.getByRole('dialog', { name: label })
    return within(dialog.querySelector('.title-bar') as HTMLElement).getAllByRole('button')[0]!
  }

  it.each(['en', 'es'] as const)('goes back to the home title after /about, opened directly, is closed (%s)', async (lang) => {
    history.replaceState(null, '', '/about')
    await i18n.changeLanguage(lang)
    document.title = 'what the server sent'
    render(<App />)
    expect(document.title).toBe(TITLES[lang].about)

    fireEvent.click(closeButton(lang === 'en' ? 'About this fridge' : 'Sobre esta heladera'))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.title).toBe(TITLES[lang].home)
  })

  it.each(['en', 'es'] as const)('sets the About title when the footer opens it and the home title when it closes (%s)', async (lang) => {
    await i18n.changeLanguage(lang)
    document.title = 'what the server sent'
    render(<App />)
    expect(document.title).toBe('what the server sent')

    fireEvent.click(screen.getByRole('link', { name: lang === 'en' ? 'About this fridge' : 'Sobre esta heladera' }))
    expect(document.title).toBe(TITLES[lang].about)

    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))
    expect(document.title).toBe(TITLES[lang].home)
  })

  it('follows the language while the dialog is open', async () => {
    history.replaceState(null, '', '/about')
    await i18n.changeLanguage('en')
    render(<App />)
    expect(document.title).toBe(TITLES.en.about)

    await act(() => i18n.changeLanguage('es'))

    expect(document.title).toBe(TITLES.es.about)
  })

  it('leaves the title alone while the dialog has not been opened', async () => {
    document.title = 'what the server sent'
    render(<App />)
    await screen.findByText(/The fridge is empty/)

    expect(document.title).toBe('what the server sent')
  })
})
