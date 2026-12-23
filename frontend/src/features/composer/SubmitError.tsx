import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { errorMessage } from '../../i18n'
import { useComposer } from '../../store/composer'

/** Why the last pin failed, translated; a rate limit shows the seconds left. Shared by the composer and placement. */
export function SubmitError() {
  const { t } = useTranslation()
  const error = useComposer((s) => s.error)
  const retryIn = useComposer((s) => s.retryIn)
  if (!error) return null
  const message =
    error.code === 'rate_limited' && retryIn > 0 ? t('errors.rate_limited_in', { seconds: retryIn }) : errorMessage(t, error)
  return (
    <p role="alert" className="cmp__error">
      {message}
    </p>
  )
}

/** Counts a rate limit down once a second; when it reaches zero the error clears and pinning works again. */
export function RateLimitTimer() {
  const counting = useComposer((s) => s.retryIn > 0)
  useEffect(() => {
    if (!counting) return
    const timer = setInterval(() => useComposer.getState().tick(), 1000)
    return () => clearInterval(timer)
  }, [counting])
  return null
}
