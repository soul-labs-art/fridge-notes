import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { useCatalog, useFridge, useNotes } from '../../api/queries'
import { useNow } from '../../hooks/useNow'
import { errorMessage } from '../../i18n'
import { createCursorSender, sendCursor } from '../../realtime/cursors'
import { finishLeaving, retire } from '../../realtime/notes'
import { useFridgeView } from '../../store/fridgeView'
import { useComposer } from '../../store/composer'
import { type Leaving, useRealtime } from '../../store/realtime'
import { useTimeTravel } from '../../store/timeTravel'
import { capture } from '../composer/canvas'
import { Placement } from '../composer/Placement'
import { isExpired } from './ageing'
import { DoorScraps } from './DoorScraps'
import { FridgeBackdrop } from './FridgeBackdrop'
import { GhostCursors } from './GhostCursors'
import { NOTE_SCALE } from './geometry'
import { NoteView } from './NoteView'
import { buildPalette } from './palette'
import { toLocal } from '../../ui/scale'
import { DOOR, PAN_STEP, PAN_STEP_FAST, ZOOM_STEP, hoverScale, pointerToDoor } from './view'

/** setTimeout cannot wait longer than this (a signed 32-bit number of milliseconds). */
const MAX_TIMER_MS = 2 ** 31 - 1
const NOTHING_LEAVING: Record<string, Leaving> = {}

type Vars = CSSProperties & Record<`--${string}`, string | number>
type Point = { x: number; y: number }

