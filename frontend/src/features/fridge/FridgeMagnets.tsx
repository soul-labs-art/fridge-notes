import type { CSSProperties } from 'react'

import { MAGNETS } from './magnets'

type Vars = CSSProperties & Record<`--${string}`, string | number>

/**
 * Three decorative magnets on the door. They are painted before the notes, ignore the pointer and say nothing to
 * assistive tech, so they can never cover a note, take a click or be mistaken for one. The live door and the share
 * card draw the same ones.
 */
export function FridgeMagnets() {
  return (
    <div className="door-magnets" aria-hidden="true">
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
