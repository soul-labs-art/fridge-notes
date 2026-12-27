import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import App from '../App'
import { mockApi } from '../test/fixtures'
import { lastSocket } from '../test/mockSocket'

describe('the taskbar clock says memories live there', () => {
  it.each([
    ['en', 'English', 'Memories · travel to another day', 'Memories', 'Memories · Date/Time Properties'],
    ['es', 'Español', 'Recuerdos · viajar a otro día', 'Recuerdos', 'Recuerdos · Propiedades de Fecha y hora'],
  ] as const)('names, shows and opens it in %s', (_lang, toggle, tip, label, title) => {
    mockApi({})
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: toggle }))

    const button = screen.getByRole('button', { name: new RegExp(tip) })
    expect(within(button).getByText(label)).toBeTruthy()
    expect(button.getAttribute('data-tip')).toBe(tip)
    expect(button.getAttribute('aria-haspopup')).toBe('dialog')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(within(button).getByText(/^\d{2}:\d{2}/)).toBeTruthy()

    fireEvent.click(button)

    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('dialog', { name: title })).toBeTruthy()
  })
})

describe('the presence indicator fits a phone', () => {
  it('keeps the full sentence as its name and adds the bare number for narrow screens', () => {
    mockApi({})
    render(<App />)
    act(() => lastSocket().open())

    act(() => lastSocket().receive({ type: 'presence', count: 3 }))

    const presence = screen.getByText('3 people in the kitchen').closest('.presence') as HTMLElement
    expect(presence.getAttribute('role')).toBe('status')
    expect(presence.getAttribute('data-tip')).toBe('Visitors connected right now')
    const number = within(presence).getByText('3')
    expect(number.getAttribute('aria-hidden')).toBe('true')
  })

  it('shows a dash for the number before the server says', () => {
    mockApi({})
    render(<App />)

    const presence = screen.getByText('— people in the kitchen').closest('.presence') as HTMLElement
    expect(within(presence).getByText('—').getAttribute('aria-hidden')).toBe('true')
  })
})
