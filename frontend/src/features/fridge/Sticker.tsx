import { useTranslation } from 'react-i18next'

import { isHexcode } from './hexcode'
import { stickerName } from './stickerLabels'

/** Colour OpenMoji SVG for a catalog hexcode, served from `public/stickers` (CC BY-SA 4.0, see CREDITS.md). */
export function StickerImage({ id, imgId }: { id: string; imgId?: string }) {
  const { t, i18n } = useTranslation()
  if (!isHexcode(id)) return null
  return (
    <img
      id={imgId}
      src={`/stickers/${id}.svg`}
      alt={t(`stickers.${id}`, { defaultValue: stickerName(id, i18n.language) ?? t('sticker.fallback', { code: id }) })}
      draggable={false}
    />
  )
}
