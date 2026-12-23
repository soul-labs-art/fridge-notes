import { type CSSProperties, type ReactNode, useEffect } from 'react'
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
import { BRUSH_SIZES, type Tool, useComposer } from '../../store/composer'
import { fontFor } from '../fridge/fonts'
import { buildPalette } from '../fridge/palette'
import { PAPER_SHAPES } from '../fridge/paperShapes'
import { CanvasEditor } from './CanvasEditor'
import { NUDGE, SCALE_STEP, TEXTS_MAX, TURN, hasContent, totalChars } from './draft'
import { PickerPopup } from './PickerPopup'
import { SubmitError } from './SubmitError'
import { ShapeTray, StickerTray } from './Trays'
import { Win98Select } from './Win98Select'

const ICON = { width: 16, height: 16, 'aria-hidden': true, focusable: false } as const

/** The collapsible note composer (L24, L25): a Win98 window on the right, opened by the "New note" tab. */
export function Composer() {
  const phase = useComposer((s) => s.phase)
  useCollapseOutside(phase === 'open')
  return phase === 'closed' ? null : <ComposerWindow placing={phase === 'placing'} />
}

/** Controls that keep the draft open, including both ways of interacting with the date window. */
const KEEP_COMPOSER_OPEN = '.cmp, .tip, dialog[open], .dtp, #clock-button'

/**
 * While the panel is open (not while the note is being placed): a press outside it puts it away to its tab, a click on
 * the fridge, say, and so does Escape. The draft stays either way (S26). A press does not take the keyboard to the tab;
 * Escape does, because that is where a keyboard user comes from. A list or tooltip that is open takes the first Escape.
 */
