import type { ReactNode } from 'react'

export function CollageTape({ side }: { side: 'a' | 'b' }) {
  return <i className={`cut__tape cut__tape--${side}`} aria-hidden="true" />
}

interface CutoutProps {
  className: string
  children: ReactNode
  /** `false` is the same as `tapes={0}`. */
  taped?: boolean
  /** How many strips hold the paper: both top corners by default, 1 on a secondary panel, 0 on a small one. */
  tapes?: 0 | 1 | 2
  /** Which corner the only strip of `tapes={1}` hangs from. */
  tapeSide?: 'a' | 'b'
}

/** A paper cut-out taped to the collage: torn backing, up to two strips of tape and a printed grain. */
export function Cutout({ className, children, taped = true, tapes = 2, tapeSide = 'a' }: CutoutProps) {
  const strips = taped ? tapes : 0
  return (
    <div className={`cut ${className}`}>
      <i className="cut__paper" aria-hidden="true">
        <i />
      </i>
      {strips > 0 && <CollageTape side={strips === 1 ? tapeSide : 'a'} />}
      {strips === 2 && <CollageTape side="b" />}
      {children}
    </div>
  )
}
