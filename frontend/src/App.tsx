import { QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { I18nextProvider, useTranslation } from 'react-i18next'

import { createQueryClient } from './api/queries'
import { FridgePage } from './features/fridge/FridgePage'
import i18n from './i18n'

/** Keeps <html lang> in step with the UI language (screen readers pick the voice from it). */
function DocumentLanguage() {
  const { i18n: current } = useTranslation()
  useEffect(() => {
    document.documentElement.lang = current.language
  }, [current.language])
  return null
}

export default function App() {
  const [queryClient] = useState(createQueryClient)
  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <DocumentLanguage />
        <FridgePage />
      </QueryClientProvider>
    </I18nextProvider>
  )
}
