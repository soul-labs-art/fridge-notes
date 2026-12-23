import { useTranslation } from 'react-i18next'

import { Cutout } from './Cutout'
import { BenchIcon } from './pixelIcons'

const DIGITS = 6

/** Frame of the visitor window: the live number is T12's, so the odometer shows dashes. */
export function VisitorsWindow() {
  const { t } = useTranslation()
  return (
    <aside className="under-wrap" aria-label={t('visitors.file')}>
      <Cutout className="under">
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
              <span className="odo" role="img" aria-label={t('visitors.counter', { value: '—' })}>
                {Array.from({ length: DIGITS }, (_, i) => (
                  <span key={i} className="odo__digit" aria-hidden="true">
                    —
                  </span>
                ))}
              </span>
              <span className="visitors__today">{t('visitors.today')}</span>
            </div>
            <p className="bench">
              <span>{t('visitors.bench')}</span>
              <BenchIcon className="bench__icon" />
            </p>
          </div>
        </div>
      </Cutout>
    </aside>
  )
}
