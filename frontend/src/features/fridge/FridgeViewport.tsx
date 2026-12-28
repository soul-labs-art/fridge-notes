import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  memo,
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
import { FridgeBackdrop } from './FridgeBackdrop'
import { FridgeMagnets } from './FridgeMagnets'
import { GhostCursors } from './GhostCursors'
import { NOTE_SCALE } from './geometry'
import { NoteView } from './NoteView'
import { buildPalette } from './palette'
import { toLocal } from '../../ui/scale'
import { tapFridgeNote } from './useReveal'
import { DOOR, PAN_STEP, PAN_STEP_FAST, ZOOM_STEP, pointerToDoor, type View } from './view'

/** setTimeout cannot wait longer than this (a signed 32-bit number of milliseconds). */
const MAX_TIMER_MS = 2 ** 31 - 1
/** A wheel zoom is over after this long without a step. */
const WHEEL_REST_MS = 140
const NOTHING_LEAVING: Record<string, Leaving> = {}

type Vars = CSSProperties & Record<`--${string}`, string | number>
type Point = { x: number; y: number }

interface Gesture {
  pointers: Map<number, Point>
  last: Point
  moved: boolean
  frame?: number
  pinchDistance?: number
  cursor?: Point
  box?: { left: number; top: number }
  note?: string
  touch?: boolean
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const midpoint = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })

