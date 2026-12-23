import type { Catalog } from '../../api/types'

/** Paper and ink keys -> hex, from the catalog the API serves. Notes carry keys, never colours. */
export interface Palette {
  papers: Readonly<Record<string, string>>
  inks: Readonly<Record<string, string>>
}

export const EMPTY_PALETTE: Palette = { papers: {}, inks: {} }

const PAPER_FALLBACK = '#ffffff'
const INK_FALLBACK = '#1f2937'

const bySwatch = (entries: Catalog['papers']) => Object.fromEntries(entries.map((e) => [e.key, e.color]))

export function buildPalette(catalog: Catalog | undefined): Palette {
  return catalog ? { papers: bySwatch(catalog.papers), inks: bySwatch(catalog.inks) } : EMPTY_PALETTE
}

/** Only catalog swatches reach CSS: an unknown key (or a hostile value) gets a neutral colour. */
export const paperHex = (palette: Palette, key: string) =>
  Object.hasOwn(palette.papers, key) ? palette.papers[key] : PAPER_FALLBACK

export const inkHex = (palette: Palette, key: string) =>
  Object.hasOwn(palette.inks, key) ? palette.inks[key] : INK_FALLBACK
