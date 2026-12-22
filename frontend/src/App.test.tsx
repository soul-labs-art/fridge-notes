import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'

import App from './App'

it('renders the project name', () => {
  render(<App />)

  expect(screen.getByText('fridge-notes')).toBeTruthy()
})
