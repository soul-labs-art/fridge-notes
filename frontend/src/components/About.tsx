import { Close } from 'pixelarticons/react/Close.js'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Cutout } from './Cutout'
import { BenchIcon, FridgeIcon } from './pixelIcons'

export function About({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const openFridge = t('share.openFridge')
  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [])

  const close = () => {
    dialog.current?.close()
    onClose()
  }

  return (
    <dialog ref={dialog} className="about" aria-labelledby="about-title"
      onClick={(event) => { if (event.target === event.currentTarget) close() }}
      onCancel={(event) => { event.preventDefault(); close() }}>
      <Cutout className="about__paper" tapes={1}>
        <div className="window collage-window about__window">
          <div className="title-bar">
            <FridgeIcon className="collage-window__icon" />
            <div className="title-bar-text">
              <h2 id="about-title">{t('credits.about')}</h2>
            </div>
            <button type="button" className="tbb about__close" aria-label={openFridge} onClick={close}>
              <Close width={16} height={16} aria-hidden="true" focusable={false} />
            </button>
          </div>
          <div className="window-body about__body" tabIndex={0}>
            <p>{t('credits.project')}</p>
            <h2>{t('credits.whatTitle')}</h2>
            <p>{t('credits.what')}</p>
            <h2>{t('credits.howTitle')}</h2>
            <ul>
              {[1, 2, 3, 4].map((n) => <li key={n}>{t(`credits.how${n}`)}</li>)}
            </ul>
            <div className="about__story">
              <h2>{t('credits.philosophyTitle')}</h2>
              <p>{t('credits.philosophy')}</p>
              <p>{t('credits.inspiration')} <a href="https://www.elysian.press/p/the-internet-has-no-benches">The Internet Has No Benches ↗</a></p>
              <h2>{t('credits.timeTitle')}</h2>
              <p>{t('credits.time')}</p>
              <h2>{t('credits.fullTitle')}</h2>
              <p>{t('credits.full')}</p>
            </div>
            <h2>{t('credits.faqTitle')}</h2>
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n}>
                <h3>{t(`credits.faqQ${n}`)}</h3>
                <p>{t(`credits.faqA${n}`)}</p>
              </div>
            ))}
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
                {t('credits.tapePhoto')} · <a href="https://commons.wikimedia.org/wiki/File:Malerkrepp.jpg">Neitram</a>
                {' · '}<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>
              </li>
              <li>
                {t('credits.noteMagnetOrange')} · <a href="https://commons.wikimedia.org/wiki/File:Orange_sliced_on_white_background.jpg">Paolo Neo</a>
                {' · '}<a href="https://commons.wikimedia.org/wiki/File:Orange_sliced_on_white_background.jpg">{t('credits.publicDomain')}</a>
              </li>
              <li>
                {t('credits.noteMagnetKiwi')} · <a href="https://commons.wikimedia.org/wiki/File:Kiwifruit_halved.jpg">Tiia Monto</a>
                {' · '}<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>
              </li>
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
            <button type="button" className="about__button" onClick={close}>
              <img src="/fridge-notes-88x31.svg" width={88} height={31} alt={openFridge} />
            </button>
          </div>
        </div>
      </Cutout>
    </dialog>
  )
}
