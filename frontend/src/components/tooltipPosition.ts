/** Where a tooltip goes: beside its target, never over it, and inside the viewport. */

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface Placement {
  left: number
  top: number
  side: 'top' | 'bottom'
}

/** Space between the tooltip and its target, and between the tooltip and the viewport edge. */
export const GAP = 6
export const MARGIN = 4

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** Above the target when it fits (like the canvas), else below it, centred on the target and kept on screen. */
export function placeTooltip({
  target,
  size,
  viewport,
}: {
  target: Box
  size: { w: number; h: number }
  viewport: { w: number; h: number }
}): Placement {
  const above = target.top - GAP - size.h
  const below = target.bottom + GAP
  const fitsBelow = below + size.h <= viewport.h - MARGIN
  const side = above >= MARGIN || (!fitsBelow && target.top >= viewport.h - target.bottom) ? 'top' : 'bottom'
  const centre = (target.left + target.right) / 2
  return {
    side,
    top: side === 'top' ? above : below,
    left: clamp(centre - size.w / 2, MARGIN, Math.max(MARGIN, viewport.w - size.w - MARGIN)),
  }
}
