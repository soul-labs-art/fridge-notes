import { type CSSProperties, type ReactNode, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown } from 'pixelarticons/react/ArrowDown.js'
import { ArrowLeft } from 'pixelarticons/react/ArrowLeft.js'
import { ArrowRight } from 'pixelarticons/react/ArrowRight.js'
import { ArrowUp } from 'pixelarticons/react/ArrowUp.js'
import { Eraser } from 'pixelarticons/react/Eraser.js'
import { Minus } from 'pixelarticons/react/Minus.js'
import { Move } from 'pixelarticons/react/Move.js'
import { Pencil } from 'pixelarticons/react/Pencil.js'
import { Plus } from 'pixelarticons/react/Plus.js'
import { Reload } from 'pixelarticons/react/Reload.js'
import { Shapes } from 'pixelarticons/react/Shapes.js'
import { Sticker } from 'pixelarticons/react/Sticker.js'
import { TextStartA } from 'pixelarticons/react/TextStartA.js'
import { Trash } from 'pixelarticons/react/Trash.js'
import { Undo } from 'pixelarticons/react/Undo.js'

import { useCatalog } from '../../api/queries'
import type { Catalog } from '../../api/types'
import { Cutout } from '../../components/Cutout'
import { FridgeIcon } from '../../components/pixelIcons'
import { errorMessage } from '../../i18n'
import { type Tool, useComposer } from '../../store/composer'
import { fontFor } from '../fridge/fonts'
import { buildPalette } from '../fridge/palette'
import { PAPER_SHAPES } from '../fridge/paperShapes'
import { CanvasEditor } from './CanvasEditor'
import { NUDGE, SCALE_STEP, TURN, hasContent, pointsUsed } from './draft'
import { PickerPopup } from './PickerPopup'
import { SubmitError } from './SubmitError'
import { ShapeTray, StickerTray } from './Trays'
import { Win98Select } from './Win98Select'

const ICON = { width: 16, height: 16, 'aria-hidden': true, focusable: false } as const

/** The collapsible note composer (L24, L25): a Win98 window on the right, opened by the "New note" tab. */
export function Composer() {
  const phase = useComposer((s) => s.phase)
  return phase === 'open' ? <ComposerWindow /> : null
}

function ComposerWindow() {
  const { t } = useTranslation()
  const catalogQuery = useCatalog()
  const frame = useRef<HTMLElement>(null)
  useEffect(() => frame.current?.focus(), [])

  return (
    <Cutout className="cmp">
      <aside ref={frame} id="composer" className="window cmp__window" aria-labelledby="composer-title" tabIndex={-1}>
        <div className="title-bar">
          <div className="title-bar-text">
            <h2 id="composer-title">{t('composer.title')}</h2>
          </div>
          <button
            type="button"
            className="tbb"
            aria-label={t('composer.minimize')}
            onClick={() => useComposer.getState().close()}
          >
            <i aria-hidden="true" />
          </button>
        </div>
        <div className="window-body cmp__body">
          {catalogQuery.data ? (
            <Workbench catalog={catalogQuery.data} />
          ) : catalogQuery.error ? (
            <div role="alert" className="cmp__error">
              <p>{errorMessage(t, catalogQuery.error)}</p>
              <button type="button" className="chunk" onClick={() => void catalogQuery.refetch()}>
                {t('fridge.retry')}
              </button>
            </div>
          ) : (
            <p role="status">{t('composer.loading')}</p>
          )}
        </div>
      </aside>
    </Cutout>
  )
}

function Workbench({ catalog }: { catalog: Catalog }) {
  const { t } = useTranslation()
  const { limits } = catalog
  const canPin = useComposer((s) => hasContent(s))

  return (
    <div className="cmp__cols">
      <div className="cmp__stage">
        <SelectionBar />
        <CanvasEditor catalog={catalog} />
      </div>
      <div className="cmp__side">
        <Tools />
        <Swatches catalog={catalog} />
        <Selects catalog={catalog} />
        <div className="cmp__pickers">
          <PickerPopup label={t('composer.shapes')} icon={<Shapes {...ICON} />}>
            {(close) => <ShapeTray shapes={catalog.shapes} close={close} />}
          </PickerPopup>
          <PickerPopup label={t('composer.stickers')} icon={<Sticker {...ICON} />}>
            {(close) => <StickerTray catalog={catalog} close={close} />}
          </PickerPopup>
        </div>
        <Counts limits={limits} />
        <SubmitError />
        <button type="button" className="send chunk" disabled={!canPin} onClick={() => useComposer.getState().startPlacing()}>
          <FridgeIcon className="send__icon" />
          <span>{t('composer.pin')}</span>
        </button>
      </div>
    </div>
  )
}

