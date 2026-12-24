// Vadivam paths use a 24 × 24 viewBox. The bounds trim the padding around each silhouette.
import paths from './d2ShapePaths.json'

export interface PaperShape {
  path: string
  bounds: readonly [number, number, number, number]
  safe: readonly [number, number, number, number]
  magnet: readonly [number, number]
}

const full = [1.6, 1.6, 20.8, 20.8] as const

export const PAPER_SHAPES: Record<string, PaperShape> = {
  heart: {
    path: paths['d2-heart'],
    bounds: [1.6, 2.6, 20.8, 18.8],
    safe: [0.15, 0.275, 0.85, 0.505],
    magnet: [27.5, 8],
  },
  star: {
    path: paths['d2-star'],
    bounds: full,
    safe: [0.255, 0.365, 0.745, 0.635],
    magnet: [50, 9],
  },
  flower: {
    // Only the outer contour belongs to the paper. The second path is the center of the flower.
    path: paths['d2-flower'].split(' M')[0],
    bounds: [2.7, 3, 18.6, 18],
    safe: [0.195, 0.285, 0.805, 0.535],
    magnet: [50, 8],
  },
  cloud: {
    path: paths['d2-cloud'],
    bounds: [1.6, 4.6, 20.8, 14.8],
    safe: [0.22, 0.205, 0.84, 0.705],
    magnet: [41.9, 8],
  },
  circle: {
    path: paths['d2-circle'],
    bounds: full,
    safe: [0.125, 0.255, 0.875, 0.725],
    magnet: [50, 6.5],
  },
  rounded: {
    path: paths['d2-square'],
    bounds: full,
    safe: [0.09, 0.09, 0.91, 0.91],
    magnet: [50, 6.5],
  },
  bubble: {
    path: paths['d2-message-circle'],
    bounds: full,
    safe: [0.15, 0.22, 0.85, 0.76],
    magnet: [50, 6.5],
  },
  badge: {
    path: paths['d2-badge'],
    bounds: full,
    safe: [0.14, 0.17, 0.86, 0.83],
    magnet: [50, 6.5],
  },
}

export const paperShapeOf = (key: string): PaperShape | undefined =>
  Object.hasOwn(PAPER_SHAPES, key) ? PAPER_SHAPES[key] : undefined

export function safeRect(paperShape: string): readonly [number, number, number, number] {
  return paperShapeOf(paperShape)?.safe ?? [0.03, 0.03, 0.97, 0.97]
}
