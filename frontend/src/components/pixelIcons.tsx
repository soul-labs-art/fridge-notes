// Pixel-art collage pieces ported from design/fridge-notes/05-collage.html (rect lists merged into paths), plus the
// warm-coloured pixelarticons pencil. Every other icon in the app is a pixelarticons component.
import { Pencil } from 'pixelarticons/react/Pencil.js'
import type { SVGProps } from 'react'

type IconProps = Omit<SVGProps<SVGSVGElement>, 'viewBox' | 'children'>

export function FridgeIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 10 14" shapeRendering="crispEdges" aria-hidden="true" focusable="false" {...props}>
      <path d="M0 0h10v1h-10zM0 1h1v1h-1zM9 1h1v1h-1zM0 2h1v1h-1zM9 2h1v1h-1zM0 3h1v1h-1zM9 3h1v1h-1zM0 4h1v1h-1zM9 4h1v1h-1zM0 5h10v1h-10zM0 6h1v1h-1zM9 6h1v1h-1zM0 7h1v1h-1zM9 7h1v1h-1zM0 8h1v1h-1zM9 8h1v1h-1zM0 9h1v1h-1zM9 9h1v1h-1zM0 10h1v1h-1zM9 10h1v1h-1zM0 11h1v1h-1zM9 11h1v1h-1zM0 12h10v1h-10zM1 13h1v1h-1zM8 13h1v1h-1z" fill="#1a1a1a" />
      <path d="M1 1h8v1h-8zM1 2h1v1h-1zM3 2h6v1h-6zM1 3h1v1h-1zM3 3h6v1h-6zM1 4h8v1h-8zM1 6h8v1h-8zM1 7h1v1h-1zM3 7h6v1h-6zM1 8h1v1h-1zM3 8h6v1h-6zM1 9h1v1h-1zM3 9h6v1h-6zM1 10h8v1h-8zM1 11h8v1h-8z" fill="#ffffff" />
      <path d="M2 2h1v1h-1zM2 3h1v1h-1zM2 7h1v1h-1zM2 8h1v1h-1zM2 9h1v1h-1z" fill="#7fd3c9" />
    </svg>
  )
}

export function BenchIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 14 7" shapeRendering="crispEdges" aria-hidden="true" focusable="false" {...props}>
      <path d="M2 0h10v1h-10zM2 1h1v1h-1zM11 1h1v1h-1zM2 2h10v1h-10zM0 3h14v1h-14zM0 4h14v1h-14zM2 5h2v1h-2zM10 5h2v1h-2zM2 6h2v1h-2zM10 6h2v1h-2z" fill="currentColor" />
    </svg>
  )
}

/** The cells of the pencil's body (a 12 x 12 grid of 2px cells), by colour: eraser end, body, wood near the point. */
const cells = (list: [number, number][]) => list.map(([x, y]) => `M${x * 2} ${y * 2}h2v2h-2z`).join('')
const PENCIL_ERASER = cells([[7, 2], [6, 3], [8, 3], [7, 4], [9, 4], [8, 5]])
const PENCIL_BODY = cells([[5, 4], [6, 4], [4, 5], [5, 5], [7, 5], [3, 6], [4, 6], [6, 6], [7, 6], [5, 7], [6, 7], [5, 8]])
const PENCIL_WOOD = cells([[2, 7], [3, 7], [3, 8], [4, 8], [4, 9]])

/**
 * The pixelarticons `pencil` (MIT), drawn as it ships; the cells the outline leaves open are filled in the warm paper
 * palette (eraser, body, wood) so the shape reads as a pencil at small sizes (S28).
 */
export function PencilIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true" focusable="false" {...props}>
      <path d={PENCIL_ERASER} fill="#ff7f9f" />
      <path d={PENCIL_BODY} fill="#ffd23f" />
      <path d={PENCIL_WOOD} fill="#f0d3a6" />
      <Pencil x={0} y={0} width={24} height={24} fill="#2b1d00" />
    </svg>
  )
}

export function CalendarIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden="true" focusable="false" {...props}>
      <path d="M2 3h12v1h-12zM2 14h12v1h-12zM2 3h1v12h-1zM13 3h1v12h-1zM4 1h2v3h-2zM10 1h2v3h-2zM4 8h2v2h-2zM7 8h2v2h-2zM10 8h2v2h-2zM4 11h2v2h-2zM7 11h2v2h-2z" fill="#000" />
      <path d="M3 4h10v3h-10z" fill="#c0262d" />
      <path d="M3 7h10v7h-10z" fill="#fff" />
      <path d="M10 11h2v2h-2z" fill="#000080" />
    </svg>
  )
}
