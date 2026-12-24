import { type CSSProperties, useId } from 'react'
import { useTranslation } from 'react-i18next'

import type { Catalog } from '../../api/types'
import { useComposer } from '../../store/composer'
import { fontFor } from '../fridge/fonts'
import { Win98Select } from './Win98Select'

interface SwatchProps {
  items: Catalog['inks'] | Catalog['papers']
  kind: 'ink' | 'paper'
  value: string
  onChange: (key: string) => void
  label?: string
}

export function Swatches({ items, kind, value, onChange, label }: SwatchProps) {
  const { t } = useTranslation()
  const name = useId()
  return (
    <fieldset className={`grp cmp__${kind}`}>
      <legend className="vh">{label ?? t(`composer.${kind}`)}</legend>
      {items.map(({ key, color }) => {
        const swatchLabel = t(`${kind}s.${key}`, { defaultValue: key })
        return (
          <label key={key} className="sw" data-tip={swatchLabel} style={{ '--c': color } as CSSProperties}>
            <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} />
            <i aria-hidden="true" />
            <span className="vh">{swatchLabel}</span>
          </label>
        )
      })}
    </fieldset>
  )
}

const fontLabel = (slug: string) => slug.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')

export function FontPicker({ fonts, value }: { fonts: Catalog['fonts']; value: string }) {
  const { t } = useTranslation()
  return (
    <Win98Select
      label={t('composer.font')}
      value={value}
      onChange={useComposer.getState().setFont}
      options={fonts.map((slug) => ({
        value: slug,
        content: (
          <>
            <b className="cbx__sample" aria-hidden="true" style={{ fontFamily: fontFor(slug).fontFamily }}>
              {t('composer.sample')}
            </b>
            <small>{fontLabel(slug)}</small>
          </>
        ),
      }))}
    />
  )
}