/** The whole fridge: photo, door and notes inside a world you can zoom and pan (S16, S19). */
export const FridgeViewport = memo(function FridgeViewport() {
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
  const world = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture>({ pointers: new Map(), last: { x: 0, y: 0 }, moved: false })

  useLayoutEffect(() => {
    const scene = world.current
    if (!scene) return
    // Move one layer without rerendering the fridge, its notes or the live cursors.
    const paint = ({ zoom, tx, ty }: View, previous?: View) => {
      if (!previous || zoom !== previous.zoom || tx !== previous.tx || ty !== previous.ty) {
        scene.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${zoom})`
      }
    }
    paint(useFridgeView.getState())
    return useFridgeView.subscribe(paint)
  }, [])

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => ({ w: el.clientWidth, h: el.clientHeight })
    const { attach, resize } = useFridgeView.getState()
    attach(measure())
    const onResize = () => {
      if (gesture.current.pointers.size) gesture.current.box = el.getBoundingClientRect()
      resize(measure())
    }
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
    let rest: ReturnType<typeof setTimeout> | undefined
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      // While the wheel turns the painted fridge is only scaled; it is drawn sharp again once the wheel rests.
      el.classList.add('fv--zooming')
      clearTimeout(rest)
      rest = setTimeout(() => el.classList.remove('fv--zooming'), WHEEL_REST_MS)
      const box = el.getBoundingClientRect()
      const dy = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY
      const rate = event.ctrlKey ? 0.012 : 0.0016
      useFridgeView.getState().zoomBy(Math.exp(-dy * rate), toLocal(event.clientX - box.left), toLocal(event.clientY - box.top))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      clearTimeout(rest)
      el.removeEventListener('wheel', onWheel)
    }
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
  const trackCursor = (point: Point, box: { left: number; top: number }) => {
    if (past) return
    const { x, y } = pointerToDoor(useFridgeView.getState(), box, point.x, point.y)
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) cursor.move(Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000)
    else cursor.stop()
  }

  const error = (!notesQuery.data && notesQuery.error) || (!fridgeQuery.data && fridgeQuery.error)
  // Notes wait for the catalog during the first load. If fetching it fails, show them with the default palette.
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

  const flushGesture = (element: HTMLDivElement) => {
    const g = gesture.current
    if (g.frame === undefined) return
    cancelAnimationFrame(g.frame)
    g.frame = undefined
    const [a, b] = g.pointers.values()
    if (!a) return
    const view = useFridgeView.getState()
    const box = g.box
    if (b && box) {
      const center = midpoint(a, b)
      const gap = Math.max(1, distance(a, b))
      view.zoomBy(gap / (g.pinchDistance ?? gap), toLocal(g.last.x - box.left), toLocal(g.last.y - box.top), {
        x: toLocal(center.x - g.last.x),
        y: toLocal(center.y - g.last.y),
      })
      g.pinchDistance = gap
      g.last = center
    } else if (g.moved || distance(a, g.last) >= 4) {
      g.moved = true
      if (!g.touch) element.classList.add('fv--panning')
      view.pan(toLocal(a.x - g.last.x), toLocal(a.y - g.last.y))
      g.last = a
    }
    if (box && g.cursor) trackCursor(g.cursor, box)
  }

  useEffect(() => {
    const active = gesture.current
    const outside = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) tapFridgeNote(null)
    }
    document.addEventListener('pointerdown', outside)
    return () => {
      if (active.frame !== undefined) cancelAnimationFrame(active.frame)
      document.removeEventListener('pointerdown', outside)
      tapFridgeNote(null)
    }
  }, [])

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button > 0 || (event.target instanceof Element && event.target.closest('button, a'))) return
    const g = gesture.current
    if (g.pointers.size >= 2) return
    flushGesture(event.currentTarget)
    if (!g.pointers.size) {
      g.box = event.currentTarget.getBoundingClientRect()
      g.touch = event.pointerType === 'touch'
      g.note = event.target instanceof Element
        ? event.target.closest<HTMLElement>('[data-tap-note]')?.dataset.tapNote
        : undefined
    }
    // A touch that starts on a note can become a drag. Delay focus and reveal until it is a tap.
    if (g.touch) event.preventDefault()
    const point = { x: event.clientX, y: event.clientY }
    g.pointers.set(event.pointerId, point)
    const [a, b] = g.pointers.values()
    g.moved = Boolean(b)
    if (b) {
      g.last = midpoint(a, b)
      g.pinchDistance = Math.max(1, distance(a, b))
      if (!g.touch) event.currentTarget.classList.add('fv--panning')
    } else g.last = point
    capture(event.currentTarget, event.pointerId)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    const element = event.currentTarget
    const point = { x: event.clientX, y: event.clientY }
    if (!g.pointers.has(event.pointerId)) {
      if (!past && !g.pointers.size) trackCursor(point, element.getBoundingClientRect())
      return
    }
    g.pointers.set(event.pointerId, point)
    g.cursor = point
    g.frame ??= requestAnimationFrame(() => flushGesture(element))
  }

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current
    if (!g.pointers.has(event.pointerId)) return
    flushGesture(event.currentTarget)
    g.pointers.delete(event.pointerId)
    g.pinchDistance = undefined
    g.cursor = undefined
    const [rest] = g.pointers.values()
    if (rest) g.last = rest
    else {
      g.box = undefined
      if (!g.touch) event.currentTarget.classList.remove('fv--panning')
    }
    if (rest || g.moved || event.type !== 'pointerup') return
    const draft = useComposer.getState()
    if (draft.phase !== 'placing') {
      if (g.touch) tapFridgeNote(g.note ?? null)
      return
    }
    if (draft.submitting) return
    const { x, y } = pointerToDoor(useFridgeView.getState(), event.currentTarget.getBoundingClientRect(), event.clientX, event.clientY)
    if (x < 0 || x > 1 || y < 0 || y > 1) return
    draft.moveDoor(x, y)
    event.currentTarget.querySelector<HTMLElement>('.placement')?.focus({ preventScroll: true })
  }

  return (
    <div
      ref={ref}
      id="fridge"
      className={`fv${past ? ' fv--memory' : ''}${placing ? ' fv--placing' : ''}`}
      tabIndex={0}
      role="region"
      aria-label={t('fridge.region')}
      // The first notes and the catalog are in (or failed): the page reveals the whole scene at once (main.tsx).
      data-ready={loading ? undefined : 'true'}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
      onPointerLeave={() => cursor.stop()}
      onScroll={(event) => {
        // Focusing an off-screen note makes the browser scroll this clipped box; the store pans instead.
        event.currentTarget.scrollLeft = 0
        event.currentTarget.scrollTop = 0
      }}
    >
      <div
        ref={world}
        className="world"
        data-world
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
          <FridgeMagnets />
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
                if (notesQuery.error) void notesQuery.refetch()
                if (fridgeQuery.error) void fridgeQuery.refetch()
            }}
          >
            {t('fridge.retry')}
          </button>
        </div>
      )}
    </div>
  )
})
