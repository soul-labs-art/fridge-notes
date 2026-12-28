import d2StickerNames from './d2StickerNames.json'

// Vite lists the public filenames at build time without importing the artwork. Not every D2 asset has a translated label.
const d2StickerFiles = new Set(Object.keys(import.meta.glob('/public/stickers/d2/*.svg')))

export function stickerName(id: string, language: string): string | undefined {
  const locale = language.startsWith('es') ? 'es' : 'en'
  if (Object.hasOwn(d2StickerNames, id)) return d2StickerNames[id as keyof typeof d2StickerNames][locale]
}

export function stickerSource(id: string): string | undefined {
  if (!id.startsWith('d2-')) return undefined
  const path = `/stickers/d2/${id.slice(3)}.svg`
  if (d2StickerFiles.has(`/public${path}`)) return path
}
