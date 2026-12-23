// Kraft scraps and washi tape that cover the magnets (people, a brand logo, cut-out lettering) left in the fridge photo.
// Positions are door pixels (990x1530); ported from design/fridge-notes/05-collage.html.

export interface Scrap {
  left: number
  top: number
  width: number
  height: number
  rotate: number
  clip: string
  bgX: number
  bgY: number
}

export const SCRAPS: Scrap[] = [
  {
    left: 600,
    top: 87,
    width: 150,
    height: 150,
    rotate: 8,
    clip:
      'polygon(2.3px 3.1px,20.1px 2.4px,31.9px 4.4px,45.6px 5.4px,62.1px 3.8px,71.8px -0.2px,88.4px 2.8px,105.2px 2.8px,122.2px 5.1px,131.6px 3.2px,143.6px 4.4px,146px 13.1px,146.5px 31.7px,151.5px 42.2px,151.2px 59.2px,138.7px 82.5px,148.3px 87.3px,150.3px 100.1px,143.5px 118.2px,152.8px 132.7px,146.5px 143.5px,132.6px 150.6px,119.3px 146.5px,100.8px 144.2px,90.8px 144.3px,73.8px 152.4px,61.7px 147.1px,46.7px 147.3px,31.3px 143.1px,14.6px 147.1px,-2.2px 150.5px,2.1px 129.4px,3.2px 122.6px,3px 105.2px,1.9px 85.5px,3.5px 80px,-1.6px 56.8px,6.7px 44.2px,0.8px 33.8px,-2.3px 14.5px)',
    bgX: -40,
    bgY: -30,
  },
  {
    left: 170,
    top: 352,
    width: 160,
    height: 165,
    rotate: -6,
    clip:
      'polygon(-2.2px 2.8px,14.1px -2.9px,34.6px 2.5px,44.1px 6.3px,64.6px 4.5px,80.3px 5px,93px 0px,110.1px 1.3px,123.1px 1px,137.4px -2.5px,154.7px 3.1px,155.8px 16.9px,155.5px 30.3px,154.7px 41.1px,158.1px 57px,162.5px 72.4px,156.8px 88.9px,153.7px 106.9px,155.2px 118.3px,163.7px 122.8px,160.1px 148.8px,157.2px 159.9px,143.2px 164.4px,129.3px 160.5px,114.1px 160.9px,92.6px 166.8px,83.9px 158.7px,69.1px 160.4px,46.8px 163.1px,35.7px 159.2px,17.9px 167px,-1.9px 162.7px,-0.9px 151.9px,-2.5px 132.3px,5.3px 119.2px,-0.5px 99.9px,-1.9px 89.8px,-1.2px 77.3px,0.3px 61.8px,4.6px 44.5px,2.9px 27.2px,3.5px 12.5px)',
    bgX: -300,
    bgY: -60,
  },
  {
    left: 116,
    top: 612,
    width: 320,
    height: 175,
    rotate: 3,
    clip:
      'polygon(0.6px -2.3px,6.9px -8.9px,28.9px 3.3px,48.7px 4.6px,58.9px 2.6px,78px 3.2px,93.8px 1.3px,105.7px -2px,121.4px -2.1px,132.8px -2.4px,156.6px 0.7px,164.7px 0.7px,184.6px -2.8px,193.4px -1.1px,208.8px -1.3px,232px -1.8px,245.4px -1.4px,252.6px 10.8px,275.5px -1.7px,283.4px 4.8px,300.4px -1.6px,321.3px 6.7px,317px 19.5px,319.4px 35.1px,322.2px 49px,318.3px 67.6px,319.5px 76.8px,319.3px 94.3px,308.6px 116.9px,327.4px 132.7px,322.1px 145.9px,316.5px 153.8px,316.3px 171.7px,304.2px 175.6px,291.3px 177.6px,268.2px 168.9px,254.8px 176.4px,246.4px 175.5px,231.5px 168.3px,215.1px 168.6px,187.2px 179.8px,181px 169.5px,163.5px 173.1px,157.2px 177.3px,140.7px 168.1px,124.2px 175.8px,107.6px 174.2px,89px 176.2px,76.5px 177.9px,58.6px 174.7px,45.2px 176.3px,32.8px 170.9px,21.6px 169.8px,4.2px 176.2px,-1.8px 153.8px,3.5px 138.2px,-2.7px 130px,2.7px 108.8px,4.8px 99.3px,3px 77.2px,-1.4px 65.4px,-1.9px 44.3px,2.2px 36.9px,1.5px 19.6px)',
    bgX: -120,
    bgY: -380,
  },
]
