import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { useComposer } from '../store/composer'
import { useTimeTravel } from '../store/timeTravel'
import { PencilIcon } from './pixelIcons'
import { CollageTape } from './Cutout'

/** The "new note" paper tab on the right: it opens the composer, which hides the tab until it is minimized (L24, L25). */
export function NewNoteTab() {
  const { t } = useTranslation()
  const phase = useComposer((s) => s.phase)
  const focusTab = useComposer((s) => s.focusTab)
  const tab = useRef<HTMLButtonElement>(null)
  // Nothing can be pinned on a memory (S17): the tab stays, but is dead.
  const memory = useTimeTravel((s) => s.at !== null)

  // After minimizing or pinning, the keyboard user lands back on the tab they opened the panel from.
  useEffect(() => {
    if (!focusTab || !tab.current) return
    tab.current.focus()
    useComposer.getState().tabFocused()
  }, [focusTab, phase])

  if (phase !== 'closed') return null
  return (
    <button
      ref={tab}
      type="button"
      className="cmptab"
      aria-expanded="false"
      aria-controls="composer"
      disabled={memory}
      title={memory ? t('travel.noPin') : undefined}
      onClick={() => useComposer.getState().open()}
    >
      <PencilIcon className="cmptab__icon" />
      <span>{t('newNote')}</span>
      <CollageTape side="b" />
    </button>
  )
}
