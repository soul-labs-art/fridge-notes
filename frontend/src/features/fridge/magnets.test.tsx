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

/** The four keys a note derives from its id (data-magnet) and the fruit each one shows (S21, L72, L74, L76; the strawberry and the lime were dropped, so the keys alternate orange and kiwi). */
const FRUITS = { red: 'orange', blue: 'kiwi', gold: 'orange', green: 'kiwi' } as const
const FILES = [...new Set(Object.values(FRUITS))]

/** The photo each fruit was cut out of: the Commons file page, its author, its licence and the licence link. */
const FRUIT_CREDITS = {
  orange: ['https://commons.wikimedia.org/wiki/File:Orange_sliced_on_white_background.jpg', 'Paolo Neo', 'Public domain', 'https://commons.wikimedia.org/wiki/File:Orange_sliced_on_white_background.jpg'],
  kiwi: ['https://commons.wikimedia.org/wiki/File:Kiwifruit_halved.jpg', 'Tiia Monto', 'CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/'],
} as const

describe('a note\'s magnet is one of four real fruit magnets (S21)', () => {
  it.each(Object.entries(FRUITS))('data-magnet="%s" shows the %s photo', (key, fruit) => {
    const line = css.split('\n').find((l) => l.startsWith(`.note__magnet[data-magnet='${key}']`))
    expect(line).toContain(`--magnet-photo: url('/collage/fasteners/fruit-${fruit}.webp')`)
  })

  it('keeps every fruit in its natural colour: no tint and no dulling with the age of the note', () => {
    const magnet = rule('.note__magnet')
    expect(/filter: ([^;]*);/.exec(magnet)?.[1]).toMatch(/^drop-shadow\(1px 2px 1px rgb\([^)]*\)\)$/)
    expect(magnet).not.toMatch(/saturate|brightness|contrast|hue-rotate|sepia|grayscale|invert|opacity|mix-blend-mode|--age/)
    // No other rule recolours a magnet either, and the old tinted round photos are no longer referenced.
    expect(css.match(/[^{}]*__magnet[^{}]*{[^}]*filter:/g)).toHaveLength(1)
    expect(css).not.toMatch(/magnet-(red|blue|gold|green)\.webp|fruit-(cherry|apple|strawberry|lime)\.webp/)
  })

  it('is drawn 30 px wide, centred on the same point of the note whether the paper is square or shaped', () => {
    const magnet = rule('.note__magnet')
    expect(magnet).toMatch(/width: 30px;/)
    expect(magnet).toMatch(/height: 30px;/)
    expect(magnet).toMatch(/top: -14px;/)
    expect(rule('.note--shaped .note__magnet')).toContain('top: calc(var(--my) - 14px);')
  })

  it.each(FILES)('ships fruit-%s.webp as a transparent WebP at about the size of the photo magnets it replaces', (fruit) => {
    const file = `public/collage/fasteners/fruit-${fruit}.webp`
    const bytes = readFileSync(file)
    expect(statSync(file).size).toBeLessThanOrEqual(60 * 1024)
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF')
    expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP')
    expect(bytes.subarray(12, 16).toString('latin1')).toBe('VP8X')
    expect(bytes[20] & 0x10).toBeTruthy()
    // VP8X stores canvas width-1 and height-1 in 24 bits each: the longest side is 128 px, the aspect ratio is the fruit's own.
    const width = bytes.readUIntLE(24, 3) + 1
    const height = bytes.readUIntLE(27, 3) + 1
    expect(Math.max(width, height)).toBe(128)
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(64)
  })

  it('credits each photographer with the file page, the licence and the modification, and no longer the discs', () => {
    for (const [fruit, [page, author, licence, licenceUrl]] of Object.entries(FRUIT_CREDITS)) {
      const row = credits.split('\n').find((line) => line.startsWith(`| \`fasteners/fruit-${fruit}.webp\``))
      expect(row, fruit).toBeDefined()
      expect(row).toContain(page)
      expect(row).toContain(author)
      expect(row).toContain(licence)
      expect(row).toContain(licenceUrl)
      expect(row).toMatch(/cropped and cut out/)
    }
    expect(credits).not.toMatch(/GlitterandFrills|4275020051|MichaelFrey|Round_Refrigerator_magnets|magnet-\*|fruit-(cherry|apple|strawberry|lime)|Ivar Leidus|Jiafei/)
  })
})
