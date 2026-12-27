import { Trash } from 'pixelarticons/react/Trash.js'
import type { RefObject } from 'react'
import { useTranslation } from 'react-i18next'

import { useWithdraw } from '../../store/withdraw'

/** The one control a visitor sees on a note they pinned, once it is revealed: a red pixel trash can, no text (L22). */
export function WithdrawAction({ id, note }: { id: string; note: RefObject<HTMLElement | null> }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      className="note__act note__act--withdraw"
      aria-label={t('withdraw.open')}
      data-tip={t('withdraw.open')}
      onClick={(event) => useWithdraw.getState().ask(id, note.current ?? event.currentTarget)}
    >
      <Trash width={16} height={16} aria-hidden="true" focusable={false} />
    </button>
  )
}
