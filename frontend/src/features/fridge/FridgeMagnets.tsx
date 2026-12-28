import type { CSSProperties } from 'react'

import { MAGNETS } from './magnets'

type Vars = CSSProperties & Record<`--${string}`, string | number>

/**
 * The magnets and striped tape sit below the notes on both the live door and the share card.
 */
export function FridgeMagnets() {
  return (
    <div className="door-magnets" aria-hidden="true">
      <i className="washi" />
      {MAGNETS.map((magnet) => (
        <img
          key={magnet.src}
          className="door-magnet"
          src={magnet.src}
          alt=""
          draggable={false}
          style={
            {
              left: magnet.left,
              top: magnet.top,
              width: magnet.width,
              height: magnet.height,
              '--mr': `${magnet.rotate}deg`,
            } as Vars
          }
        />
      ))}
    </div>
  )
}
