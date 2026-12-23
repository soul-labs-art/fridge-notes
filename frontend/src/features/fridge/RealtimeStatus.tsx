import { useTranslation } from 'react-i18next'

import { useRealtime } from '../../store/realtime'

/** Live updates are off for good (the origin is not allowed or the fridge does not exist): say so, once. */
export function RealtimeStatus() {
  const { t } = useTranslation()
  const fatal = useRealtime((s) => s.fatal)
  if (!fatal) return null
  return (
    <p role="alert" className="fv__slip fv__slip--error rt-slip">
      {t(`realtime.${fatal}`)}
    </p>
  )
}
