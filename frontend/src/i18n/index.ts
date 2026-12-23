import i18next, { type i18n } from 'i18next'

import { ApiError } from '../api/client'
import en from './locales/en'
import es from './locales/es'

export type Language = 'es' | 'en'

/** Spanish for any es-* browser language; English for everything else. */
export function detectLanguage(browserLanguage: string | undefined): Language {
  return browserLanguage?.toLowerCase().startsWith('es') ? 'es' : 'en'
}

export function createI18n(lng: Language): i18n {
  const instance = i18next.createInstance()
  void instance.init({
    lng,
    fallbackLng: 'en',
    resources: { es: { translation: es }, en: { translation: en } },
    interpolation: { escapeValue: false },
    initAsync: false,
  })
  return instance
}

/** Translated message for an API or client error; unknown codes fall back to the generic one. */
export function errorMessage(t: i18n['t'], error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'rate_limited' && error.retryAfter !== undefined) {
      return t('errors.rate_limited_in', { seconds: Math.ceil(error.retryAfter) })
    }
    // Only the parts of a note a visitor can act on get their own message; any other field keeps the generic one.
    // texts[1].body and texts both mean "the text".
    const field = error.field?.split(/[.[]/)[0]
    const part = field === 'texts' ? 'text' : field
    if (error.code === 'invalid_note' && (part === 'text' || part === 'drawing' || part === 'stickers' || part === 'at')) {
      return t(`errors.invalid_note_field.${part}`)
    }
    const key = `errors.${error.code}`
    return t(key, { defaultValue: t('errors.unknown') })
  }
  return t('errors.unknown')
}

const sharedLanguage = new URLSearchParams(globalThis.location?.search).get('lang')
export default createI18n(sharedLanguage === 'es' || sharedLanguage === 'en'
  ? sharedLanguage
  : detectLanguage(globalThis.navigator?.language))