interface IconButtonProps {
  label: string
  icon: ReactNode
  pressed?: boolean
  disabled?: boolean
  onClick: () => void
}

function IconButton({ label, icon, pressed, disabled, onClick }: IconButtonProps) {
  return (
    <button type="button" className="tool" aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      {icon}
    </button>
  )
}

function Tools() {
  const { t } = useTranslation()
  const tool = useComposer((s) => s.tool)
  const canUndo = useComposer((s) => s.history.length > 0)
  const TOOLS: { tool: Tool; label: string; icon: ReactNode }[] = [
    { tool: 'select', label: t('composer.tool.select'), icon: <Move {...ICON} /> },
    { tool: 'pen', label: t('composer.tool.draw'), icon: <Pencil {...ICON} /> },
    { tool: 'eraser', label: t('composer.tool.erase'), icon: <Eraser {...ICON} /> },
    { tool: 'text', label: t('composer.tool.write'), icon: <TextStartA {...ICON} /> },
  ]
  return (
    <div className="grp" role="group" aria-label={t('composer.tools')}>
      {TOOLS.map((item) => (
        <IconButton
          key={item.tool}
          label={item.label}
          icon={item.icon}
          pressed={tool === item.tool}
          onClick={() => useComposer.getState().setTool(item.tool)}
        />
      ))}
      <span className="grp__gap" aria-hidden="true" />
      <IconButton label={t('composer.undo')} icon={<Undo {...ICON} />} disabled={!canUndo} onClick={() => useComposer.getState().undo()} />
    </div>
  )
}

/** Move, turn, resize and remove whatever is selected: the same moves as dragging, one press at a time (WCAG 2.5.7). */
function SelectionBar() {
  const { t } = useTranslation()
  const selection = useComposer((s) => s.selection)
  const sticker = selection?.kind === 'sticker'
  const state = useComposer.getState
  const nudge = (dx: number, dy: number) => () => state().nudgeSelection(dx * NUDGE.small, dy * NUDGE.small)
  return (
    <div className="grp selbar" role="group" aria-label={t('composer.selection.group')}>
      <IconButton label={t('move.left')} icon={<ArrowLeft {...ICON} />} disabled={!selection} onClick={nudge(-1, 0)} />
      <IconButton label={t('move.up')} icon={<ArrowUp {...ICON} />} disabled={!selection} onClick={nudge(0, -1)} />
      <IconButton label={t('move.down')} icon={<ArrowDown {...ICON} />} disabled={!selection} onClick={nudge(0, 1)} />
      <IconButton label={t('move.right')} icon={<ArrowRight {...ICON} />} disabled={!selection} onClick={nudge(1, 0)} />
      <span className="grp__gap" aria-hidden="true" />
      <IconButton label={t('move.rotateLeft')} icon={<Reload {...ICON} className="flip" />} disabled={!sticker} onClick={() => state().turnSelection(-TURN)} />
      <IconButton label={t('move.rotateRight')} icon={<Reload {...ICON} />} disabled={!sticker} onClick={() => state().turnSelection(TURN)} />
      <IconButton label={t('composer.selection.smaller')} icon={<Minus {...ICON} />} disabled={!sticker} onClick={() => state().scaleSelection(-SCALE_STEP)} />
      <IconButton label={t('composer.selection.larger')} icon={<Plus {...ICON} />} disabled={!sticker} onClick={() => state().scaleSelection(SCALE_STEP)} />
      <IconButton label={t('composer.selection.remove')} icon={<Trash {...ICON} />} disabled={!sticker} onClick={() => state().removeSelection()} />
    </div>
  )
}

