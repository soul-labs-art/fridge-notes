import type { ReactNode } from 'react'

/** A paper cut-out taped to the collage: torn backing, two strips of tape and a printed grain. */
export function Cutout({ className, children, taped = true }: { className: string; children: ReactNode; taped?: boolean }) {
  return (
    <div className={`cut ${className}`}>
      <i className="cut__paper" aria-hidden="true">
        <i />
      </i>
      {taped && <>
        <i className="cut__tape cut__tape--a" aria-hidden="true" />
        <i className="cut__tape cut__tape--b" aria-hidden="true" />
      </>}
      {children}
    </div>
  )
}
