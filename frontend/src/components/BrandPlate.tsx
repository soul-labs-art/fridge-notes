import { useTranslation } from 'react-i18next'

import { useFridge, useNotes } from '../api/queries'
import { useTimeTravel } from '../store/timeTravel'
import { Cutout } from './Cutout'
import { FridgeIcon } from './pixelIcons'

/** Top of the page: the name on a paper cut-out and, in plain words, how much room is left (never which note falls). */
export function BrandPlate() {
  const { t } = useTranslation()
  const { data: fridge } = useFridge()
  // In a memory the count is that day's: the notes that were on the fridge then.
  const memory = useTimeTravel((s) => s.at !== null)
  const pastNotes = useNotes().data?.notes
  const shown = memory ? pastNotes?.length : fridge?.visible_count
  const room = fridge && shown !== undefined ? Math.max(0, fridge.capacity - shown) : null

  return (
    <header className="top">
      <Cutout className="brandp" tapes={1} tapeSide="b">
        <div className="brand">
          <FridgeIcon className="brand__icon" />
          <h1>fridge-notes</h1>
        </div>
      </Cutout>
      <Cutout className="capp" tapes={0}>
        {fridge && room !== null && (
          <div className="capacity__grid" aria-hidden="true">
            {Array.from({ length: fridge.capacity }, (_, slot) => (
              <span
                key={slot}
                className={slot < fridge.capacity - room ? 'capacity__slot capacity__slot--filled' : 'capacity__slot'}
              />
            ))}
          </div>
        )}
        <p className="capacity">
          {room === null ? t('capacity.unknown') : room === 0 ? t('capacity.full') : t('capacity.room', { count: room })}
        </p>
      </Cutout>
    </header>
  )
}
