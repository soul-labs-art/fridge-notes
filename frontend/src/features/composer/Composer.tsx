import { type CSSProperties, type ReactNode, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Eraser } from 'pixelarticons/react/Eraser.js'
import { Move } from 'pixelarticons/react/Move.js'
import { Pencil } from 'pixelarticons/react/Pencil.js'
import { Plus } from 'pixelarticons/react/Plus.js'
import { Shapes } from 'pixelarticons/react/Shapes.js'
import { Sticker } from 'pixelarticons/react/Sticker.js'
import { TextStartA } from 'pixelarticons/react/TextStartA.js'
import { Undo } from 'pixelarticons/react/Undo.js'

import { useCatalog } from '../../api/queries'
import type { Catalog } from '../../api/types'
import { Cutout } from '../../components/Cutout'
import { FridgeIcon } from '../../components/pixelIcons'
import { errorMessage } from '../../i18n'
import { BRUSH_SIZES, type Tool, useComposer } from '../../store/composer'
import { buildPalette } from '../fridge/palette'
import { paperShapeOf } from '../fridge/paperShapes'
import { CanvasEditor } from './CanvasEditor'
import { TEXTS_MAX, hasContent, totalChars } from './draft'
import { FontPicker, Swatches } from './FormatControls'
import { PickerPopup } from './PickerPopup'
import { SubmitError } from './SubmitError'
import { ShapeTray, StickerTray } from './Trays'
import { Win98Select } from './Win98Select'

const ICON = { width: 16, height: 16, 'aria-hidden': true, focusable: false } as const

/** The collapsible note composer (L24, L25): a Win98 window on the right, opened by the "New note" tab. */
export function Composer() {
  const phase = useComposer((s) => s.phase)
  const [closing, setClosing] = useState(false)
  useCollapseOutside(phase === 'open')
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = useComposer.subscribe((next, previous) => {
      if (next.phase === previous.phase) return
      clearTimeout(timer)
      if (next.phase === 'open') {
        setClosing(false)
      } else if (previous.phase === 'open' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setClosing(true)
        timer = setTimeout(() => setClosing(false), 160)
      }
    })
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [])
  return phase === 'open' || closing ? <ComposerWindow closing={phase !== 'open'} /> : null
}

/** Controls that keep the draft open, including both ways of interacting with the date window. */
const KEEP_COMPOSER_OPEN = '.cmp, .tip, dialog[open], .dtp, #clock-button, .credits a'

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

function ComposerWindow({ closing }: { closing: boolean }) {
  const { t } = useTranslation()
  const catalogQuery = useCatalog()

  return (
    <Cutout className={closing ? 'cmp cmp--closing' : 'cmp'}>
      <aside id="composer" className="window collage-window cmp__window" aria-labelledby="composer-title" tabIndex={-1}
        inert={closing} aria-hidden={closing || undefined}>
        <div className="title-bar">
          <FridgeIcon className="collage-window__icon" />
          <div className="title-bar-text">
            <h2 id="composer-title">{t('composer.title')}</h2>
          </div>
          <div className="cmp__title-controls">
            <button
            type="button"
            className="tbb"
            aria-label={t('composer.minimize')}
            data-tip={t('composer.minimize')}
            onClick={(event) => {
              if (event.detail === 0) useComposer.getState().close()
              else useComposer.getState().collapse()
            }}
          >
            <i aria-hidden="true" />
            </button>
            <i className="cmp__decoration" aria-hidden="true">□</i>
            <i className="cmp__decoration" aria-hidden="true">×</i>
          </div>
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
  const ink = useComposer((s) => s.ink)
  const paper = useComposer((s) => s.paper)
  const font = useComposer((s) => s.font)
  const textSelected = useComposer((s) => s.selection?.kind === 'text')

  return (
    <>
      <div className="cmp__cols">
        <div className="cmp__stage">
          <CanvasEditor catalog={catalog} />
        </div>
        <div className="cmp__side">
          <Tools />
          {!textSelected && (
            <Swatches items={catalog.inks} kind="ink" value={ink} onChange={useComposer.getState().setInk} />
          )}
          <Brushes />
          <Swatches items={catalog.papers} kind="paper" value={paper} onChange={useComposer.getState().setPaper} />
          <div className="cmp__selects">
            {!textSelected && <FontPicker fonts={catalog.fonts} value={font} />}
            <PaperShapePicker catalog={catalog} />
          </div>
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
      </div>
      <div className="cmp__send">
        <SubmitError />
        <button type="button" className="send chunk" disabled={!canPin} onClick={() => useComposer.getState().startPlacing()}>
          <FridgeIcon className="send__icon" />
          <span>{t('composer.pin')}</span>
        </button>
      </div>
    </>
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
    <div className="grp cmp__tools" role="group" aria-label={t('composer.tools')}>
      {TOOLS.map((item) => (
        <IconButton
          key={item.tool}
          label={item.label}
          icon={item.icon}
          pressed={tool === item.tool}
          onClick={() => useComposer.getState().setTool(item.tool)}
        />
      ))}
      <IconButton label={t('composer.undo')} icon={<Undo {...ICON} />} disabled={!canUndo} onClick={() => useComposer.getState().undo()} />
      <IconButton label={t('composer.addText')} icon={<TextBoxPlus />} disabled={!canAdd} onClick={addTextBox} />
    </div>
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

function PaperShapePicker({ catalog }: { catalog: Catalog }) {
  const { t } = useTranslation()
  const paperShape = useComposer((s) => s.paperShape)
  const palette = buildPalette(catalog)
  const paper = useComposer((s) => palette.papers[s.paper] ?? '#ffffff')
  return (
    <Win98Select
      label={t('composer.paperShape')}
      value={paperShape}
      onChange={(key) => useComposer.getState().setPaperShape(key)}
      options={catalog.paper_shapes.map((key) => ({
        value: key,
        content: (
          <>
            <svg className="cbx__shape" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d={paperShapeOf(key)?.path ?? 'M2 2H22V22H2Z'} fill={paper} stroke="#1a1209" strokeWidth="1.4" strokeLinejoin="round" />
            </svg>
            <small>{t(`paperShapes.${key}`, { defaultValue: key })}</small>
          </>
        ),
      }))}
    />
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
