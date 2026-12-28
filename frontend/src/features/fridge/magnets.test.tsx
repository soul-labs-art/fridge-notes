/// <reference types="node" />
import { readFileSync, statSync } from 'node:fs'
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import App from '../../App'
import { HOURS, makeNote, mockApi, notesBody } from '../../test/fixtures'
import { FridgeMagnets } from './FridgeMagnets'
import { MAGNETS } from './magnets'
import { DOOR } from './view'

const css = readFileSync('src/styles/collage.css', 'utf8')
const credits = readFileSync('public/collage/CREDITS.md', 'utf8')
const rule = (selector: string) => new RegExp(`(?:^|\\n)${selector.replace(/[.]/g, '\\.')} {([^}]*)}`).exec(css)?.[1] ?? ''

describe('three photographic magnets decorate the door (S11)', () => {
  it('draws exactly three, decorative: hidden from assistive tech, no alt text, nothing to focus or click', () => {
    const { container } = render(<FridgeMagnets />)

    const images = container.querySelectorAll('img')
    expect(images).toHaveLength(3)
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
    for (const image of images) {
      expect(image.getAttribute('alt')).toBe('')
      expect(image.getAttribute('src')).toMatch(/^\/collage\/magnets\/[a-z]+\.webp$/)
      expect(image.getAttribute('draggable')).toBe('false')
    }
    expect(new Set([...images].map((image) => image.getAttribute('src'))).size).toBe(3)
    expect(container.querySelectorAll('a, button, input, [tabindex]')).toHaveLength(0)
  })

  it('puts them at the edges of the door, in door pixels, with a slight tilt that never changes', () => {
    const first = render(<FridgeMagnets />)
    const read = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('img')].map((image) => image.getAttribute('style'))
    const styles = read(first.container)
    first.unmount()
    const second = render(<FridgeMagnets />)
    expect(read(second.container)).toEqual(styles)

    expect(MAGNETS).toHaveLength(3)
    for (const magnet of MAGNETS) {
      expect(magnet.left).toBeGreaterThanOrEqual(0)
      expect(magnet.top).toBeGreaterThanOrEqual(0)
      expect(magnet.left + magnet.width).toBeLessThanOrEqual(DOOR.w)
      expect(magnet.top + magnet.height).toBeLessThanOrEqual(DOOR.h)
      // Edge positions: within a fifth of the door of a side.
      const nearSide = magnet.left < DOOR.w / 5 || magnet.left + magnet.width > (DOOR.w * 4) / 5
      expect(nearSide).toBe(true)
      expect(Math.abs(magnet.rotate)).toBeGreaterThan(0)
      expect(Math.abs(magnet.rotate)).toBeLessThanOrEqual(12)
      // Real magnets are small next to a note (173 px wide): between a fifth and 60 % of it.
      expect(magnet.width).toBeGreaterThanOrEqual(35)
      expect(magnet.width).toBeLessThanOrEqual(104)
    }
  })

  it('ships each one as a small transparent WebP with a credit row (file, page, author, licence, modification)', () => {
    for (const magnet of MAGNETS) {
      const file = `public${magnet.src}`
      expect(statSync(file).size).toBeLessThanOrEqual(60 * 1024)
      const bytes = readFileSync(file)
      expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF')
      expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP')
      // VP8X header with the alpha flag: the cut-out has no background left.
      expect(bytes.subarray(12, 16).toString('latin1')).toBe('VP8X')
      expect(bytes[20] & 0x10).toBeTruthy()
      const row = credits.split('\n').find((line) => line.includes(magnet.src.replace('/collage/', '')))
      expect(row).toMatch(/https:\/\/commons\.wikimedia\.org\/wiki\/File:.*\| (Rumensz|lylamerle[^|]*) \| (Public domain|CC BY 2\.0)/)
      expect(row).toMatch(/cropped and cut out/)
    }
  })

  it('keeps the magnets and red striped tape below the notes on the live door', async () => {
    mockApi({ notes: { body: notesBody([makeNote('a', HOURS), makeNote('b', 2 * HOURS)]) } })
    const { container } = render(<App />)

    await waitFor(() => expect(container.querySelectorAll('.door .note')).toHaveLength(2))
    const door = container.querySelector('.door')!
    expect(door.querySelectorAll('.door-magnets img')).toHaveLength(3)
    expect(door.querySelectorAll('.scrap, .scrap__paper, .scrap__tape')).toHaveLength(0)

    // Painted before the notes: they can never cover a note.
    const layer = door.querySelector('.door-magnets')!
    expect(layer.querySelectorAll('.washi')).toHaveLength(1)
    const notes = door.querySelector('.door__notes')!
    expect(layer.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Nothing for the keyboard or a screen reader to land on, and the notes stay reachable.
    expect(layer.querySelector('[tabindex], a, button')).toBeNull()
    expect(screen.getAllByRole('article')).toHaveLength(2)
  })

  it('never takes a click, and sits under the lowest note layer with a small drop shadow', () => {
    const layer = rule('.door-magnets')
    const magnet = rule('.door-magnet')

    expect(layer).toMatch(/position: absolute/)
    expect(layer).toMatch(/pointer-events: none/)
    expect(magnet).toMatch(/pointer-events: none/)
    expect(magnet).toMatch(/user-select: none/)
    expect(magnet).toMatch(/filter: drop-shadow\(\d+(?:px)? \d+px \d+(\.\d+)?px rgba\(0, 0, 0, 0?\.\d+\)\)/)
    // Notes sit at z-index rank + 2, so the lowest is 2: the magnets stay beneath it.
    expect(Number(/z-index: (\d+)/.exec(layer)?.[1])).toBeLessThan(2)
    expect(css).not.toMatch(/\.scrap\b/)
    expect(rule('.washi')).toContain('repeating-linear-gradient(-45deg, #e85d75 0 12px, #fbe7c6 12px 24px)')
    expect(rule('.fridge__seam')).toContain('repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.62) 0 20px, rgba(110, 184, 184, 0.6) 20px 40px)')
  })
})
