import { useTranslation } from 'react-i18next'

import { useFridge } from '../api/queries'
import { Cutout } from './Cutout'
import { FridgeIcon } from './pixelIcons'

/** Top of the page: the name on a paper cut-out and the generic capacity count (never which note falls). */
export function BrandPlate() {
  const { t } = useTranslation()
  const { data: fridge } = useFridge()
  const visible = fridge?.visible_count ?? '—'
  const capacity = fridge?.capacity ?? '—'
  const filled = fridge ? Math.min(100, (fridge.visible_count / Math.max(1, fridge.capacity)) * 100) : 0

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
            aria-valuenow={fridge?.visible_count}
          >
            <i style={{ width: `${filled}%` }} />
          </div>
        </div>
      </Cutout>
    </header>
  )
}
