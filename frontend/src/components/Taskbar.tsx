import { useTranslation } from 'react-i18next'
import { useMutation } from '@tanstack/react-query'
import { Share } from 'pixelarticons/react/Share.js'
import { type CSSProperties, useEffect, useRef } from 'react'

import { getShareInstant } from '../api/client'
import { useShare } from '../features/share/share'
import { useNow } from '../hooks/useNow'
import { CLOCK_BUTTON_ID } from '../features/travel/DateTimeWindow'
import { cursorIdentity } from '../realtime/cursorIdentity'
import { useRealtime } from '../store/realtime'
import { useTimeTravel } from '../store/timeTravel'
import type { Language } from '../i18n'
import { Cutout } from './Cutout'
import { CalendarIcon, FridgeIcon } from './pixelIcons'

const LANGUAGES: { code: Language; label: string }[] = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'English' },
]

/** Win98-style taskbar: the language toggle, the live count of visitors and the yellow clock, which opens the memories window (time travel). */
export function Taskbar() {
  const { t, i18n } = useTranslation()
  const now = useNow()
  const presence = useRealtime((s) => s.presence)
  const kitchen = useRealtime((s) => s.kitchen)
  const showCursors = useRealtime((s) => s.showCursors)
  const open = useTimeTravel((s) => s.open)
  const past = useTimeTravel((s) => s.at !== null)
  const kitchenOpen = showCursors && !past
  const kitchenButton = useRef<HTMLButtonElement>(null)
  const kitchenWrap = useRef<HTMLDivElement>(null)
  const members = kitchenOpen && kitchen ? [...new Set([kitchen.you, ...kitchen.members])] : []
  const others = (presence ?? 0) - members.length
  const sharingFridge = useShare((s) => !!s.target && 'at' in s.target)
  const share = useMutation({
    mutationFn: async (trigger: HTMLButtonElement) => {
      const at = useTimeTravel.getState().at ?? (await getShareInstant()).at
      useShare.getState().open({ at }, trigger)
    },
  })
  const time = new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' }).format(now)

  useEffect(() => {
    if (!kitchenOpen) return
    const dismissOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || kitchenWrap.current?.contains(event.target)) return
      const realtime = useRealtime.getState()
      if (realtime.showCursors) realtime.toggleCursors()
    }
    document.addEventListener('pointerdown', dismissOutside, true)
    return () => document.removeEventListener('pointerdown', dismissOutside, true)
  }, [kitchenOpen])

  return (
    <footer onKeyDown={(event) => {
      if (event.key !== 'Escape' || !kitchenOpen) return
      event.preventDefault()
      useRealtime.getState().toggleCursors()
      kitchenButton.current?.focus()
    }}>
      <Cutout className="taskbar" tapes={1}>
        <div className="start">
          <FridgeIcon className="start__icon" />
          <span>fridge-notes</span>
        </div>
        <button
          type="button"
          className="share-trigger chunk"
          aria-label={t('share.fridge')}
          data-tip={t('share.fridge')}
          aria-haspopup="dialog"
          aria-expanded={sharingFridge}
          disabled={share.isPending}
          onClick={(event) => share.mutate(event.currentTarget)}
        >
          <Share width={16} height={14} aria-hidden="true" focusable={false} />
          <span>{t('share.trigger')}</span>
        </button>
        {share.isError && <p className="taskbar__notice taskbar__notice--share" role="status">{t('share.linkUnavailable')}</p>}
        <div className="taskbar__tray">
          <div className="lang" role="group" aria-label={t('language')}>
            {LANGUAGES.map(({ code, label }) => (
              <button
                key={code}
                type="button"
                lang={code}
                aria-label={label}
                data-tip={label}
                aria-pressed={i18n.language === code}
                onClick={() => void i18n.changeLanguage(code)}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
          <div className="presence-wrap" ref={kitchenWrap}>
            <button
              ref={kitchenButton}
              type="button"
              className="presence"
              data-tip={t(kitchenOpen ? 'presence.hideCursors' : 'presence.showCursors')}
              aria-expanded={kitchenOpen}
              aria-controls={kitchenOpen ? 'kitchen-visitors' : undefined}
              disabled={past}
              onClick={() => useRealtime.getState().toggleCursors()}
            >
              <i aria-hidden="true" data-online={presence !== null} />
              <b className="presence__n" aria-hidden="true">{presence ?? '—'}</b>
              <span className="presence__text" aria-live="polite">{presence === null ? t('presence.none') : t('presence.count', { count: presence })}</span>
            </button>
            {kitchenOpen && (
              <section id="kitchen-visitors" className="taskbar__notice kitchen-visitors"
                aria-label={t('presence.kitchen')} tabIndex={0}>
                {members.length > 0 ? (
                  <ul>
                    {members.map((id) => {
                      const { name, hue } = cursorIdentity(id, i18n.language)
                      return (
                        <li key={id}>
                          <span className="cursor-icon" aria-hidden="true" style={{ '--hue': hue } as CSSProperties} />
                          {name}
                          {id === kitchen?.you && <span className="kitchen-visitors__you">{t('presence.you')}</span>}
                        </li>
                      )
                    })}
                  </ul>
                ) : <p role="status">{t('presence.waiting')}</p>}
                {members.length > 0 && others > 0 && <p>{t('presence.more', { count: others })}</p>}
              </section>
            )}
          </div>
          <button
            type="button"
            id={CLOCK_BUTTON_ID}
            className="clock"
            data-tip={t('travel.open')}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => useTimeTravel.getState().setOpen(!open)}
          >
            <CalendarIcon className="clock__icon" />
            <span className="clock__label" aria-hidden="true">{t('travel.memories')}</span>
            <span className="vh">{t('travel.open')}</span>
            <time dateTime={new Date(now).toISOString()}>{time}</time>
          </button>
        </div>
      </Cutout>
    </footer>
  )
}
