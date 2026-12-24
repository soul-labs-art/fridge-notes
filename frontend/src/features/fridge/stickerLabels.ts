import stickerNames from './stickerNames.json'
import d2StickerNames from './d2StickerNames.json'
import { isHexcode } from './hexcode'

export function stickerName(id: string, language: string): string | undefined {
  const locale = language.startsWith('es') ? 'es' : 'en'
  if (Object.hasOwn(d2StickerNames, id)) return d2StickerNames[id as keyof typeof d2StickerNames][locale]
  if (!Object.hasOwn(stickerNames, id)) return undefined
  return stickerNames[id as keyof typeof stickerNames][locale]
}

export function stickerSource(id: string): string | undefined {
  if (/^d2-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) return `/stickers/d2/${id.slice(3)}.svg`
  if (isHexcode(id)) return `/stickers/${id}.svg`
}
