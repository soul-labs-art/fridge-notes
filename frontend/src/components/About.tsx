import { useTranslation } from 'react-i18next'

import { BenchIcon } from './pixelIcons'

export function About() {
  const { t } = useTranslation()
  return (
    <main className="about window">
      <div className="title-bar"><div className="title-bar-text">fridge-notes</div></div>
      <div className="window-body">
        <h1>{t('credits.about')}</h1>
        <p>{t('credits.project')}</p>
        <p>{t('visitors.bench')} <BenchIcon width={28} height={14} /></p>
        <h2>{t('credits.assets')}</h2>
        <ul>
          <li>
            {t('credits.stickers')} <a href="https://openmoji.org">OpenMoji</a>
            {' · '}<a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>
          </li>
          <li><a href="/collage/CREDITS.md">{t('credits.photos')}</a></li>
          <li><a href="https://pixelarticons.com/">Pixelarticons</a> · MIT</li>
          <li><a href="https://jdan.github.io/98.css/">98.css</a> · MIT</li>
        </ul>
        <a className="about__button" href="/">
          <img src="/fridge-notes-88x31.svg" width={88} height={31} alt={t('share.openFridge')} />
        </a>
      </div>
    </main>
  )
}
