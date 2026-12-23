import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

import i18n from '../i18n'
import { useComposer } from '../store/composer'
import { NOW } from './fixtures'

// jsdom has no layout: give every element the 1000x800 viewport the fridge fits into.
const size = { configurable: true, get: () => 0 }
beforeEach(async () => {
  // The composer store outlives a render: every test starts with a closed, empty composer.
  useComposer.setState(useComposer.getInitialState(), true)
  await i18n.changeLanguage('en')
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { ...size, get: () => 1000 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { ...size, get: () => 800 })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
