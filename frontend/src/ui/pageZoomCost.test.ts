/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const collage = readFileSync('src/styles/collage.css', 'utf8')
const shapes = readFileSync('src/styles/collage-shapes.css', 'utf8')
const share = readFileSync('src/styles/share.css', 'utf8')
const notFound = readFileSync('public/404.html', 'utf8')
const edge = readFileSync('public/collage/fridge-edge.svg', 'utf8')

const block = (css: string, selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return [...css.matchAll(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*{([^}]*)}`, 'g'))].map((match) => match[1]).join('\n')
}

// Pinch-zooming the page on a phone redoes every CSS filter on a big layer on every frame: the door's drop-shadow chain
// and the kitchen's blur are baked into images instead.
describe('big layers carry no live filter', () => {
  it('draws the door edge and shadow as images, not a filter', () => {
    expect(block(collage, '.fridge__body')).not.toMatch(/filter/)
    expect(block(collage, '.fridge__body::before')).toContain('/collage/fridge-shadow.webp')
    expect(block(collage, '.fridge__body::after')).toContain('/collage/fridge-edge.svg')
  })

  it('draws the edge from the very same polygon that cuts the door out', () => {
    const numbers = (list: string, between: RegExp, within: RegExp) => list.trim().split(between).map((point) => point.split(within).map(parseFloat))
    const cutout = /--fridge-cutout:\s*polygon\(([^)]*)\)/.exec(shapes)?.[1] ?? ''
    const drawn = /<polygon id="p" points="([^"]*)"/.exec(edge)?.[1] ?? ''
    expect(numbers(drawn, / /, /,/)).toEqual(numbers(cutout, /,/, /\s+/))
  })

  it('leaves the kitchen to its photo, already blurred, with no filter on the full-screen layer', () => {
    expect(block(collage, '.stage__bg')).not.toMatch(/filter/)
  })

  it('never blurs the kitchen photo a second time, in the app, the share card or the static 404 page', () => {
    const rules = [collage, share, notFound].flatMap((css) => [...css.matchAll(/([^{}]+){([^{}]*)}/g)].map((match) => ({ selector: match[1].trim(), body: match[2] })))
    const kitchen = rules.filter((rule) => /kitchen(-mobile)?(?:-blur3-v2)?\.webp/.test(rule.body))
    expect(kitchen.length).toBeGreaterThanOrEqual(4)
    expect(kitchen.filter((rule) => /(^|[;\s])filter\s*:/.test(rule.body)).map((rule) => rule.selector)).toEqual([])
  })

  it('keeps the share PNG as it was: no door edge or shadow image there', () => {
    expect(share).toMatch(/\.share-render \.fridge__body::before,\s*\.share-render \.fridge__body::after\s*{\s*display: none;/)
  })
})
