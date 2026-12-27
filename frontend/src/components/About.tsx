import { useTranslation } from 'react-i18next'

import { BenchIcon } from './pixelIcons'

export function About() {
  const { t, i18n } = useTranslation()
  return (
    <main className="about window">
      <div className="title-bar"><div className="title-bar-text">fridge-notes</div></div>
      <div className="window-body">
        <h1>{t('credits.about')}</h1>
        <p>{t('credits.project')}</p>
        <div className="about__story">
          <h2>{t('credits.philosophyTitle')}</h2>
          <p>{t('credits.philosophy')}</p>
          <p>{t('credits.inspiration')} <a href="https://news.spencer.place/p/the-internet-has-no-benches">The Internet has no benches ↗</a></p>
          <h2>{t('credits.timeTitle')}</h2>
          <p>{t('credits.time')}</p>
          <h2>{t('credits.fullTitle')}</h2>
          <p>{t('credits.full')}</p>
        </div>
        <p>{t('visitors.bench')} <BenchIcon width={28} height={14} /></p>
        <h2>{t('credits.assets')}</h2>
        <ul>
          <li>
            {t('credits.current')} · <a href="https://github.com/godwin159/icons-d2">Icons D2</a>
            {' · '}withicons Sticker (Evergrow), Vadivam (Praveen Juge)
            {' · '}<a href="/collage/D2-ICONS-LICENSE.txt">MIT</a>
          </li>
          <li>{t('credits.fridge')} · Squared.one · <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a></li>
          <li>{t('credits.kitchen')} · Alexander F Ungerer · <a href="https://www.pexels.com/license/">Pexels</a></li>
          <li>{t('credits.kraft')} · Heather Green · <a href="https://www.pexels.com/license/">Pexels</a></li>
          <li>
            {t('credits.magnetsSouvenir')} · <a href="https://commons.wikimedia.org/wiki/File:Refrigerator_magnets_1.JPG">Rumensz</a>
            {' · '}<a href="https://commons.wikimedia.org/wiki/Template:PD-self">{t('credits.publicDomain')}</a>
          </li>
          <li>
            {t('credits.magnetsLetter')} · <a href="https://commons.wikimedia.org/wiki/File:Magnetic_letters_scattered_on_a_refrigerator_door.jpg">lylamerle</a>
            {' · '}<a href="https://creativecommons.org/licenses/by/2.0/">CC BY 2.0</a>
          </li>
          <li>
            {t('credits.paperCrumple')} · <a href="https://ambientcg.com/a/Paper003">ambientCG</a>
            {' · '}<a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a>
          </li>
          <li>
            {t('credits.paperAged')} · <a href="https://commons.wikimedia.org/wiki/File:Old_paper1.jpg">Old paper1.jpg</a>
            {' · '}<a href="https://commons.wikimedia.org/wiki/Template:PD-author">{t('credits.publicDomain')}</a>
          </li>
          <li><a href="/collage/CREDITS.md">{t('credits.photos')}</a></li>
          <li><a href="https://pixelarticons.com/">Pixelarticons</a> · MIT</li>
          <li><a href="https://jdan.github.io/98.css/">98.css</a> · MIT</li>
          <li>{t('credits.drawing')} <a href="https://github.com/steveruizok/perfect-freehand">perfect-freehand</a> · MIT</li>
          <li>
            {t('credits.fonts')} Caveat, Gaegu, Patrick Hand, Reenie Beanie, Shadows Into Light
            {' · '}<a href="https://openfontlicense.org/">SIL OFL 1.1</a>
          </li>
        </ul>
        <a className="about__button" href={`/?lang=${i18n.language}`}>
          <img src="/fridge-notes-88x31.svg" width={88} height={31} alt={t('share.openFridge')} />
        </a>
      </div>
    </main>
  )
}
