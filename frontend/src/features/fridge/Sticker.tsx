import { useTranslation } from 'react-i18next'

import { stickerName, stickerSource } from './stickerLabels'

/** Local SVG for a current or legacy sticker. */
export function StickerImage({ id, imgId }: { id: string; imgId?: string }) {
  const { t, i18n } = useTranslation()
  const src = stickerSource(id)
  if (!src) return null
  return (
    <img
      id={imgId}
      src={src}
      alt={t(`stickers.${id}`, { defaultValue: stickerName(id, i18n.language) ?? t('sticker.fallback', { code: id }) })}
      draggable={false}
    />
  )
}
