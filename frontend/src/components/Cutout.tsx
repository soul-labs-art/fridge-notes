import type { ReactNode } from 'react'

export function CollageTape({ side }: { side: 'a' | 'b' }) {
  return <i className={`cut__tape cut__tape--${side}`} aria-hidden="true" />
}

/** A paper cut-out taped to the collage: torn backing, two strips of tape and a printed grain. */
export function Cutout({ className, children, taped = true }: { className: string; children: ReactNode; taped?: boolean }) {
  return (
    <div className={`cut ${className}`}>
      <i className="cut__paper" aria-hidden="true">
        <i />
      </i>
      {taped && <>
        <CollageTape side="a" />
        <CollageTape side="b" />
      </>}
      {children}
    </div>
  )
}
