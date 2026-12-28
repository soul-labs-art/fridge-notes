import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { BenchIcon } from './pixelIcons'

const RING = 38 // radius of the text's baseline, in a 100 x 100 viewBox
// The ring text starts with a space so the closing dot and the first word are as far apart as every other word.
const CIRCLE = `M ${50 - RING} 50 a ${RING} ${RING} 0 1 1 ${2 * RING} 0 a ${RING} ${RING} 0 1 1 ${-2 * RING} 0`

/**
 * An ink postmark: worn double ring, the phrase set along it, the pixel bench in the middle. One image named (and titled) by the
 * whole phrase; the ring text and the artwork are decoration. Size it and place it from CSS (`className`).
 */
export function BenchStamp({ className }: { className?: string }) {
  const { t } = useTranslation()
  const filter = useId()
  return (
    <svg className={['stamp', className].filter(Boolean).join(' ')} viewBox="0 0 100 100" role="img" aria-labelledby={`${filter}-name`}>
      <title id={`${filter}-name`}>{t('visitors.bench')}</title>
      <defs>
        <path id={`${filter}-ring`} d={CIRCLE} />
        {/* Cheap wear on the rings and the bench: a rough edge, and a few specks of ink missing. */}
        <filter id={filter} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="4" result="edge" />
          <feDisplacementMap in="SourceGraphic" in2="edge" scale="0.9" result="rough" />
          <feTurbulence type="fractalNoise" baseFrequency="0.45" numOctaves="2" seed="9" result="wear" />
          <feColorMatrix in="wear" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -9 5.5" result="ink" />
          <feComposite in="rough" in2="ink" operator="in" />
        </filter>
        {/* The ring text only gets a slightly rough edge, never missing ink, so every letter stays readable. */}
        <filter id={`${filter}-text`} x="-5%" y="-5%" width="110%" height="110%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="4" result="edge" />
          <feDisplacementMap in="SourceGraphic" in2="edge" scale="0.35" />
        </filter>
      </defs>
      <g aria-hidden="true">
        <g filter={`url(#${filter})`}>
          <circle className="stamp__line" cx="50" cy="50" r="47" strokeWidth="2.4" />
          <circle className="stamp__line" cx="50" cy="50" r="44.8" strokeWidth="0.6" />
          <circle className="stamp__line" cx="50" cy="50" r="33.5" strokeWidth="1" />
          <BenchIcon className="stamp__bench" x="31" y="38" width="38" height="19" />
          <path className="stamp__line" d="M33 63h34" strokeWidth="1" strokeLinecap="round" />
        </g>
        <text className="stamp__ring" filter={`url(#${filter}-text)`}>
          <textPath href={`#${filter}-ring`} textLength={2 * Math.PI * RING - 1} lengthAdjust="spacing">{`\u00A0${t('visitors.benchRing')}`}</textPath>
        </text>
      </g>
    </svg>
  )
}
