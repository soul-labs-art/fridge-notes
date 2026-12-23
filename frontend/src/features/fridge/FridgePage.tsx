import { useTranslation } from 'react-i18next'

import { BrandPlate } from '../../components/BrandPlate'
import { Credits } from '../../components/Credits'
import { NewNoteTab } from '../../components/NewNoteTab'
import { Taskbar } from '../../components/Taskbar'
import { VisitorsWindow } from '../../components/VisitorsWindow'
import { ZoomControls } from '../../components/ZoomControls'
import { Composer } from '../composer/Composer'
import { PinStatus } from '../composer/PinStatus'
import { PlacementBar } from '../composer/Placement'
import { RateLimitTimer } from '../composer/SubmitError'
import { useFridgeRealtime } from '../../realtime/useFridgeRealtime'
import { ReportDialog, ReportNotice } from '../report/ReportDialog'
import { FridgeViewport } from './FridgeViewport'
import { RealtimeStatus } from './RealtimeStatus'

/** Fridge page, live, laid out like the approved collage (design/fridge-notes/05-collage.html). */
export function FridgePage() {
  const { t } = useTranslation()
  useFridgeRealtime()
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
        <Composer />
        <PlacementBar />
        <ZoomControls />
        <Credits />
        <PinStatus />
        <RateLimitTimer />
        <RealtimeStatus />
        <ReportNotice />
      </main>
      <ReportDialog />
      <BrandPlate />
      <Taskbar />
    </div>
  )
}
