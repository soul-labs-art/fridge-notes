import './polyfills'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

import i18n from '../i18n'
import { useComposer } from '../store/composer'
import { useRealtime } from '../store/realtime'
import { useReport } from '../store/report'
import { useTimeTravel } from '../store/timeTravel'
import { NOW } from './fixtures'
import { installMockSocket } from './mockSocket'

// jsdom has no layout: give every element the 1000x800 viewport the fridge fits into.
const size = { configurable: true, get: () => 0 }
beforeEach(async () => {
  // The composer store outlives a render: every test starts with a closed, empty composer.
  useComposer.setState(useComposer.getInitialState(), true)
  useRealtime.setState(useRealtime.getInitialState(), true)
  useReport.setState(useReport.getInitialState(), true)
  useTimeTravel.setState(useTimeTravel.getInitialState(), true)
  // A past view lives in the address; every test starts at the plain page.
  history.replaceState(null, '', '/')
  await i18n.changeLanguage('en')
  // No test reaches a real server: the app's live connection is a mock the test drives.
  installMockSocket()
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
