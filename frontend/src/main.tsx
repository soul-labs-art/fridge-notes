import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'

import '98.css'
// Latin subsets only: notes are written in Spanish and English.
import '@fontsource/caveat/latin-400.css'
import '@fontsource/caveat/latin-ext-400.css'
import '@fontsource/gaegu/latin-400.css'
import '@fontsource/patrick-hand/latin-400.css'
import '@fontsource/patrick-hand/latin-ext-400.css'
import '@fontsource/reenie-beanie/latin-400.css'
import '@fontsource/shadows-into-light/latin-400.css'
import '@fontsource/shadows-into-light/latin-ext-400.css'
import './styles/tokens.css'
import './styles/collage-shapes.css'
import './styles/base.css'
import './styles/collage.css'
import './styles/chrome.css'
import './styles/composer.css'
import './styles/realtime.css'
import './styles/travel.css'
import './styles/share.css'
import './styles/compact.css'
import './styles/tooltip.css'
import { AppErrorBoundary } from './components/AppErrorBoundary'

const loadPage = () => location.pathname === '/_render/share'
  ? import('./features/share/RenderShare')
  : import('./App')

function mount() {
  // The renderer needs the card and its assets, without loading the editor or opening a socket.
  const Page = lazy(loadPage)
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppErrorBoundary>
        <Suspense fallback={null}><Page /></Suspense>
      </AppErrorBoundary>
    </StrictMode>,
  )
}

mount()
