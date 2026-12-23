import { useTranslation } from 'react-i18next'

import { useComposer } from '../../store/composer'

/** Tells screen readers the note landed on the fridge; the panel that held the focus is already gone. */
export function PinStatus() {
  const { t } = useTranslation()
  const pinned = useComposer((s) => s.pinned)
  return (
    <div role="status" className="vh">
      {pinned ? t('composer.pinned') : ''}
    </div>
  )
}