function Swatches({ catalog }: { catalog: Catalog }) {
  const { t } = useTranslation()
  const ink = useComposer((s) => s.ink)
  const paper = useComposer((s) => s.paper)
  const swatch = (name: 'ink' | 'paper', key: string, color: string, checked: boolean, choose: () => void) => (
    <label key={key} className="sw" style={{ '--c': color } as CSSProperties}>
      <input type="radio" name={name} value={key} checked={checked} onChange={choose} />
      <i aria-hidden="true" />
      <span className="vh">{t(`${name}s.${key}`, { defaultValue: key })}</span>
    </label>
  )
  return (
    <>
      <fieldset className="grp">
        <legend className="vh">{t('composer.ink')}</legend>
        {catalog.inks.map((i) => swatch('ink', i.key, i.color, ink === i.key, () => useComposer.getState().setInk(i.key)))}
      </fieldset>
      <fieldset className="grp">
        <legend className="vh">{t('composer.paper')}</legend>
        {catalog.papers.map((p) => swatch('paper', p.key, p.color, paper === p.key, () => useComposer.getState().setPaper(p.key)))}
      </fieldset>
    </>
  )
}

/** "caveat", "patrick-hand" -> "Caveat", "Patrick Hand": the catalog slug names the family. */
const fontLabel = (slug: string) => slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')

/** The silhouette's polygon (CSS percent) as SVG points on a 100 x 100 box. */
const outline = (clip: string) => clip.slice(clip.indexOf('(') + 1, -1).replaceAll('%', '').replaceAll(', ', ' ').replaceAll(',', ' ')

function Selects({ catalog }: { catalog: Catalog }) {
  const { t } = useTranslation()
  const font = useComposer((s) => s.text.font)
  const paperShape = useComposer((s) => s.paperShape)
  const palette = buildPalette(catalog)
  const paper = useComposer((s) => palette.papers[s.paper] ?? '#ffffff')
  return (
    <div className="cmp__selects">
      <Win98Select
        label={t('composer.font')}
        value={font}
        onChange={(slug) => useComposer.getState().setFont(slug)}
        options={catalog.fonts.map((slug) => ({
          value: slug,
          content: (
            <>
              <b className="cbx__sample" style={{ fontFamily: fontFor(slug).fontFamily }}>
                {t('composer.sample')}
              </b>
              <small>{fontLabel(slug)}</small>
            </>
          ),
        }))}
      />
      <Win98Select
        label={t('composer.paperShape')}
        value={paperShape}
        onChange={(key) => useComposer.getState().setPaperShape(key)}
        options={catalog.paper_shapes.map((key) => ({
          value: key,
          content: (
            <>
              <svg className="cbx__shape" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
                {Object.hasOwn(PAPER_SHAPES, key) ? (
                  <polygon points={outline(PAPER_SHAPES[key].clip)} fill={paper} stroke="#1a1209" strokeWidth="5" strokeLinejoin="round" />
                ) : (
                  <rect x="6" y="6" width="88" height="88" fill={paper} stroke="#1a1209" strokeWidth="5" strokeLinejoin="round" />
                )}
              </svg>
              <small>{t(`paperShapes.${key}`, { defaultValue: key })}</small>
            </>
          ),
        }))}
      />
    </div>
  )
}

function Counts({ limits }: { limits: Catalog['limits'] }) {
  const { t } = useTranslation()
  const body = useComposer((s) => s.text.body)
  const strokes = useComposer((s) => s.strokes)
  const stickers = useComposer((s) => s.stickers.length)
  const used = pointsUsed(strokes)
  return (
    <dl className="cmp__counts">
      <div>
        <dt>{t('composer.counts.letters')}</dt>
        <dd>{limits.text_max - body.length}</dd>
      </div>
      <div>
        <dt>{t('composer.counts.strokes')}</dt>
        <dd>
          {strokes.length}/{limits.strokes_max}
        </dd>
      </div>
      <div>
        <dt>{t('composer.counts.stickers')}</dt>
        <dd>
          {stickers}/{limits.stickers_max}
        </dd>
      </div>
      <div>
        <dt>{t('composer.counts.ink')}</dt>
        <dd>
          <meter aria-label={t('composer.counts.ink')} min={0} max={limits.points_max} value={limits.points_max - used} low={limits.points_max * 0.15} optimum={limits.points_max} />
        </dd>
      </div>
    </dl>
  )
}
