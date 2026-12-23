import { useTranslation } from 'react-i18next'

import { useTimeTravel } from '../../store/timeTravel'
import { dateKey } from './dates'
import { longDate, viewLabel } from './format'

/** The taped note on top of a past view: it is a read-only memory, and the way back is one button (L24). */
export function TimeBanner() {
  const { t, i18n } = useTranslation()
  const at = useTimeTravel((s) => s.at)
  const kind = useTimeTravel((s) => s.kind)
  if (!at) return null
  return (
    <section className="membar" aria-label={t('travel.region')}>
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
