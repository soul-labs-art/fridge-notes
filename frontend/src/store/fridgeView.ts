import { create } from 'zustand'

import {
  type Rect,
  type View,
  type Viewport,
  clampView,
  fitView,
  fitZoom,
  isFit,
  panBy,
  reveal,
  zoomAt,
} from '../features/fridge/view'

interface FridgeViewState extends View {
  viewport: Viewport
  /** Attaches a freshly measured viewport and shows the whole fridge. */
  attach: (viewport: Viewport) => void
  /** Follows a resized viewport: keeps the whole-fridge view, or the centre of what was shown. */
  resize: (viewport: Viewport) => void
  zoomBy: (factor: number, cx?: number, cy?: number, offset?: { x: number; y: number }) => void
  pan: (dx: number, dy: number) => void
  fit: () => void
  /** Pans so the world point (x, y) is at the centre of the viewport (the minimap's click and drag). */
  centerOn: (x: number, y: number) => void
  reveal: (rect: Rect) => void
}

export const useFridgeView = create<FridgeViewState>((set, get) => ({
  viewport: { w: 0, h: 0 },
  zoom: 0.5,
  tx: 0,
  ty: 0,
  attach: (viewport) => set({ viewport, ...fitView(viewport) }),
  resize: (viewport) => {
    const { zoom, tx, ty, viewport: previous } = get()
    if (isFit({ zoom, tx, ty }, previous)) {
      set({ viewport, ...fitView(viewport) })
      return
    }
    const centreX = (previous.w / 2 - tx) / zoom
    const previousFit = fitZoom(previous)
    const nextFit = fitZoom(viewport)
    const nextZoom = zoom < previousFit ? nextFit * (zoom / previousFit) : Math.max(zoom, nextFit)
    set({ viewport, ...clampView({ zoom: nextZoom, tx: viewport.w / 2 - centreX * nextZoom, ty }, viewport) })
  },
  zoomBy: (factor, cx, cy, offset) => {
    const { viewport, zoom, tx, ty } = get()
    set(zoomAt({ zoom, tx, ty }, viewport, zoom * factor, cx ?? viewport.w / 2, cy ?? viewport.h / 2, offset))
  },
  pan: (dx, dy) => {
    const { viewport, zoom, tx, ty } = get()
    set(panBy({ zoom, tx, ty }, viewport, dx, dy))
  },
  fit: () => set(fitView(get().viewport)),
  centerOn: (x, y) => {
    const { viewport, zoom } = get()
    set(clampView({ zoom, tx: viewport.w / 2 - x * zoom, ty: viewport.h / 2 - y * zoom }, viewport))
  },
  reveal: (rect) => {
    const { viewport, zoom, tx, ty } = get()
    set(reveal({ zoom, tx, ty }, viewport, rect))
  },
}))
