import { useTranslation } from 'react-i18next'
import { Expand } from 'pixelarticons/react/Expand.js'
import { ZoomIn } from 'pixelarticons/react/ZoomIn.js'
import { ZoomOut } from 'pixelarticons/react/ZoomOut.js'

import { MAX_ZOOM, ZOOM_STEP, fitZoom } from '../features/fridge/view'
import { useFridgeView } from '../store/fridgeView'
import { Cutout } from './Cutout'

const ICON = { width: 16, height: 16, 'aria-hidden': true, focusable: false } as const

/** Visible zoom buttons for people who cannot wheel, pinch or use the keyboard shortcuts (S16). */
export function ZoomControls() {
  const { t } = useTranslation()
  const zoom = useFridgeView((s) => s.zoom)
  const viewport = useFridgeView((s) => s.viewport)
  const zoomBy = useFridgeView((s) => s.zoomBy)
  const fit = useFridgeView((s) => s.fit)

  return (
    <Cutout className="zc" taped={false}>
      <div role="group" aria-label={t('zoom.group')} className="zc__row">
        <button
          type="button"
          className="tool"
          aria-label={t('zoom.out')}
          data-tip={t('zoom.out')}
          aria-disabled={zoom <= fitZoom(viewport) + 0.001}
          onClick={() => zoomBy(1 / ZOOM_STEP)}
        >
          <ZoomOut {...ICON} />
        </button>
        <output className="zc__value">{Math.round(zoom * 100)} %</output>
        <button
          type="button"
          className="tool"
          aria-label={t('zoom.in')}
          data-tip={t('zoom.in')}
          aria-disabled={zoom >= MAX_ZOOM - 0.001}
          onClick={() => zoomBy(ZOOM_STEP)}
        >
          <ZoomIn {...ICON} />
        </button>
        <button type="button" className="tool tool--text" aria-label={t('zoom.fit')} data-tip={t('zoom.fit')} onClick={fit}>
          <Expand {...ICON} />
          <span>{t('zoom.fitShort')}</span>
        </button>
      </div>
    </Cutout>
  )
}
