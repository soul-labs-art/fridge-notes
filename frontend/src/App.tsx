import { QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { I18nextProvider, useTranslation } from 'react-i18next'

import { createQueryClient } from './api/queries'
import { About } from './components/About'
import { TooltipLayer } from './components/Tooltip'
import { FridgePage } from './features/fridge/FridgePage'
import { PaperClips } from './features/fridge/PaperClips'
import { ShareCard } from './features/share/ShareCard'
import { ShareDialog } from './features/share/ShareDialog'
import i18n from './i18n'
import { useTimeTravel } from './store/timeTravel'
import { applyUiScale } from './ui/scale'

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
  // A link with ?at= opens on that past view: read it before anything fetches.
  useState(() => useTimeTravel.getState().hydrate(location.search))
  const noteLink = /^\/n\/([a-f\d-]{36})\/?$/i.exec(location.pathname)?.[1]
  const render = location.pathname === '/_render/share'
  const params = new URLSearchParams(location.search)
  const note = noteLink ?? (render ? params.get('note') : null)
  const at = render ? params.get('at') : null
  const format = params.get('format')
  const target = note ? { note } : at ? { at } : null
  // The app shows at its default scale (S29) before anything measures it; a share card is a picture of fixed
  // proportions, not app UI, and keeps its own size.
  useState(() => {
    if (!target) applyUiScale()
  })
  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <DocumentLanguage />
        <PaperClips />
        <TooltipLayer />
        {location.pathname === '/about' ? <About /> : target ? (
          <ShareCard
            target={target}
            format={format === 'story' || format === 'square' || format === 'wide' ? format : undefined}
            slug={render ? params.get('slug') ?? 'global' : 'global'}
            render={render}
            publicHost={render ? params.get('publicHost') ?? undefined : undefined}
          />
        ) : (
          <>
            <FridgePage />
            <ShareDialog />
          </>
        )}
      </QueryClientProvider>
    </I18nextProvider>
  )
}
