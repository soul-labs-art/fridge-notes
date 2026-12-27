import { useQueryClient } from '@tanstack/react-query'
import { type KeyboardEvent, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Cutout } from '../../components/Cutout'
import { errorMessage } from '../../i18n'
import { useReport } from '../../store/report'
import { reportNote } from './reportNote'

/** The small Win98 "are you sure?" before a report is sent (S9). */
export function ReportDialog() {
  const open = useReport((s) => s.target !== null)
  return open ? <Confirm /> : null
}

function Confirm() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const sending = useReport((s) => s.sending)
  const error = useReport((s) => s.error)
  const frame = useRef<HTMLDivElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    cancel.current?.focus()
  }, [])

  const close = () => {
    const returnTo = useReport.getState().target?.returnTo
    useReport.getState().cancel()
    // The note that opened this is where the visitor was: back there, which also shows its actions again.
    returnTo?.focus()
  }

  // Focus stays inside while the confirm is open.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key, shiftKey } = event
    if (key === 'Escape') {
      event.preventDefault()
      close()
    } else if (key === 'Tab') {
      const items = Array.from(frame.current?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])
      const first = items[0]
      const last = items[items.length - 1]
      if (shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
  }

  return (
    <div className="rpt-scrim" onPointerDown={(event) => event.target === event.currentTarget && close()}>
      <Cutout className="rpt" tapes={1}>
        <div
          ref={frame}
          className="window rpt__window"
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-title"
          aria-busy={sending}
          onKeyDown={onKeyDown}
        >
          <div className="title-bar">
            <div className="title-bar-text">
              <h2 id="report-title">{t('report.title')}</h2>
            </div>
            <button type="button" className="tbb" aria-label={t('report.close')} data-tip={t('report.close')} onClick={close}>
              <svg viewBox="0 0 12 12" width="12" height="12" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
                <path d="M2 2h2v2H2zM4 4h2v2H4zM6 6h2v2H6zM8 8h2v2H8zM8 2h2v2H8zM6 4h2v2H6zM4 6h2v2H4zM2 8h2v2H2z" />
              </svg>
            </button>
          </div>
          <div className="window-body rpt__body">
            <p>{t('report.question')}</p>
            {error && (
              <p role="alert" className="cmp__error">
                {errorMessage(t, error)}
              </p>
            )}
            <div className="rpt__buttons">
              <button type="button" className="chunk rpt__confirm" disabled={sending} onClick={() => void reportNote(queryClient)}>
                {sending ? t('report.sending') : t('report.confirm')}
              </button>
              <button ref={cancel} type="button" className="chunk" onClick={close}>
                {t('report.cancel')}
              </button>
            </div>
          </div>
        </div>
      </Cutout>
    </div>
  )
}

/** Tells screen readers a report went through; the confirm that held the focus is already gone. */
export function ReportNotice() {
  const { t } = useTranslation()
  const notice = useReport((s) => s.notice)
  return (
    <div role="status" className="vh">
      {notice ? t(`report.${notice}`) : ''}
    </div>
  )
}
