/**
 * The default UI scale (S29): the whole app is laid out as it is at 90 % browser zoom while the browser stays at 100 %.
 * This is the one place the number lives; the root gets it as `--ui-scale` and the stylesheet does the rest.
 */
export const UI_SCALE = 0.9

const supportsZoom = () => typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('zoom', String(UI_SCALE))

/**
 * Scales the page (CSS `zoom` on the root, set in base.css from `--ui-scale`). A browser without CSS zoom keeps the
 * plain 100 % page and the pointer math keeps using 1. Returns the scale in force.
 */
export function applyUiScale(root: HTMLElement = document.documentElement): number {
  if (!supportsZoom()) return 1
  root.style.setProperty('--ui-scale', String(UI_SCALE))
  root.dataset.uiScale = String(UI_SCALE)
  return UI_SCALE
}

/** The scale the page is shown at right now. */
export const uiScale = () => Number(document.documentElement.dataset.uiScale) || 1

/**
 * Screen pixels to the pixels the page is laid out in. Under CSS zoom a pointer event's clientX/Y and
 * getBoundingClientRect() are in screen pixels, while clientWidth, offsetWidth, `left: Npx` and the fridge's own
 * zoom/pan are in page pixels: every distance taken from the pointer goes through this before it meets them.
 */
export const toLocal = (screenPx: number) => screenPx / uiScale()

/**
 * Media queries see the real window, not the zoomed page: the desktop layout (composer beside the fridge) starts at
 * 1240 x 800 page pixels, so at this scale it starts at those sizes times the scale, as it does at 90 % browser zoom.
 * The stylesheets say the same with `calc(1240px * 0.9)`.
 */
export const desktopQuery = `(min-width: ${Math.round(1240 * UI_SCALE)}px) and (min-height: ${Math.round(800 * UI_SCALE)}px)`
