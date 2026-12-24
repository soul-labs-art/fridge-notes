import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useRealtime } from '../../store/realtime'
import { useTimeTravel } from '../../store/timeTravel'

/** Live updates are off for good (the origin is not allowed or the fridge does not exist): say so, once. */
export function RealtimeStatus() {
  const { t } = useTranslation()
  const fatal = useRealtime((s) => s.fatal)
  const retrying = useRealtime((s) => s.connection === 'retrying')
  const past = useTimeTravel((s) => s.at !== null)
  const [showRetry, setShowRetry] = useState(false)
  useEffect(() => {
    if (!retrying || past) return
    const timer = setTimeout(() => setShowRetry(true), 2500)
    return () => {
      clearTimeout(timer)
      setShowRetry(false)
    }
  }, [retrying, past])
  if (past || (!fatal && !(retrying && showRetry))) return null
  return (
    <p role={fatal ? 'alert' : 'status'} className="fv__slip rt-slip">
      {fatal ? t(`realtime.${fatal}`) : t('realtime.retrying')}
    </p>
  )
}
