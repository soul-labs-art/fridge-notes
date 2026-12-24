import { PAPER_SHAPES } from './paperShapes'

/** One set of curves for the editor, pinned notes and share cards, independent of their size. */
export function PaperClips() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <defs>
        {Object.entries(PAPER_SHAPES).map(([key, { path, bounds: [x, y, width, height] }]) => (
          <clipPath key={key} id={`paper-${key}`} clipPathUnits="objectBoundingBox">
            <path d={path} transform={`scale(${1 / width} ${1 / height}) translate(${-x} ${-y})`} />
          </clipPath>
        ))}
      </defs>
    </svg>
  )
}
