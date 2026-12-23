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
export function fontFor(slug: string): { fontFamily: string; fontSize: number } {
  const font = Object.hasOwn(FONTS, slug) ? FONTS[slug] : FALLBACK
  return {
    fontFamily: font.family ? `"${font.family}", cursive` : 'cursive',
    fontSize: font.size,
  }
}
