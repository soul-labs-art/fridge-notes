import { useQueryClient } from '@tanstack/react-query'
import { type KeyboardEvent, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Cutout } from '../../components/Cutout'
import { errorMessage } from '../../i18n'
import { useWithdraw } from '../../store/withdraw'
import { withdrawNote } from './withdrawNote'

/** The small Win98 "are you sure?" before a note is withdrawn: it cannot be undone. Styled like the report confirm. */
export function WithdrawDialog() {
  const { t } = useTranslation()
  const open = useWithdraw((s) => s.target !== null)
  const notice = useWithdraw((s) => s.notice)
  return (
    <>
      {open && <Confirm />}
      {/* Tells screen readers the note went; the confirm that held the focus is already gone. */}
      <div role="status" className="vh">
        {notice ? t('withdraw.done') : ''}
      </div>
    </>
  )
}

function Confirm() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const sending = useWithdraw((s) => s.sending)
  const error = useWithdraw((s) => s.error)
  const frame = useRef<HTMLDivElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)

  // The safe button first: the dialog is about something that cannot be undone.
  useEffect(() => {
    cancel.current?.focus()
  }, [])

  const close = () => {
    const returnTo = useWithdraw.getState().target?.returnTo
    useWithdraw.getState().cancel()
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
          aria-labelledby="withdraw-title"
          aria-busy={sending}
          onKeyDown={onKeyDown}
        >
          <div className="title-bar">
            <div className="title-bar-text">
              <h2 id="withdraw-title">{t('withdraw.title')}</h2>
            </div>
            <button type="button" className="tbb" aria-label={t('withdraw.close')} data-tip={t('withdraw.close')} onClick={close}>
              <svg viewBox="0 0 12 12" width="12" height="12" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
                <path d="M2 2h2v2H2zM4 4h2v2H4zM6 6h2v2H6zM8 8h2v2H8zM8 2h2v2H8zM6 4h2v2H6zM4 6h2v2H4zM2 8h2v2H2z" />
              </svg>
            </button>
          </div>
          <div className="window-body rpt__body">
            <p>{t('withdraw.question')}</p>
            {error && (
              <p role="alert" className="cmp__error">
                {errorMessage(t, error)}
              </p>
            )}
            <div className="rpt__buttons">
              <button type="button" className="chunk rpt__confirm" disabled={sending} onClick={() => void withdrawNote(queryClient)}>
                {sending ? t('withdraw.sending') : t('withdraw.confirm')}
              </button>
              <button ref={cancel} type="button" className="chunk" onClick={close}>
                {t('withdraw.cancel')}
              </button>
            </div>
          </div>
        </div>
      </Cutout>
    </div>
  )
}
