import { QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useState } from 'react'
import { I18nextProvider, useTranslation } from 'react-i18next'

import { createQueryClient } from './api/queries'
import { TooltipLayer } from './components/Tooltip'
import { FridgePage } from './features/fridge/FridgePage'
import { PaperClips } from './features/fridge/PaperClips'
import { ShareDialog } from './features/share/ShareDialog'
import i18n from './i18n'
import { useTimeTravel } from './store/timeTravel'
import { applyUiScale } from './ui/scale'

// The share card and the renderer page are off the first load: they come in their own chunks, when used.
const RenderShare = lazy(() => import('./features/share/RenderShare'))
const ShareCard = lazy(() => import('./features/share/ShareCard').then((module) => ({ default: module.ShareCard })))

/** Keeps <html lang> in step with the UI language (screen readers pick the voice from it). */
function DocumentLanguage() {
  const { i18n: current } = useTranslation()
  useEffect(() => {
    document.documentElement.lang = current.language
  }, [current.language])
  return null
}

export default function App() {
  return location.pathname === '/_render/share' ? <Suspense fallback={null}><RenderShare /></Suspense> : <FridgeApp />
}

function FridgeApp() {
  const [queryClient] = useState(createQueryClient)
  // A link with ?at= opens on that past view: read it before anything fetches.
  useState(() => useTimeTravel.getState().hydrate(location.search))
  const note = /^\/n\/([^/]+)\/?$/.exec(location.pathname)?.[1]
  const params = new URLSearchParams(location.search)
  const format = params.get('format')
  // The app shows at its default scale (S29) before anything measures it; a share card is a picture of fixed
  // proportions, not app UI, and keeps its own size.
  useState(() => {
    if (!note) applyUiScale()
  })
  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <DocumentLanguage />
        <PaperClips />
        <TooltipLayer />
        {note ? (
          <Suspense fallback={null}>
            <ShareCard
              target={{ note }}
              format={format === 'story' || format === 'square' || format === 'wide' ? format : undefined}
            />
          </Suspense>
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
