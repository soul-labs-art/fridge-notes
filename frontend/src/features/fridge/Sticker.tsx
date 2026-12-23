import { useTranslation } from 'react-i18next'

/** OpenMoji hexcodes are the only thing that reaches a URL here: anything else renders nothing. */
const HEXCODE = /^[0-9A-Fa-f]{4,6}(-[0-9A-Fa-f]{4,6})*$/

/** Colour OpenMoji SVG for a catalog hexcode, served from `public/stickers` (CC BY-SA 4.0, see CREDITS.md). */
export function StickerImage({ id, imgId }: { id: string; imgId?: string }) {
  const { t } = useTranslation()
  if (!HEXCODE.test(id)) return null
  return (
    <img
      id={imgId}
      src={`/stickers/${id}.svg`}
      alt={t(`stickers.${id}`, { defaultValue: t('sticker.fallback', { code: id }) })}
      draggable={false}
    />
  )
}
