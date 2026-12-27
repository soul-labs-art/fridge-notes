import { useTranslation } from 'react-i18next'

import { useVisitors } from '../api/queries'
import { longDate } from '../features/travel/format'
import { useRealtime } from '../store/realtime'
import { dateOfAt, useTimeTravel } from '../store/timeTravel'
import { Cutout } from './Cutout'
import { BenchIcon } from './pixelIcons'

const DIGITS = 6

/** The lifetime counter follows live visits or the exact point in the fridge's history. */
export function VisitorsWindow() {
  const { t, i18n } = useTranslation()
  const at = useTimeTravel((s) => s.at)
  const date = dateOfAt(at)
  const live = useRealtime((s) => s.visitors)
  const visitors = useVisitors(at)
  const read = visitors.data
  const count = at || !live ? read?.count : Math.max(live.count, read?.count ?? 0)
  const digits = count === undefined ? Array.from({ length: DIGITS }, () => '—') : String(count).padStart(DIGITS, '0').split('')
  const value = count === undefined ? '—' : String(count)
  const when = date ? longDate(t, i18n.language, date) : null
  return (
    <aside className="under-wrap" aria-label={t('visitors.file')}>
      <Cutout className="under" tapes={1}>
        <div className="window">
          <div className="title-bar" aria-hidden="true">
            <div className="title-bar-text">{t('visitors.file')}</div>
            <div className="deco-controls">
              <span>
                <svg viewBox="0 0 12 12" shapeRendering="crispEdges">
                  <path d="M2 8h7v2H2z" />
                </svg>
              </span>
              <span>
                <svg viewBox="0 0 12 12" shapeRendering="crispEdges">
                  <path d="M1 1h10v2H1zM1 3h1v7H1zM10 3h1v7h-1zM1 10h10v1H1z" />
                </svg>
              </span>
              <span>
                <svg viewBox="0 0 12 12" shapeRendering="crispEdges">
                  <path d="M2 2h2v2H2zM4 4h2v2H4zM6 6h2v2H6zM8 8h2v2H8zM8 2h2v2H8zM6 4h2v2H6zM4 6h2v2H4zM2 8h2v2H2z" />
                </svg>
              </span>
            </div>
          </div>
          <div className="window-body visitors">
            <div className="visitors__row">
              <span className="odo" role="img" aria-label={when ? t('visitors.counterOn', { date: when, value }) : t('visitors.counter', { value })}>
                {digits.map((digit, i) => (
                  <span key={i} className="odo__digit" aria-hidden="true">
                    {digit}
                  </span>
                ))}
              </span>
              {count === undefined && visitors.isError ? (
                <button type="button" className="visitors__retry" aria-label={t('visitors.retry')}
                  disabled={visitors.isFetching} onClick={() => void visitors.refetch()}>
                  {t('fridge.retry')}
                </button>
              ) : (
                <span className="visitors__today">{when ? t('visitors.through', { date: when }) : t('visitors.totalShort')}</span>
              )}
              <p className="bench">
                <span>{t('visitors.bench')}</span>
                <BenchIcon className="bench__icon" />
              </p>
            </div>
          </div>
        </div>
      </Cutout>
    </aside>
  )
}
