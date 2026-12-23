import { useQueryClient } from '@tanstack/react-query'
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown } from 'pixelarticons/react/ArrowDown.js'
import { ArrowLeft } from 'pixelarticons/react/ArrowLeft.js'
import { ArrowRight } from 'pixelarticons/react/ArrowRight.js'
import { ArrowUp } from 'pixelarticons/react/ArrowUp.js'
import { Close } from 'pixelarticons/react/Close.js'
import { Reload } from 'pixelarticons/react/Reload.js'

import { useCatalog } from '../../api/queries'
import type { Note } from '../../api/types'
import { useComposer } from '../../store/composer'
import { useFridgeView } from '../../store/fridgeView'
import { NoteView } from '../fridge/NoteView'
import { noteHalfSize } from '../fridge/geometry'
import type { Palette } from '../fridge/palette'
import { PAPER_SHAPES } from '../fridge/paperShapes'
import { DOOR } from '../fridge/view'
import { toLocal } from '../../ui/scale'
import { capture } from './canvas'
import { DOOR_NUDGE, DOOR_TURN, buildNoteIn } from './draft'
import { backToComposer, nudgeNote, pinNote, turnNote } from './pinning'
import { SubmitError } from './SubmitError'

type Vars = CSSProperties & Record<`--${string}`, string | number>

const ICON = { width: 16, height: 16, 'aria-hidden': true, focusable: false } as const
const pct = (v: number) => `${Math.round(v * 10000) / 100}%`
const WEEK = 7 * 24 * 3_600_000

/** The rotation the API allows, from the catalog (the composer cannot be open without it). */
const useRotationMax = () => useCatalog().data?.limits.rotation_max ?? 12

interface Props {
  /** Number of notes already on the door: the note being placed hangs on top of them. */
  rank: number
  now: number
  palette: Palette
}

/**
 * The note being placed, on the zoomable door: the real NoteView of the draft, with a transparent handle on top that
 * follows the pointer (mouse, touch or pen), arrow keys and [ ] (WCAG 2.5.7), and an obvious "✓ Pin here" on the note.
 */
export function Placement(props: Props) {
  const placing = useComposer((s) => s.phase === 'placing')
  return placing ? <PlacedNote {...props} /> : null
}

