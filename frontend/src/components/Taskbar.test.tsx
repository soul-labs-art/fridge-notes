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

    const presence = screen.getByRole('button', { name: '3 people in the kitchen' })
    expect(presence.getAttribute('data-tip')).toBe('See who’s in the kitchen')
    expect(presence.getAttribute('aria-expanded')).toBe('false')
    const number = within(presence).getByText('3')
    expect(number.getAttribute('aria-hidden')).toBe('true')
  })

  it('shows a dash for the number before the server says', () => {
    mockApi({})
    render(<App />)

    const presence = screen.getByText('— people in the kitchen').closest('.presence') as HTMLElement
    expect(within(presence).getByText('—').getAttribute('aria-hidden')).toBe('true')
  })

  it('expands to show the current visitor, then the other visitors, with their cursor colors', () => {
    mockApi({})
    render(<App />)
    act(() => {
      lastSocket().open()
      lastSocket().receive({ type: 'presence', count: 1, you: 'you', members: ['you'] })
    })

    const presence = screen.getByRole('button', { name: '1 person in the kitchen' })
    fireEvent.click(presence)
    const panel = screen.getByRole('region', { name: 'Kitchen visitors' })
    expect(presence.getAttribute('aria-expanded')).toBe('true')
    expect(within(panel).getByText('(you)')).toBeTruthy()
    expect(within(panel).getAllByRole('listitem')).toHaveLength(1)

    act(() => lastSocket().receive({ type: 'presence', count: 2, you: 'you', members: ['peer', 'you'] }))
    const people = within(panel).getAllByRole('listitem')
    expect(people).toHaveLength(2)
    expect(people.map((person) => person.querySelector('.cursor-icon')?.getAttribute('style')))
      .toEqual([expect.stringContaining('--hue:'), expect.stringContaining('--hue:')])

    fireEvent.keyDown(presence, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Kitchen visitors' })).toBeNull()
    expect(document.activeElement).toBe(presence)
  })
})
