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
 * Keep in sync with the desktop media queries. The collage scales to fit wide windows starting at 720 page pixels
 * tall, so normal browser zoom leaves room for the desktop layout on shorter displays.
 */
export const desktopQuery = `(min-width: ${Math.round(1240 * UI_SCALE)}px) and (min-height: ${Math.round(720 * UI_SCALE)}px)`