function PlacedNote({ rank, now, palette }: Props) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const rotationMax = useRotationMax()
  const draft = useComposer()
  const zoom = useFridgeView((s) => s.zoom)
  const panY = useFridgeView((s) => s.ty)
  const viewportHeight = useFridgeView((s) => s.viewport.h)
  const handle = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; from: { x: number; y: number } } | null>(null)
  const turning = useRef<{ pointer: number; from: number; rotation: number } | null>(null)
  const { door, submitting, retryIn } = draft
  const shaped = Object.hasOwn(PAPER_SHAPES, draft.paperShape)
  const half = noteHalfSize(shaped)
  const radians = door.rotation * Math.PI / 180
  const lowerEdge = panY + zoom * (DOOR.y + door.y * DOOR.h
    + Math.abs(Math.sin(radians)) * half.w + Math.cos(radians) * half.h)
  const above = viewportHeight - lowerEdge < 68

  useEffect(() => handle.current?.focus(), [])

  const note: Note = {
    ...buildNoteIn(draft, door),
    id: 'draft',
    z: 0,
    created_at: new Date(now).toISOString(),
    expires_at: new Date(now + WEEK).toISOString(),
    like_count: 0,
    liked: false,
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button > 0) return
    // The fridge underneath pans on a press; this one belongs to the note.
    event.stopPropagation()
    if ((event.target as Element).closest('button')) return
    event.currentTarget.focus()
    capture(event.currentTarget, event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, from: { x: door.x, y: door.y } }
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const scale = useFridgeView.getState().zoom
    useComposer
      .getState()
      .moveDoor(
        d.from.x + toLocal(event.clientX - d.x) / scale / DOOR.w,
        d.from.y + toLocal(event.clientY - d.y) / scale / DOOR.h,
      )
  }

  /**
   * Where the pointer is round the note's centre, in degrees. The centre and the pointer are both screen pixels, so
   * the page's scale cancels out: only the direction matters.
   */
  const angleOf = (event: PointerEvent) => {
    const box = handle.current?.getBoundingClientRect()
    if (!box) return 0
    return (Math.atan2(event.clientY - (box.top + box.bottom) / 2, event.clientX - (box.left + box.right) / 2) * 180) / Math.PI
  }

  const onTurnDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button > 0) return
    // The fridge underneath pans on a press, and the note drags on one: this press only turns.
    event.stopPropagation()
    event.currentTarget.focus()
    capture(event.currentTarget, event.pointerId)
    turning.current = { pointer: event.pointerId, from: angleOf(event), rotation: door.rotation }
  }

  const onTurnMove = (event: PointerEvent<HTMLButtonElement>) => {
    const t = turning.current
    if (!t || t.pointer !== event.pointerId) return
    // The sweep since the press, taken the short way round.
    const swept = ((angleOf(event) - t.from + 540) % 360) - 180
    useComposer.getState().setDoorRotation(t.rotation + swept, rotationMax)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey) return
    const step = event.shiftKey ? DOOR_NUDGE.large : DOOR_NUDGE.small
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    if (Object.hasOwn(moves, event.key)) nudgeNote(...moves[event.key])
    else if (event.key === '[') turnNote(-DOOR_TURN, rotationMax)
    else if (event.key === ']') turnNote(DOOR_TURN, rotationMax)
    else if (event.key === 'Enter') void pinNote(queryClient)
    else return
    event.preventDefault()
  }

  const style: Vars = {
    left: pct(door.x),
    top: pct(door.y),
    '--r': `${door.rotation}deg`,
    '--z': rank * 2 + 30,
    // Buttons on the note keep their on-screen size whatever the zoom.
    '--inv': (1 / zoom).toFixed(4),
    '--bubble-gap': `${12 / zoom}px`,
  }

  return (
    <>
      <div className="placement__preview" aria-hidden="true" inert>
        <NoteView note={note} rank={rank} now={now} palette={palette} staticNote />
      </div>
      <div
        ref={handle}
        className={shaped ? 'placement placement--shaped' : 'placement'}
        role="group"
        aria-label={t('place.note')}
        aria-busy={submitting}
        tabIndex={0}
        style={style}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={onKeyDown}
      >
        <button
          type="button"
          className="placement__rotate"
          aria-label={t('place.rotate')}
          data-tip={t('place.rotate')}
          onPointerDown={onTurnDown}
          onPointerMove={onTurnMove}
          onPointerUp={() => (turning.current = null)}
          onPointerCancel={() => (turning.current = null)}
          onLostPointerCapture={() => (turning.current = null)}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            event.stopPropagation()
            turnNote(event.key === 'ArrowLeft' ? -DOOR_TURN : DOOR_TURN, rotationMax)
          }}
        >
          <Reload {...ICON} />
        </button>
        <div className={`placement__bubble${above ? ' placement__bubble--above' : ''}`}>
          <button type="button" className="chunk placement__ok" data-tip={t('place.confirmTip')} disabled={submitting || retryIn > 0} onClick={() => void pinNote(queryClient)}>
            {t('place.confirm')}
          </button>
        </div>
      </div>
    </>
  )
}

/** Screen-fixed controls while placing: the same moves as dragging, one press at a time, and the way back. */
export function PlacementBar() {
  const placing = useComposer((s) => s.phase === 'placing')
  return placing ? <PlacementControls /> : null
}

function PlacementControls() {
  const { t } = useTranslation()
  const rotationMax = useRotationMax()
  const step = DOOR_NUDGE.small

  // Escape goes back to the composer from anywhere on the page.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') backToComposer()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  const button = (label: string, icon: ReactNode, onClick: () => void) => (
    <button type="button" className="tool" aria-label={label} data-tip={label} onClick={onClick}>
      {icon}
    </button>
  )

  return (
    <div className="pbar" role="group" aria-label={t('place.group')}>
      <p className="pbar__hint">{t('place.hint')}</p>
      <div className="pbar__row">
        {button(t('move.left'), <ArrowLeft {...ICON} />, () => nudgeNote(-step, 0))}
        {button(t('move.up'), <ArrowUp {...ICON} />, () => nudgeNote(0, -step))}
        {button(t('move.down'), <ArrowDown {...ICON} />, () => nudgeNote(0, step))}
        {button(t('move.right'), <ArrowRight {...ICON} />, () => nudgeNote(step, 0))}
        <span className="grp__gap" aria-hidden="true" />
        {button(t('move.rotateLeft'), <Reload {...ICON} className="flip" />, () => turnNote(-DOOR_TURN, rotationMax))}
        {button(t('move.rotateRight'), <Reload {...ICON} />, () => turnNote(DOOR_TURN, rotationMax))}
        <span className="grp__gap" aria-hidden="true" />
        <button type="button" className="tool tool--text" data-tip={t('place.cancelTip')} onClick={backToComposer}>
          <Close {...ICON} />
          <span>{t('place.cancel')}</span>
        </button>
      </div>
      <SubmitError />
    </div>
  )
}
