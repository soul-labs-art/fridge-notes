/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const share = readFileSync('src/styles/share.css', 'utf8')
const collage = readFileSync('src/styles/collage.css', 'utf8')

const block = (css: string, selector: string) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?:^|\\n)${escaped}\\s*{([^}]*)}`).exec(css)?.[1] ?? ''
}

describe('the share dialog keeps the panel grid except over the kraft preview (S19)', () => {
  it('does not switch the printed grain off for the whole dialog', () => {
    expect(share).not.toMatch(/\.share-dialog__paper::after/)
    expect(block(collage, '.cut::after')).toMatch(/background-image:/)
    expect(block(collage, '.cut::after')).not.toMatch(/content:\s*none/)
  })

  it('lifts the kraft preview above the grain overlay', () => {
    const overlay = Number(/z-index:\s*(\d+)/.exec(block(collage, '.cut::after'))?.[1])
    const preview = block(share, '.share-dialog__preview')

    expect(preview).toMatch(/position:\s*relative/)
    expect(Number(/z-index:\s*(\d+)/.exec(preview)?.[1])).toBeGreaterThan(overlay)
  })

  it('leaves the About modal that shares the window styles without the lift', () => {
    expect(share).not.toMatch(/\.about[^{]*{[^}]*z-index:\s*5\d/)
  })
})
