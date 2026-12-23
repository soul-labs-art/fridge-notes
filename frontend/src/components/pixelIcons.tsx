// Pixel-art icons ported from design/fridge-notes/05-collage.html (rect lists merged into paths).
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

export function PencilIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 11 11" shapeRendering="crispEdges" aria-hidden="true" focusable="false" {...props}>
      <path d="M8 0h1v1h-1zM7 1h1v1h-1zM10 1h1v1h-1zM6 2h1v1h-1zM9 2h1v1h-1zM5 3h1v1h-1zM8 3h1v1h-1zM4 4h1v1h-1zM7 4h1v1h-1zM3 5h1v1h-1zM6 5h1v1h-1zM2 6h1v1h-1zM5 6h1v1h-1zM0 7h2v1h-2zM4 7h1v1h-1zM0 8h1v1h-1zM3 8h1v1h-1zM0 9h3v1h-3zM1 10h1v1h-1z" fill="#2b1d00" />
      <path d="M9 0h2v1h-2zM8 1h2v1h-2z" fill="#ff7f9f" />
      <path d="M7 2h2v1h-2zM6 3h2v1h-2zM5 4h2v1h-2zM4 5h2v1h-2zM3 6h2v1h-2z" fill="#ffd23f" />
      <path d="M2 7h2v1h-2zM1 8h2v1h-2z" fill="#f0d3a6" />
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
