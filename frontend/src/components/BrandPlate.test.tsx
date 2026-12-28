import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'

import { fridgeKey } from '../api/queries'
import i18n from '../i18n'
import { useTimeTravel } from '../store/timeTravel'
import { fridge, HOURS, makeNote, mockApi, notesBody } from '../test/fixtures'
import { BrandPlate } from './BrandPlate'

function renderPlate() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}><BrandPlate /></QueryClientProvider>
    </I18nextProvider>,
  )
  return client
}

function expectSlots(filled: number, empty: number) {
  const grid = screen.getByRole('banner').querySelector('.capacity__grid')
  expect(grid?.getAttribute('aria-hidden')).toBe('true')
  expect(grid?.querySelectorAll('.capacity__slot--filled')).toHaveLength(filled)
  expect(grid?.querySelectorAll('.capacity__slot:not(.capacity__slot--filled)')).toHaveLength(empty)
}

function expectUnknown() {
  expect(screen.getByText('Room for — more notes')).toBeTruthy()
  expect(screen.getByRole('banner').querySelector('.capacity__grid')).toBeNull()
}

describe('capacity plate (S9)', () => {
  it('shows no guessed occupancy while loading, then renders exactly the default 150 slots', async () => {
    mockApi({})
    renderPlate()

    expectUnknown()
    expect(await screen.findByText('Room for 148 more notes')).toBeTruthy()
    expectSlots(2, 148)
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('shows 13 filled and 137 empty slots from the live fridge count, not the live note list length', async () => {
    mockApi({ fridge: { body: { ...fridge, visible_count: 13 } } })
    renderPlate()

    expect(await screen.findByText('Room for 137 more notes')).toBeTruthy()
    expectSlots(13, 137)
  })

  it('uses the API capacity and updates the slots and caption together as the live count changes', async () => {
    const body = { ...fridge, capacity: 3, visible_count: 0 }
    mockApi({ fridge: { body } })
    const client = renderPlate()

    expect(await screen.findByText('Room for 3 more notes')).toBeTruthy()
    expectSlots(0, 3)

    body.visible_count = 3
    await act(() => client.invalidateQueries({ queryKey: fridgeKey }))
    expect(await screen.findByText('The fridge is full')).toBeTruthy()
    expectSlots(3, 0)

    body.visible_count = 2
    await act(() => client.invalidateQueries({ queryKey: fridgeKey }))
    expect(await screen.findByText('Room for 1 more note')).toBeTruthy()
    expectSlots(2, 1)
  })

  it('waits for the historical list before showing its count, then returns to the live count', async () => {
    const at = '2026-12-21T12:00:00.000Z'
    const past = [makeNote('a', 25 * HOURS), makeNote('b', 26 * HOURS), makeNote('c', 27 * HOURS)]
    let finishPast!: () => void
    const waiting = new Promise<void>((resolve) => { finishPast = resolve })
    mockApi({
      fridge: { body: { ...fridge, visible_count: 13 } },
      notesAt: async () => {
        await waiting
        return { body: { ...notesBody(past), at } }
      },
    })
    renderPlate()
    expect(await screen.findByText('Room for 137 more notes')).toBeTruthy()

    act(() => useTimeTravel.getState().setAt(at))
    expectUnknown()
    finishPast()
    expect(await screen.findByText('Room for 147 more notes')).toBeTruthy()
    expectSlots(3, 147)

    act(() => useTimeTravel.getState().backToToday())
    expect(await screen.findByText('Room for 137 more notes')).toBeTruthy()
    expectSlots(13, 137)
  })

  it.each([
    [13, 'Espacio para 137 notas más'],
    [149, 'Espacio para 1 nota más'],
    [150, 'La heladera está llena'],
  ] as const)('uses the Spanish caption for %i occupied slots', async (visible_count, caption) => {
    await i18n.changeLanguage('es')
    mockApi({ fridge: { body: { ...fridge, visible_count } } })
    renderPlate()

    expect(await screen.findByText(caption)).toBeTruthy()
    expectSlots(visible_count, 150 - visible_count)
  })

  it('keeps an unknown count visibly unknown in Spanish', async () => {
    await i18n.changeLanguage('es')
    mockApi({})
    renderPlate()

    expect(screen.getByText('Espacio para — notas más')).toBeTruthy()
    expect(screen.getByRole('banner').querySelector('.capacity__grid')).toBeNull()
  })
})
