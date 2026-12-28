import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { describe, expect, it } from 'vitest'

import i18n from '../i18n'
import { useTimeTravel } from '../store/timeTravel'
import { mockApi } from '../test/fixtures'
import { VisitorsWindow } from './VisitorsWindow'

function renderWindow() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={client}><VisitorsWindow /></QueryClientProvider>
    </I18nextProvider>,
  )
}

describe('visitors window', () => {
  it('carries the bench stamp, named by the phrase, live and in a memory alike', async () => {
    await i18n.changeLanguage('en')
    mockApi({ visitors: (at) => ({ body: { date: '2025-12-24', count: at ? 0 : 15 } }) })
    renderWindow()
    expect(await screen.findByRole('img', { name: 'Total visits: 15' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Made with love from an internet bench' })).toBeTruthy()
    expect(screen.getByText('total')).toBeTruthy()

    act(() => useTimeTravel.setState({ at: '2025-12-24T12:00:00Z' }))
    expect(await screen.findByRole('img', { name: /^Visits through .*: 0$/ })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Made with love from an internet bench' })).toBeTruthy()
    expect(screen.getByText(/^through /)).toBeTruthy()
    act(() => useTimeTravel.setState({ at: null }))
  })
})
