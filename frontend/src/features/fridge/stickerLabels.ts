import stickerNames from './stickerNames.json'

export function stickerName(id: string, language: string): string | undefined {
  if (!Object.hasOwn(stickerNames, id)) return undefined
  return stickerNames[id as keyof typeof stickerNames][language.startsWith('es') ? 'es' : 'en']
}
