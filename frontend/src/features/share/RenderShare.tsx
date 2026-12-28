import { QueryClientProvider } from '@tanstack/react-query'
import { useState } from 'react'
import { I18nextProvider } from 'react-i18next'

import { createQueryClient } from '../../api/queries'
import i18n from '../../i18n'
import { PaperClips } from '../fridge/PaperClips'
import { ShareCard } from './ShareCard'

export default function RenderShare() {
  const [queryClient] = useState(createQueryClient)
  const params = new URLSearchParams(location.search)
  const note = params.get('note')
  const at = params.get('at')
  const format = params.get('format')
  const target = note ? { note } : at ? { at } : null
  if (!target) return null

  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <PaperClips />
        <div className="share-render">
          <ShareCard target={target} slug={params.get('slug') ?? 'global'}
            format={format === 'story' || format === 'square' || format === 'wide' ? format : undefined} render />
        </div>
      </QueryClientProvider>
    </I18nextProvider>
  )
}
