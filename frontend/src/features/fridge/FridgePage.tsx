import { useEffect } from 'react'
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
import { desktopQuery } from '../../ui/scale'
import { useComposer } from '../../store/composer'
import { useReport } from '../../store/report'
import { useTimeTravel } from '../../store/timeTravel'
import { ReportDialog, ReportNotice } from '../report/ReportDialog'
import { DateTimeWindow } from '../travel/DateTimeWindow'
import { TimeBanner, TravelAnnouncement } from '../travel/TimeBanner'
import { useTimeTravelUrl } from '../travel/useTimeTravelUrl'
import { FridgeViewport } from './FridgeViewport'
import { Minimap } from './Minimap'
import { RealtimeStatus } from './RealtimeStatus'

/** Fridge page, live, laid out like the approved collage (design/fridge-notes/05-collage.html). */
export function FridgePage() {
  const { t } = useTranslation()
  useFridgeRealtime()
  useTimeTravelUrl()
  const memory = useTimeTravel((s) => s.at !== null)
  const editor = useComposer((s) => s.phase !== 'closed')
  useEffect(() => {
    if (!useTimeTravel.getState().at && window.matchMedia(desktopQuery).matches) {
      useComposer.getState().open()
    }
  }, [])
  // A memory cannot be written on or reported: whatever was open for that is put away.
  useEffect(() => {
    if (!memory) return
    if (useComposer.getState().phase !== 'closed') useComposer.getState().close()
    useReport.getState().cancel()
  }, [memory])
  return (
    <div className={`stage${editor ? ' stage--editor' : ''}`}>
      <a className="skip" href="#fridge">
        {t('skip')}
      </a>
      <div className="stage__bg" aria-hidden="true" />
      <div className="stage__kraft stage__kraft--editor" aria-hidden="true" />
      <div className="stage__kraft stage__kraft--visitors" aria-hidden="true" />
      <main>
        <FridgeViewport />
        <VisitorsWindow />
        <NewNoteTab />
        <Composer />
        <PlacementBar />
        <ZoomControls />
        <Minimap />
        <TimeBanner />
        <DateTimeWindow />
        <Credits />
        <PinStatus />
        <RateLimitTimer />
        <RealtimeStatus />
        <ReportNotice />
        <TravelAnnouncement />
      </main>
      <ReportDialog />
      <BrandPlate />
      <Taskbar />
    </div>
  )
}
