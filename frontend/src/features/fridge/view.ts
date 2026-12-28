/** Pure geometry of the zoomable fridge view; the store applies it, the tests drive it through the UI. */

import { toLocal } from '../../ui/scale'

/** The collage world: the fridge photo plus its margins and floor. Door notes live inside DOOR. */
export const WORLD = { w: 1090, h: 1580 } as const
export const DOOR = { x: 50, y: 12, w: 990, h: 1530 } as const

export const MAX_ZOOM = 2.6
export const ZOOM_STEP = 1.25
export const PAN_STEP = 80
export const PAN_STEP_FAST = 240

/** Room kept around a revealed note: the plates and taskbar float over the top and bottom edges. */
export const REVEAL_MARGIN = { top: 110, right: 24, bottom: 64, left: 24 } as const

export interface Viewport {
  w: number
  h: number
}

export interface View {
  zoom: number
  tx: number
  ty: number
}

export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** Largest zoom that still shows the whole fridge with its edges (S19). */
export function fitZoom(viewport: Viewport): number {
  return Math.max(0.01, Math.min(viewport.w / WORLD.w, viewport.h / WORLD.h))
}

/** Two zoom steps below the whole-fridge view. */
export function minZoom(viewport: Viewport): number {
  return fitZoom(viewport) / ZOOM_STEP ** 2
}

/** Keeps the world covering the viewport, or centred when it is smaller than it. */
export function clampView(view: View, viewport: Viewport): View {
  const worldW = WORLD.w * view.zoom
  const worldH = WORLD.h * view.zoom
  return {
    zoom: view.zoom,
    tx: worldW <= viewport.w ? (viewport.w - worldW) / 2 : clamp(view.tx, viewport.w - worldW, 0),
    ty: worldH <= viewport.h ? (viewport.h - worldH) / 2 : clamp(view.ty, viewport.h - worldH, 0),
  }
}

export function fitView(viewport: Viewport): View {
  return clampView({ zoom: fitZoom(viewport), tx: 0, ty: 0 }, viewport)
}

export function isFit(view: View, viewport: Viewport): boolean {
  return Math.abs(view.zoom - fitZoom(viewport)) < 0.001
}

/** Carries the world point under (cx, cy) with the gesture's centre. */
export function zoomAt(view: View, viewport: Viewport, nextZoom: number, cx: number, cy: number, offset = { x: 0, y: 0 }): View {
  const zoom = clamp(nextZoom, minZoom(viewport), MAX_ZOOM)
  const wx = (cx - view.tx) / view.zoom
  const wy = (cy - view.ty) / view.zoom
  return clampView({ zoom, tx: cx + offset.x - wx * zoom, ty: cy + offset.y - wy * zoom }, viewport)
}

export function panBy(view: View, viewport: Viewport, dx: number, dy: number): View {
  return clampView({ ...view, tx: view.tx + dx, ty: view.ty + dy }, viewport)
}

/** Pans the least needed to bring a world-space rectangle into view, keeping a margin. */
export function reveal(view: View, viewport: Viewport, rect: Rect, margin = REVEAL_MARGIN): View {
  const left = rect.left * view.zoom + view.tx
  const right = rect.right * view.zoom + view.tx
  const top = rect.top * view.zoom + view.ty
  const bottom = rect.bottom * view.zoom + view.ty
  let dx = 0
  let dy = 0
  if (left < margin.left) dx = margin.left - left
  else if (right > viewport.w - margin.right) dx = viewport.w - margin.right - right
  if (top < margin.top) dy = margin.top - top
  else if (bottom > viewport.h - margin.bottom) dy = viewport.h - margin.bottom - bottom
  return dx || dy ? panBy(view, viewport, dx, dy) : view
}

/** How much a hovered or focused note grows so it is readable at low zoom. */
export function hoverScale(zoom: number): number {
  return 1.25 * clamp(0.85 / zoom, 1.12, 2.2)
}

/** The memory banner is a paper cut-out this wide, taped over the centre of the door (S27). */
export const BANNER = { w: 400, edge: 8, over: 4 } as const

/**
 * Where the memory banner goes on screen: centred along the door's top rim. It keeps its own size at any zoom and stays within the viewport when the door is panned away.
 */
export function bannerSpot(view: View, viewport: Viewport): { left: number; top: number; width: number } {
  const width = Math.max(0, Math.min(BANNER.w, viewport.w - 2 * BANNER.edge))
  return {
    width,
    left: clamp(view.tx + (DOOR.x + DOOR.w / 2) * view.zoom - width / 2, BANNER.edge, Math.max(BANNER.edge, viewport.w - width - BANNER.edge)),
    top: Math.max(BANNER.edge, view.ty + DOOR.y * view.zoom + BANNER.over),
  }
}

/**
 * The pointer's place on the door as a fraction of it (0-1, not clamped), from a view and the screen box of the element
 * that shows it. The pointer is in screen pixels, the view in page pixels (see toLocal).
 */
export function pointerToDoor(view: View, box: { left: number; top: number }, clientX: number, clientY: number) {
  return {
    x: ((toLocal(clientX - box.left) - view.tx) / view.zoom - DOOR.x) / DOOR.w,
    y: ((toLocal(clientY - box.top) - view.ty) / view.zoom - DOOR.y) / DOOR.h,
  }
}