function useCollapseOutside(active: boolean) {
  useEffect(() => {
    if (!active) return
    const keepsOpen = (target: EventTarget | null) => target instanceof Element && target.closest(KEEP_COMPOSER_OPEN) !== null
    const onPointerDown = (event: PointerEvent) => {
      if (event.button === 0 && !keepsOpen(event.target)) useComposer.getState().collapse()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      const inDialog = event.target instanceof Element && event.target.closest('dialog[open]') !== null
      if (event.key === 'Escape' && !event.defaultPrevented && !inDialog) useComposer.getState().close()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [active])
}

function ComposerWindow({ placing }: { placing: boolean }) {
  const { t } = useTranslation()
  const catalogQuery = useCatalog()

  return (
    <Cutout className="cmp">
      <aside id="composer" className="window cmp__window" aria-labelledby="composer-title" aria-hidden={placing || undefined} inert={placing}>
        <div className="title-bar">
          <FridgeIcon className="cmp__title-icon" />
          <div className="title-bar-text">
            <h2 id="composer-title">{t('composer.title')}</h2>
          </div>
          <div className="cmp__title-controls">
            <button
            type="button"
            className="tbb"
            aria-label={t('composer.minimize')}
            data-tip={t('composer.minimize')}
            onClick={() => useComposer.getState().close()}
          >
            <i aria-hidden="true" />
            </button>
            <i className="cmp__decoration" aria-hidden="true">□</i>
            <i className="cmp__decoration" aria-hidden="true">×</i>
          </div>
        </div>
        <div className={`window-body cmp__body${placing ? ' cmp__body--dim' : ''}`}>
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
        <Swatches catalog={catalog} kind="ink" />
        <Brushes />
        <Swatches catalog={catalog} kind="paper" />
        <Selects catalog={catalog} />
      </div>
      <div className="cmp__pickers">
          <PickerPopup label={t('composer.shapes')} icon={<Shapes {...ICON} />}>
            {(close) => <ShapeTray catalog={catalog} close={close} />}
          </PickerPopup>
          <PickerPopup label={t('composer.stickers')} icon={<Sticker {...ICON} />}>
            {(close) => <StickerTray catalog={catalog} close={close} />}
          </PickerPopup>
        <Counts limits={limits} />
      </div>
      <div className="cmp__send">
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
    <button type="button" className="tool" aria-label={label} data-tip={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      {icon}
    </button>
  )
}

/** A new text box, and the keyboard in it. */
function addTextBox() {
  if (!useComposer.getState().addText()) return
  // After React has drawn the new box.
  setTimeout(() => {
    const boxes = document.querySelectorAll<HTMLTextAreaElement>('#note-canvas textarea')
    boxes[boxes.length - 1]?.focus()
  })
}

/** The text tool's "A" with a plus: add another box. */
function TextBoxPlus() {
  return (
    <span className="tool__stack" aria-hidden="true">
      <TextStartA {...ICON} />
      <Plus width={9} height={9} aria-hidden="true" focusable={false} className="tool__plus" />
    </span>
  )
}

function Tools() {
  const { t } = useTranslation()
  const tool = useComposer((s) => s.tool)
  const canUndo = useComposer((s) => s.history.length > 0)
  const canAdd = useComposer((s) => s.texts.length < TEXTS_MAX)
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
      <IconButton label={t('composer.addText')} icon={<TextBoxPlus />} disabled={!canAdd} onClick={addTextBox} />
    </div>
  )
}

/** Move, turn, resize and remove whatever is selected: the same moves as dragging, one press at a time (WCAG 2.5.7). */
function SelectionBar() {
  const { t } = useTranslation()
  const selection = useComposer((s) => s.selection)
  const object = selection !== null
  const state = useComposer.getState
  const nudge = (dx: number, dy: number) => () => state().nudgeSelection(dx * NUDGE.small, dy * NUDGE.small)
  return (
    <div className="grp selbar" role="group" aria-label={t('composer.selection.group')}>
      <IconButton label={t('move.left')} icon={<ArrowLeft {...ICON} />} disabled={!selection} onClick={nudge(-1, 0)} />
      <IconButton label={t('move.up')} icon={<ArrowUp {...ICON} />} disabled={!selection} onClick={nudge(0, -1)} />
      <IconButton label={t('move.down')} icon={<ArrowDown {...ICON} />} disabled={!selection} onClick={nudge(0, 1)} />
      <IconButton label={t('move.right')} icon={<ArrowRight {...ICON} />} disabled={!selection} onClick={nudge(1, 0)} />
      <span className="grp__gap" aria-hidden="true" />
      <IconButton label={t('move.rotateLeft')} icon={<Reload {...ICON} className="flip" />} disabled={!object} onClick={() => state().turnSelection(-TURN)} />
      <IconButton label={t('move.rotateRight')} icon={<Reload {...ICON} />} disabled={!object} onClick={() => state().turnSelection(TURN)} />
      <IconButton label={t('composer.selection.smaller')} icon={<Minus {...ICON} />} disabled={!selection} onClick={() => state().scaleSelection(-SCALE_STEP)} />
      <IconButton label={t('composer.selection.larger')} icon={<Plus {...ICON} />} disabled={!selection} onClick={() => state().scaleSelection(SCALE_STEP)} />
      <IconButton label={t('composer.selection.remove')} icon={<Trash {...ICON} />} disabled={!object} onClick={() => state().removeSelection()} />
    </div>
  )
}

function Swatches({ catalog, kind }: { catalog: Catalog; kind: 'ink' | 'paper' }) {
  const { t } = useTranslation()
  const ink = useComposer((s) => s.ink)
  const paper = useComposer((s) => s.paper)
  const swatch = (name: 'ink' | 'paper', key: string, color: string, checked: boolean, choose: () => void) => {
    const label = t(`${name}s.${key}`, { defaultValue: key })
    return (
      <label key={key} className="sw" data-tip={label} style={{ '--c': color } as CSSProperties}>
        <input type="radio" name={name} value={key} checked={checked} onChange={choose} />
        <i aria-hidden="true" />
        <span className="vh">{label}</span>
      </label>
    )
  }
  return (
    <fieldset className="grp">
      <legend className="vh">{t(`composer.${kind}`)}</legend>
      {kind === 'ink'
        ? catalog.inks.map((i) => swatch('ink', i.key, i.color, ink === i.key, () => useComposer.getState().setInk(i.key)))
        : catalog.papers.map((p) => swatch('paper', p.key, p.color, paper === p.key, () => useComposer.getState().setPaper(p.key)))}
    </fieldset>
  )
}

function Brushes() {
  const { t } = useTranslation()
  const selected = useComposer((s) => s.brush)
  return (
    <fieldset className="grp cmp__brushes">
      <legend className="vh">{t('composer.brush')}</legend>
      {BRUSH_SIZES.map((size, index) => (
        <label className="sw cmp__brush" key={size} data-tip={t(`composer.brushSizes.${size}`)} style={{ '--brush-dot': `${[5, 9, 14][index]}px` } as CSSProperties}>
          <input type="radio" name="brush" checked={size === selected} onChange={() => useComposer.getState().setBrush(size)} />
          <i aria-hidden="true" />
          <span className="vh">{t(`composer.brushSizes.${size}`)}</span>
        </label>
      ))}
    </fieldset>
  )
}

/** "caveat", "patrick-hand" -> "Caveat", "Patrick Hand": the catalog slug names the family. */
const fontLabel = (slug: string) => slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')

/** The silhouette's polygon (CSS percent) as SVG points on a 100 x 100 box. */
const outline = (clip: string) => clip.slice(clip.indexOf('(') + 1, -1).replaceAll('%', '').replaceAll(', ', ' ').replaceAll(',', ' ')

function Selects({ catalog }: { catalog: Catalog }) {
  const { t } = useTranslation()
  const font = useComposer((s) => s.font)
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
  const used = useComposer((s) => totalChars(s.texts))
  const strokes = useComposer((s) => s.strokes.length)
  const stickers = useComposer((s) => s.stickers.length)
  return (
    <dl className="cmp__counts">
      <div>
        <dt className="vh">{t('composer.counts.stickers')}</dt>
        <dd>
          {stickers}/{limits.stickers_max}
        </dd>
      </div>
      <div className="vh">
        <dt>{t('composer.counts.strokes')}</dt>
        <dd>{strokes}/{limits.strokes_max}</dd>
      </div>
      <div className="cmp__letters">
        <Pencil {...ICON} />
        <dt className="vh">{t('composer.counts.letters')}</dt>
        <dd>{limits.text_max - used}</dd>
      </div>
    </dl>
  )
}
