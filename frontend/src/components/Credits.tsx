import { useTranslation } from 'react-i18next'

/** OpenMoji is CC BY-SA 4.0: the attribution stays on screen wherever its stickers can appear. */
export function Credits() {
  const { t } = useTranslation()
  return (
    <p className="credits">
      {t('credits.stickers')}{' '}
      <a href="https://openmoji.org" target="_blank" rel="noreferrer">
        OpenMoji
      </a>{' '}
      ·{' '}
      <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">
        CC BY-SA 4.0
      </a>
      {' · '}
      <a href="/about">{t('credits.about')}</a>
    </p>
  )
}
