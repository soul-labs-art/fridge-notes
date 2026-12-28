/// <reference types="node" />
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const collage = readFileSync('src/styles/collage.css', 'utf8')
const share = readFileSync('src/styles/share.css', 'utf8')
const shareCard = readFileSync('src/features/share/ShareCard.tsx', 'utf8')
const credits = readFileSync('public/collage/CREDITS.md', 'utf8')

const block = (css: string, selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return [...css.matchAll(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*{([^}]*)}`, 'g'))].map((match) => match[1]).join('\n')
}
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? sources(path) : /\.(css|tsx?)$/.test(entry.name) && !entry.name.includes('.test.') ? [path] : []
  })

describe('the hero photos are WebP (S23)', () => {
  const heroes = { 'kitchen.webp': 90_000, 'kitchen-mobile.webp': 60_000, 'fridge.webp': 100_000, 'kraft.webp': 200_000 }

  it.each(Object.entries(heroes))('ships %s as a real, lighter WebP', (name, limit) => {
    const path = join('public/collage', name)
    expect(existsSync(path)).toBe(true)
    const bytes = readFileSync(path)
    expect(bytes.subarray(0, 4).toString()).toBe('RIFF')
    expect(bytes.subarray(8, 12).toString()).toBe('WEBP')
    expect(statSync(path).size).toBeLessThan(limit)
  })

  it('no stylesheet or component asks for a hero JPG any more', () => {
    for (const file of sources('src')) {
      expect(readFileSync(file, 'utf8'), file).not.toMatch(/collage\/(?:kitchen|fridge|kraft)\.jpg/)
    }
  })

  it('draws the stage, the door and the panels from the WebP files', () => {
    expect(block(collage, '.stage__bg')).toContain('/collage/kitchen.webp')
    expect(collage).toContain('/collage/fridge.webp')
    expect(collage).toContain('/collage/kraft.webp')
    expect(share).toContain('/collage/kraft.webp')
    expect(share).toContain('/collage/kitchen.webp')
  })

  it('uses the right half of the kitchen on a portrait screen, where only a strip of it shows', () => {
    const portrait = /@media \(max-aspect-ratio: 1\/1\)\s*{\s*\.stage__bg\s*{([^}]*)}/.exec(collage)?.[1] ?? ''
    expect(portrait).toContain('/collage/kitchen-mobile.webp')
    // Half of the width the whole photo is given: max(100vw, 224.93vh) / 2.
    expect(portrait).toMatch(/max\(calc\(50 \* var\(--vw\)\), calc\(112\.465 \* var\(--vh\)\)\) auto/)
  })

  it('lets the blurred backdrop show through while the kitchen photo loads, not a flat wood colour', () => {
    expect(block(collage, '.stage__bg')).not.toMatch(/--c-wood|#5b4630/)
  })

  it('has the share card decode the same files it paints', () => {
    expect(shareCard).toContain("'/collage/kitchen.webp'")
    expect(shareCard).toContain("backgrounds.add('/collage/fridge.webp')")
    expect(shareCard).toContain("backgrounds.add('/collage/kraft.webp')")
  })

  it('credits the same photos and says they were re-encoded', () => {
    for (const name of ['fridge', 'kitchen', 'kraft']) expect(credits).toContain(`${name}.webp`)
    expect(credits).toMatch(/re-encoded as WebP/i)
  })
})
