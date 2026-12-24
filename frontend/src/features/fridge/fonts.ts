/** Catalog font slugs -> the self-hosted @fontsource family and a size that evens out their x-heights. */
const FONTS: Record<string, { family: string; size: number }> = {
  caveat: { family: 'Caveat', size: 28 },
  gaegu: { family: 'Gaegu', size: 25 },
  'patrick-hand': { family: 'Patrick Hand', size: 24 },
  'reenie-beanie': { family: 'Reenie Beanie', size: 32 },
  'shadows-into-light': { family: 'Shadows Into Light', size: 25 },
}

const FALLBACK = { family: '', size: 24 }

/** Font family stack and size (note-canvas px) for a catalog font slug; unknown slugs use a generic cursive. */
export function fontFor(slug: string, size?: number): { fontFamily: string; fontSize: number } {
  const font = Object.hasOwn(FONTS, slug) ? FONTS[slug] : FALLBACK
  return {
    fontFamily: font.family ? `"${font.family}", cursive` : 'cursive',
    fontSize: size ?? font.size,
  }
}

/** Old text boxes grow to the edge of the writable area. Resized boxes keep their own width when possible. */
export const textBoxWidth = (text: { x: number; width?: number }, right: number) =>
  Math.max(0, Math.min(text.width ?? 1, right - text.x))

/** Fits handwritten text within a paper shape, in unscaled canvas pixels. */
export function fitCanvasText(el: HTMLElement, size: number, available: number, minimum: number): number {
  const textarea = el instanceof HTMLTextAreaElement
  if (textarea) el.style.height = '0px'
  el.style.fontSize = `${size}px`
  while (size > minimum && el.scrollHeight > available + 1) {
    size -= 1
    el.style.fontSize = `${size}px`
  }
  const height = el.scrollHeight
  if (textarea) el.style.height = `${height}px`
  return height
}
