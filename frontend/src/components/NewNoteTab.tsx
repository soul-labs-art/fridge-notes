import { useTranslation } from 'react-i18next'

import { PencilIcon } from './pixelIcons'

/** The "new note" paper tab on the right. Its composer is T7's, so the frame stays inert until then. */
export function NewNoteTab() {
  const { t } = useTranslation()
  return (
    <button type="button" className="cmptab" disabled>
      <PencilIcon className="cmptab__icon" />
      <span>{t('newNote')}</span>
    </button>
  )
}
