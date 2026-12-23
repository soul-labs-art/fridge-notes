import { describe, expect, it } from 'vitest'

import { createI18n, detectLanguage } from './index'
import en from './locales/en'
import es from './locales/es'

const ERROR_CODES = [
  'invalid_note',
  'fridge_not_found',
  'note_not_found',
  'rate_limited',
  'text_rejected',
  'past_view_read_only',
  'payload_too_large',
] as const

function keys(tree: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'object' && value !== null
      ? keys(value as Record<string, unknown>, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  )
}

describe('i18n', () => {
  it.each(['es', 'en'] as const)('translates every API error code in %s', async (lang) => {
    const i18n = await createI18n(lang)

    for (const code of [...ERROR_CODES, 'network', 'unknown']) {
      const message = i18n.t(`errors.${code}`)
      expect(message, code).not.toBe(`errors.${code}`)
      expect(message.length, code).toBeGreaterThan(3)
    }
  })

  it('has the same keys in Spanish and English', () => {
    expect(keys(es).sort()).toEqual(keys(en).sort())
  })

  it('detects Spanish from the browser language and defaults to English', () => {
    expect(detectLanguage('es-AR')).toBe('es')
    expect(detectLanguage('es')).toBe('es')
    expect(detectLanguage('en-US')).toBe('en')
    expect(detectLanguage('pt-BR')).toBe('en')
    expect(detectLanguage(undefined)).toBe('en')
  })
})
