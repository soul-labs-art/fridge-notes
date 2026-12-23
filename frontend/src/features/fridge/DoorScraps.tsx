import type { CSSProperties, ReactNode } from 'react'

import { SCRAPS } from './scraps'

type Vars = CSSProperties & Record<`--${string}`, string | number>

interface Tape {
  style: CSSProperties
  rotate: number
}

/** Stitched decoration and tape per scrap, in the order of SCRAPS. */
const DECOR: { stitch: ReactNode; tapes: Tape[] }[] = [
  {
    stitch: (
      <svg viewBox="0 0 150 150" width="150" height="150">
        <rect x="14" y="14" width="122" height="122" fill="none" stroke="#5a3d1e" strokeWidth="2" strokeDasharray="7 6" strokeLinecap="round" />
      </svg>
    ),
    tapes: [
      { style: { left: -14, top: 6 }, rotate: -38 },
      { style: { right: -16, bottom: 8 }, rotate: -38 },
    ],
  },
  {
    stitch: (
      <svg viewBox="0 0 160 165" width="160" height="165">
        <path
          d="M80 34l12 30 32 3-25 21 8 32-27-18-27 18 8-32-25-21 32-3z"
          fill="#f4d03f"
          stroke="#3b2a14"
          strokeWidth="3"
          strokeLinejoin="round"
        />
      </svg>
    ),
    tapes: [{ style: { left: 30, top: -12 }, rotate: -4 }],
  },
  {
    stitch: (
      <svg viewBox="0 0 280 175" width="320" height="175" preserveAspectRatio="none">
        <path
          d="M24 150C70 120 90 160 140 120S220 150 258 100"
          fill="none"
          stroke="#3b2a14"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray="2 9"
        />
        <path d="M40 40h60M180 36h70" stroke="#5a3d1e" strokeWidth="3" strokeLinecap="round" />
      </svg>
    ),
    tapes: [
      { style: { left: -18, top: 14 }, rotate: -40 },
      { style: { right: -18, bottom: 12 }, rotate: -40 },
    ],
  },
]

/** Scraps of kraft paper and washi tape stuck over the photo's magnets with strangers' faces and brand logos. */
export function DoorScraps() {
  return (
    <div aria-hidden="true">
      {SCRAPS.map((scrap, i) => (
        <div
          key={i}
          className="scrap"
          style={
            {
              left: scrap.left,
              top: scrap.top,
              width: scrap.width,
              height: scrap.height,
              '--sr': `${scrap.rotate}deg`,
              '--bx': `${scrap.bgX}px`,
              '--by': `${scrap.bgY}px`,
            } as Vars
          }
        >
          <i className="scrap__paper" style={{ clipPath: scrap.clip }} />
          <span className="scrap__stitch">{DECOR[i].stitch}</span>
          {DECOR[i].tapes.map((tape, k) => (
            <i key={k} className="scrap__tape" style={{ ...tape.style, '--tr': `${tape.rotate}deg` } as Vars} />
          ))}
        </div>
      ))}
      <i className="washi" />
    </div>
  )
}