interface Gesture {
  pointers: Map<number, Point>
  last: Point
  moved: boolean
  pinch?: { distance: number; zoom: number }
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** The whole fridge: photo, door and notes inside a world you can zoom and pan (S16, S19). */
export function FridgeViewport() {
  const { t } = useTranslation()
  const notesQuery = useNotes()
  const fridgeQuery = useFridge()
  const catalogQuery = useCatalog()
  const palette = useMemo(() => buildPalette(catalogQuery.data), [catalogQuery.data])
  const liveNow = useNow()
  // In a memory the clock stands at the instant travelled to: ageing and expiry are as they were then.
  const at = useTimeTravel((s) => s.at)
  const past = at !== null
  const placing = useComposer((s) => s.phase === 'placing')
  const now = at ? Date.parse(at) : liveNow
  const ref = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture>({ pointers: new Map(), last: { x: 0, y: 0 }, moved: false })
  const zoom = useFridgeView((s) => s.zoom)
  const tx = useFridgeView((s) => s.tx)
  const ty = useFridgeView((s) => s.ty)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => ({ w: el.clientWidth, h: el.clientHeight })
    const { attach, resize } = useFridgeView.getState()
    attach(measure())
    const onResize = () => resize(measure())
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize)
    observer?.observe(el)
    window.addEventListener('resize', onResize)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', onResize)
    }
  }, [])

  // React registers wheel listeners as passive, which cannot stop the page from scrolling.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const box = el.getBoundingClientRect()
      const dy = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
      const rate = event.ctrlKey ? 0.012 : 0.0016
      useFridgeView.getState().zoomBy(Math.exp(-dy * rate), toLocal(event.clientX - box.left), toLocal(event.clientY - box.top))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const queryClient = useQueryClient()
  const liveLeaving = useRealtime((s) => s.leaving)
  // Nothing falls, fades or expires in a memory.
  const leaving = past ? NOTHING_LEAVING : liveLeaving

  // A note that is leaving stays until its animation ends, even if its time is up meanwhile.
  const notes = useMemo(
    () =>
      (notesQuery.data?.notes ?? [])
        .filter((note) => past || leaving[note.id] || !isExpired(note, now))
        .sort((a, b) => a.z - b.z),
    [notesQuery.data, now, leaving, past],
  )

  // Every note falls when its own time is up (L34): the clients schedule it, the server never announces it.
  useEffect(() => {
    if (past) return
    const timers = (notesQuery.data?.notes ?? []).flatMap((note) => {
      const wait = Date.parse(note.expires_at) - Date.now()
      return wait > 0 && wait < MAX_TIMER_MS ? [setTimeout(() => retire(queryClient, note.id, 'fall'), wait)] : []
    })
    return () => timers.forEach(clearTimeout)
  }, [notesQuery.data, queryClient, past])

  const gone = useCallback((id: string) => finishLeaving(queryClient, id), [queryClient])

  // Where the pointer is on the fridge door, 0-1, for the other visitors' ghost cursors. Off the door: nothing.
  const cursor = useMemo(() => createCursorSender((x, y) => void sendCursor(x, y)), [])
  useEffect(() => () => cursor.stop(), [cursor])
  const trackCursor = (event: PointerEvent<HTMLDivElement>) => {
    if (past) return
    const { x, y } = pointerToDoor(useFridgeView.getState(), event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY)
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) cursor.move(Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000)
    else cursor.stop()
  }

  const error = notesQuery.error ?? fridgeQuery.error
  // Notes wait for the catalog so they never flash in the fallback colours; a failed catalog just keeps them.
  const loading = !error && (notesQuery.isPending || catalogQuery.isPending)
  const empty = !error && !loading && notesQuery.isSuccess && notes.length === 0

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key, ctrlKey, metaKey, altKey, shiftKey, target, currentTarget } = event
    if (ctrlKey || metaKey || altKey) return
    const view = useFridgeView.getState()
    const onRegion = target === currentTarget
    const onNote = target instanceof Element && target.closest('.note') !== null
    const step = shiftKey ? PAN_STEP_FAST : PAN_STEP
    // The world moves opposite to the arrow, like scrolling.
    const pans: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    }
    if (onRegion && Object.hasOwn(pans, key)) {
      event.preventDefault()
      view.pan(...pans[key])
    } else if (onRegion || onNote) {
      if (key === '+' || key === '=') view.zoomBy(ZOOM_STEP)
      else if (key === '-' || key === '_') view.zoomBy(1 / ZOOM_STEP)
      else if (key === '0') view.fit()
      else return
      event.preventDefault()
    }
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button > 0 || (event.target instanceof Element && event.target.closest('button, a'))) return
    const g = gesture.current
    g.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    g.last = { x: event.clientX, y: event.clientY }
    g.moved = false
    if (g.pointers.size === 2) {
      const [a, b] = [...g.pointers.values()]
      g.pinch = { distance: distance(a, b), zoom: useFridgeView.getState().zoom }
    }
    capture(event.currentTarget, event.pointerId)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    trackCursor(event)
    const g = gesture.current
    if (!g.pointers.has(event.pointerId)) return
    g.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const view = useFridgeView.getState()
    if (g.pointers.size >= 2 && g.pinch) {
      const [a, b] = [...g.pointers.values()]
      const box = event.currentTarget.getBoundingClientRect()
      const target = (g.pinch.zoom * distance(a, b)) / g.pinch.distance
      view.zoomBy(target / view.zoom, toLocal((a.x + b.x) / 2 - box.left), toLocal((a.y + b.y) / 2 - box.top))
      g.moved = true
      return
    }
    if (!g.moved && Math.hypot(event.clientX - g.last.x, event.clientY - g.last.y) < 4) return
    g.moved = true
    ref.current?.classList.add('fv--panning')
    view.pan(toLocal(event.clientX - g.last.x), toLocal(event.clientY - g.last.y))
    g.last = { x: event.clientX, y: event.clientY }
  }

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    const wasPanning = g.pointers.delete(event.pointerId)
    g.pinch = undefined
    const [rest] = [...g.pointers.values()]
    if (rest) g.last = rest
    else ref.current?.classList.remove('fv--panning')
    if (!wasPanning || rest || g.moved || event.type !== 'pointerup') return
    const draft = useComposer.getState()
    if (draft.phase !== 'placing' || draft.submitting) return
    const { x, y } = pointerToDoor(useFridgeView.getState(), event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY)
    if (x < 0 || x > 1 || y < 0 || y > 1) return
    draft.moveDoor(x, y)
    event.currentTarget.querySelector<HTMLElement>('.placement')?.focus({ preventScroll: true })
  }

  // --inv keeps things that must stay readable (ghost cursors) at their screen size whatever the zoom.
  const style: Vars = { '--hs': hoverScale(zoom).toFixed(2), '--inv': (1 / zoom).toFixed(3) }

  return (
    <div
      ref={ref}
      id="fridge"
      className={`fv${past ? ' fv--memory' : ''}${placing ? ' fv--placing' : ''}`}
      style={style}
      tabIndex={0}
      role="region"
      aria-label={t('fridge.region')}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onPointerLeave={() => cursor.stop()}
      onScroll={(event) => {
        // Focusing an off-screen note makes the browser scroll this clipped box; the store pans instead.
        event.currentTarget.scrollLeft = 0
        event.currentTarget.scrollTop = 0
      }}
    >
      <div
        className="world"
        data-world
        style={{
          transform: `translate(${Math.round(tx * 100) / 100}px, ${Math.round(ty * 100) / 100}px) scale(${zoom.toFixed(4)})`,
        }}
      >
        <FridgeBackdrop />
        <section
          className="door"
          aria-labelledby="door-heading"
          style={
            {
              left: DOOR.x,
              top: DOOR.y,
              width: DOOR.w,
              height: DOOR.h,
              '--sc': NOTE_SCALE,
              '--shaped-layer': notes.length,
              '--zraise': notes.length * 2 + 10,
            } as Vars
          }
        >
          <h2 id="door-heading" className="vh">
            {t('fridge.heading')}
          </h2>
          <DoorScraps />
          <div className="door__notes" inert={placing}>
            {!catalogQuery.isPending &&
              notes.map((note, rank) => (
                <NoteView
                  key={note.id}
                  note={note}
                  rank={rank}
                  now={now}
                  palette={palette}
                  leaving={leaving[note.id]}
                  readOnly={past}
                  onGone={gone}
                />
              ))}
          </div>
          <Placement rank={notes.length} now={now} palette={palette} />
          {!past && <GhostCursors />}
        </section>
      </div>
      {loading && (
        <p className="fv__slip" role="status">
          {t('fridge.loading')}
        </p>
      )}
      {empty && !placing && (
        <p className="fv__slip" role="status">
          {past ? t('travel.empty') : t('fridge.empty')}
        </p>
      )}
      {error && (
        <div className="fv__slip fv__slip--error" role="alert">
          <p>{errorMessage(t, error)}</p>
          <button
            type="button"
            className="chunk"
            onClick={() => {
              void notesQuery.refetch()
              void fridgeQuery.refetch()
            }}
          >
            {t('fridge.retry')}
          </button>
        </div>
      )}
    </div>
  )
}
