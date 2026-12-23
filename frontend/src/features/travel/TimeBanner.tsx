import { useTranslation } from 'react-i18next'

import { bannerSpot } from '../fridge/view'
import { useFridgeView } from '../../store/fridgeView'
import { useTimeTravel } from '../../store/timeTravel'
import { dateKey } from './dates'
import { longDate, viewLabel } from './format'

/**
 * The printed paper taped at the top of the fridge door while you look at a memory (S27, L24): it says the view is
 * read-only, which day it is, and the way back is one button. Like in the approved canvas it hangs on the door, not
 * over the middle of the screen, so the date and time window stays free.
 */
export function TimeBanner() {
  const { t, i18n } = useTranslation()
  const at = useTimeTravel((s) => s.at)
  const kind = useTimeTravel((s) => s.kind)
  const zoom = useFridgeView((s) => s.zoom)
  const tx = useFridgeView((s) => s.tx)
  const ty = useFridgeView((s) => s.ty)
  const viewport = useFridgeView((s) => s.viewport)
  if (!at) return null
  const spot = bannerSpot({ zoom, tx, ty }, viewport)
  return (
    <section
      className="membar"
      aria-label={t('travel.region')}
      style={{ left: Math.round(spot.left * 100) / 100, top: Math.round(spot.top * 100) / 100, width: spot.width }}
    >
      <span className="membar__stamp">{t('travel.stamp')}</span>
      <strong>{viewLabel(t, i18n.language, at, kind)}</strong>
      <button type="button" className="chunk membar__back" onClick={() => useTimeTravel.getState().backToToday()}>
        {t('travel.back')}
      </button>
    </section>
  )
}

/** Tells screen readers the fridge changed under them; the banner itself is not a live region. */
export function TravelAnnouncement() {
  const { t, i18n } = useTranslation()
  const at = useTimeTravel((s) => s.at)
  return (
    <div role="status" className="vh">
      {at ? t('travel.announce', { date: longDate(t, i18n.language, dateKey(Date.parse(at))) }) : ''}
    </div>
  )
}
