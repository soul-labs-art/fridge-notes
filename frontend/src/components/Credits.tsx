import { useTranslation } from 'react-i18next'

export function Credits() {
  const { t, i18n } = useTranslation()
  return (
    <p className="credits">
      <a href={`/about?lang=${i18n.language}`}>{t('credits.about')}</a>
    </p>
  )
}
