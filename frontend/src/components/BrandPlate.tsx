import { useTranslation } from 'react-i18next'

import { useFridge, useNotes } from '../api/queries'
import { useTimeTravel } from '../store/timeTravel'
import { Cutout } from './Cutout'
import { FridgeIcon } from './pixelIcons'

/** Top of the page: the name on a paper cut-out and the generic capacity count (never which note falls). */
export function BrandPlate() {
  const { t } = useTranslation()
  const { data: fridge } = useFridge()
  // In a memory the count is that day's: the notes that were on the fridge then.
  const memory = useTimeTravel((s) => s.at !== null)
  const pastNotes = useNotes().data?.notes
  const shown = memory ? pastNotes?.length : fridge?.visible_count
  const visible = shown ?? '—'
  const capacity = fridge?.capacity ?? '—'
  const filled = fridge && shown !== undefined ? Math.min(100, (shown / Math.max(1, fridge.capacity)) * 100) : 0

  return (
    <header className="top">
      <Cutout className="brandp">
        <div className="brand">
          <FridgeIcon className="brand__icon" />
          <h1>fridge-notes</h1>
        </div>
      </Cutout>
      <Cutout className="capp">
        <div className="capacity">
          <p className="capacity__count">{t('capacity.count', { visible, capacity })}</p>
          <div
            className="capacity__bar"
            role="progressbar"
            aria-label={t('capacity.label')}
            aria-valuemin={0}
            aria-valuemax={fridge?.capacity}
            aria-valuenow={shown}
          >
            <i style={{ width: `${filled}%` }} />
          </div>
        </div>
      </Cutout>
    </header>
  )
}
