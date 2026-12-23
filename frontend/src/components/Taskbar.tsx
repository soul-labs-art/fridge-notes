import { useTranslation } from 'react-i18next'

import { useNow } from '../hooks/useNow'
import { useRealtime } from '../store/realtime'
import type { Language } from '../i18n'
import { Cutout } from './Cutout'
import { CalendarIcon, FridgeIcon } from './pixelIcons'

const LANGUAGES: { code: Language; label: string }[] = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'English' },
]

/** Win98-style taskbar: the language toggle, the live count of visitors and the yellow clock (calendar is T12's). */
export function Taskbar() {
  const { t, i18n } = useTranslation()
  const now = useNow()
  const presence = useRealtime((s) => s.presence)
  const time = new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' }).format(now)

  return (
    <footer>
      <Cutout className="taskbar">
        <div className="start">
          <FridgeIcon className="start__icon" />
          <span>fridge-notes</span>
        </div>
        <div className="tray">
          <div className="lang" role="group" aria-label={t('language')}>
            {LANGUAGES.map(({ code, label }) => (
              <button
                key={code}
                type="button"
                lang={code}
                aria-label={label}
                aria-pressed={i18n.language === code}
                onClick={() => void i18n.changeLanguage(code)}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
          <p className="presence">{presence === null ? t('presence.none') : t('presence.count', { count: presence })}</p>
          <time className="clock" dateTime={new Date(now).toISOString()}>
            <CalendarIcon className="clock__icon" />
            <span>{time}</span>
          </time>
        </div>
      </Cutout>
    </footer>
  )
}
