// Three photographic fridge magnets near the edges of the door (S11). Positions are door pixels (990x1530),
// clear of the door's rim, the handle and the kick plate; sizes keep the photos' proportions, 40 to 60 % of the width of
// a 173 px note (4 to 6 cm on a fridge door).
import { hash } from './ageing'

export interface DoorMagnet {
  src: string
  left: number
  top: number
  width: number
  height: number
  rotate: number
}

/** A slight tilt, 3 to 10 degrees to either side, always the same for the same file. */
function tilt(src: string): number {
  const h = hash(src)
  return (h % 2 ? 1 : -1) * (3 + ((h >>> 1) % 8))
}

const at = (file: string, left: number, top: number, width: number, height: number): DoorMagnet => {
  const src = `/collage/magnets/${file}.webp`
  return { src, left, top, width, height, rotate: tilt(src) }
}

export const MAGNETS: DoorMagnet[] = [
  // A resin sunflower with a ladybird, a plastic alphabet letter and a resin crab: the classic fridge magnets.
  at('sun', 786, 150, 84, 77),
  at('letter', 126, 1030, 74, 68),
  at('crab', 780, 1230, 98, 91),
]
