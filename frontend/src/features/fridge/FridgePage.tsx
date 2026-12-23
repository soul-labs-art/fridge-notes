import { useTranslation } from 'react-i18next'

import { BrandPlate } from '../../components/BrandPlate'
import { NewNoteTab } from '../../components/NewNoteTab'
import { Taskbar } from '../../components/Taskbar'
import { VisitorsWindow } from '../../components/VisitorsWindow'
import { ZoomControls } from '../../components/ZoomControls'
import { FridgeViewport } from './FridgeViewport'

/** Read-only fridge page laid out like the approved collage (design/fridge-notes/05-collage.html). */
export function FridgePage() {
  const { t } = useTranslation()
  return (
    <div className="stage">
      <a className="skip" href="#fridge">
        {t('skip')}
      </a>
      <div className="stage__bg" aria-hidden="true" />
      <main>
        <FridgeViewport />
        <VisitorsWindow />
        <NewNoteTab />
        <ZoomControls />
      </main>
      <BrandPlate />
      <Taskbar />
    </div>
  )
}
