import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import App from '../../App'
import { DAYS, NOW, makeNote, mockApi, notesBody } from '../../test/fixtures'
import { AGED_MAPS, CRUMPLE_MAPS, fadeOf, lifeFraction, peelOf, sagOf, wearOf } from './ageing'

describe('ageing curves (S31, L6)', () => {
  it('ink fades gently at first, strongly near the end, and is almost gone at expiry', () => {
    expect(fadeOf(0)).toBe(0)
    expect(fadeOf(0.5)).toBeCloseTo(0.243, 2)
    expect(fadeOf(0.9)).toBeCloseTo(0.749, 2)
    expect(fadeOf(0.99)).toBeCloseTo(0.928, 2)
    expect(fadeOf(0.99)).toBeGreaterThan(0.9)
    expect(fadeOf(1)).toBeLessThanOrEqual(0.95)
    // Already visible after the first days, and the last tenth of the life fades more than the middle tenth.
    expect(fadeOf(0.3)).toBeGreaterThan(0.1)
    expect(fadeOf(0.99) - fadeOf(0.9)).toBeGreaterThan(fadeOf(0.5) - fadeOf(0.41))
  })

  it('the tape lifts slowly and lets go near the end', () => {
    expect(peelOf(0)).toBe(0)
    expect(peelOf(0.5)).toBeCloseTo(0.25, 5)
    expect(peelOf(0.9)).toBeCloseTo(0.81, 5)
    expect(peelOf(0.99)).toBeCloseTo(0.98, 2)
  })

  it('the note droops a little more as its fixing loosens', () => {
    expect(sagOf(0)).toBe(0)
    expect(sagOf(0.5)).toBeCloseTo(0.75, 5)
    expect(sagOf(0.9)).toBeCloseTo(2.43, 2)
    expect(sagOf(0.99)).toBeCloseTo(2.94, 2)
  })

  it('life is the share of created_at..expires_at lived, never outside 0..1 (a memory reads it at its own instant)', () => {
    const note = makeNote('a', 0)
    const created = Date.parse(note.created_at)
    const expires = Date.parse(note.expires_at)
    expect(lifeFraction(note, created - DAYS)).toBe(0)
    expect(lifeFraction(note, created + (expires - created) / 2)).toBeCloseTo(0.5, 10)
    expect(lifeFraction(note, expires + DAYS)).toBe(1)
  })
})

const IDS = Array.from({ length: 60 }, (_, i) => `0b7e${i.toString(16)}c1-4d2a-49f3-b1c5-${(i * 7919 + 13).toString(16).padStart(12, '0')}`)
const CORNERS = ['tl', 'tr', 'bl', 'br']
const FRESH = { fold: null, crumple: null, aged: null, edge: 0 }
const alphaOf = (layer: { alpha: number } | null | undefined) => layer?.alpha ?? 0
const looks = (layer: { map: number; rotation: number; x: number; y: number; scale: number }) => ({
  map: layer.map,
  rotation: layer.rotation,
  x: layer.x,
  y: layer.y,
  scale: layer.scale,
})

/** wearOf of the first 8 ids of IDS (life 0.1, 0.5, 1) before the coffee ring was removed (L31): every other trait, to the last digit. */
const WEAR_BEFORE_STAIN_REMOVAL: Record<string, Record<string, unknown>> = {
  "0b7e0c1-4d2a-49f3-b1c5-00000000000d": {"1":{"fold":{"corner":"bl","size":0.151},"crumple":{"map":0,"rotation":180,"x":39,"y":36.6,"scale":1.032,"alpha":0.735},"aged":{"map":0,"rotation":180,"x":15.1,"y":58.4,"scale":1.013,"alpha":0.948},"edge":0.771},"0.1":{"fold":null,"crumple":{"map":0,"rotation":180,"x":39,"y":36.6,"scale":1.032,"alpha":0.011},"aged":{"map":0,"rotation":180,"x":15.1,"y":58.4,"scale":1.013,"alpha":0.103},"edge":0.008},"0.5":{"fold":null,"crumple":{"map":0,"rotation":180,"x":39,"y":36.6,"scale":1.032,"alpha":0.244},"aged":{"map":0,"rotation":180,"x":15.1,"y":58.4,"scale":1.013,"alpha":0.526},"edge":0.301}},
  "0b7e1c1-4d2a-49f3-b1c5-000000001efc": {"1":{"fold":{"corner":"tl","size":0.18},"crumple":{"map":1,"rotation":180,"x":77.9,"y":88.8,"scale":1.214,"alpha":0.86},"aged":{"map":0,"rotation":90,"x":51.6,"y":88.8,"scale":0.917,"alpha":0.914},"edge":0.991},"0.1":{"fold":null,"crumple":{"map":1,"rotation":180,"x":77.9,"y":88.8,"scale":1.214,"alpha":0.013},"aged":{"map":0,"rotation":90,"x":51.6,"y":88.8,"scale":0.917,"alpha":0.099},"edge":0.01},"0.5":{"fold":{"corner":"tl","size":0.037},"crumple":{"map":1,"rotation":180,"x":77.9,"y":88.8,"scale":1.214,"alpha":0.285},"aged":{"map":0,"rotation":90,"x":51.6,"y":88.8,"scale":0.917,"alpha":0.507},"edge":0.387}},
  "0b7e2c1-4d2a-49f3-b1c5-000000003deb": {"1":{"fold":{"corner":"tl","size":0.151},"crumple":{"map":0,"rotation":90,"x":56.2,"y":1.4,"scale":1.143,"alpha":0.96},"aged":{"map":1,"rotation":180,"x":75.4,"y":9.2,"scale":0.958,"alpha":0.828},"edge":0.613},"0.1":{"fold":null,"crumple":{"map":0,"rotation":90,"x":56.2,"y":1.4,"scale":1.143,"alpha":0.015},"aged":{"map":1,"rotation":180,"x":75.4,"y":9.2,"scale":0.958,"alpha":0.09},"edge":0.006},"0.5":{"fold":{"corner":"tl","size":0.049},"crumple":{"map":0,"rotation":90,"x":56.2,"y":1.4,"scale":1.143,"alpha":0.319},"aged":{"map":1,"rotation":180,"x":75.4,"y":9.2,"scale":0.958,"alpha":0.459},"edge":0.239}},
  "0b7e3c1-4d2a-49f3-b1c5-000000005cda": {"1":{"fold":{"corner":"tl","size":0.233},"crumple":{"map":0,"rotation":0,"x":60,"y":8,"scale":0.933,"alpha":0.693},"aged":{"map":0,"rotation":0,"x":84.5,"y":56.5,"scale":0.83,"alpha":0.918},"edge":0.572},"0.1":{"fold":null,"crumple":{"map":0,"rotation":0,"x":60,"y":8,"scale":0.933,"alpha":0.011},"aged":{"map":0,"rotation":0,"x":84.5,"y":56.5,"scale":0.83,"alpha":0.1},"edge":0.006},"0.5":{"fold":{"corner":"tl","size":0.053},"crumple":{"map":0,"rotation":0,"x":60,"y":8,"scale":0.933,"alpha":0.23},"aged":{"map":0,"rotation":0,"x":84.5,"y":56.5,"scale":0.83,"alpha":0.509},"edge":0.223}},
  "0b7e4c1-4d2a-49f3-b1c5-000000007bc9": {"1":{"fold":null,"crumple":{"map":0,"rotation":180,"x":11.3,"y":7.9,"scale":1.168,"alpha":0.719},"aged":{"map":0,"rotation":180,"x":19.7,"y":25.5,"scale":1.149,"alpha":0.709},"edge":0.826},"0.1":{"fold":null,"crumple":{"map":0,"rotation":180,"x":11.3,"y":7.9,"scale":1.168,"alpha":0.011},"aged":{"map":0,"rotation":180,"x":19.7,"y":25.5,"scale":1.149,"alpha":0.077},"edge":0.008},"0.5":{"fold":null,"crumple":{"map":0,"rotation":180,"x":11.3,"y":7.9,"scale":1.168,"alpha":0.238},"aged":{"map":0,"rotation":180,"x":19.7,"y":25.5,"scale":1.149,"alpha":0.394},"edge":0.323}},
  "0b7e5c1-4d2a-49f3-b1c5-000000009ab8": {"1":{"fold":null,"crumple":{"map":0,"rotation":270,"x":99.3,"y":89.8,"scale":1.051,"alpha":0.768},"aged":{"map":0,"rotation":270,"x":84.9,"y":83.8,"scale":0.997,"alpha":0.979},"edge":0.591},"0.1":{"fold":null,"crumple":{"map":0,"rotation":270,"x":99.3,"y":89.8,"scale":1.051,"alpha":0.012},"aged":{"map":0,"rotation":270,"x":84.9,"y":83.8,"scale":0.997,"alpha":0.107},"edge":0.006},"0.5":{"fold":null,"crumple":{"map":0,"rotation":270,"x":99.3,"y":89.8,"scale":1.051,"alpha":0.255},"aged":{"map":0,"rotation":270,"x":84.9,"y":83.8,"scale":0.997,"alpha":0.543},"edge":0.231}},
  "0b7e6c1-4d2a-49f3-b1c5-00000000b9a7": {"1":{"fold":{"corner":"tr","size":0.182},"crumple":{"map":0,"rotation":0,"x":17.9,"y":87.7,"scale":1.229,"alpha":0.745},"aged":{"map":0,"rotation":0,"x":64.4,"y":62.8,"scale":1.04,"alpha":0.926},"edge":0.882},"0.1":{"fold":null,"crumple":{"map":0,"rotation":0,"x":17.9,"y":87.7,"scale":1.229,"alpha":0.012},"aged":{"map":0,"rotation":0,"x":64.4,"y":62.8,"scale":1.04,"alpha":0.101},"edge":0.009},"0.5":{"fold":null,"crumple":{"map":0,"rotation":0,"x":17.9,"y":87.7,"scale":1.229,"alpha":0.247},"aged":{"map":0,"rotation":0,"x":64.4,"y":62.8,"scale":1.04,"alpha":0.514},"edge":0.344}},
  "0b7e7c1-4d2a-49f3-b1c5-00000000d896": {"1":{"fold":{"corner":"bl","size":0.165},"crumple":{"map":1,"rotation":0,"x":99.8,"y":1.2,"scale":1.073,"alpha":0.942},"aged":{"map":1,"rotation":0,"x":70.1,"y":50.3,"scale":1.193,"alpha":0.57},"edge":0.732},"0.1":{"fold":null,"crumple":{"map":1,"rotation":0,"x":99.8,"y":1.2,"scale":1.073,"alpha":0.015},"aged":{"map":1,"rotation":0,"x":70.1,"y":50.3,"scale":1.193,"alpha":0.062},"edge":0.007},"0.5":{"fold":{"corner":"bl","size":0.052},"crumple":{"map":1,"rotation":0,"x":99.8,"y":1.2,"scale":1.073,"alpha":0.312},"aged":{"map":1,"rotation":0,"x":70.1,"y":50.3,"scale":1.193,"alpha":0.316},"edge":0.286}},
}

describe('seeded wear: paper textures, folded corners and scuffed rims (S5, L18)', () => {
  it('is fixed by the id: the same note ages the same way on every client, reload and past view', () => {
    const first = IDS.map((id) => wearOf(id, 0.8))
    wearOf('something else', 0.3)
    expect(IDS.map((id) => wearOf(id, 0.8))).toEqual(first)
    expect(wearOf(IDS[3], 0.8, { shaped: true })).toEqual(wearOf(IDS[3], 0.8, { shaped: true }))
  })

  it('leaves a fresh note clean: no texture, scuffed rim or fold up to 4 % of its life', () => {
    for (const id of IDS) {
      for (const life of [0, 0.02, 0.04]) expect(wearOf(id, life)).toEqual(FRESH)
    }
    expect(IDS.some((id) => wearOf(id, 0.3).crumple !== null)).toBe(true)
  })

  it('offers two crumple scans and two aged-paper scans, each with a file in public/collage/paper', () => {
    expect(CRUMPLE_MAPS).toEqual(['crumple-soft', 'crumple-creases'])
    expect(AGED_MAPS).toEqual(['aged-foxed', 'aged-clean'])
  })

  it('picks a different variant, turn, offset and scale for each note', () => {
    const worn = IDS.map((id) => wearOf(id, 0.95))
    const crumple = worn.map((w) => w.crumple!)
    const aged = worn.map((w) => w.aged!)
    expect(crumple.every(Boolean) && aged.every(Boolean)).toBe(true)
    for (const layers of [crumple, aged]) {
      expect(new Set(layers.map((l) => l.map)).size).toBe(2)
      expect(new Set(layers.map((l) => l.rotation))).toEqual(new Set([0, 90, 180, 270]))
      expect(new Set(layers.map((l) => l.x)).size).toBeGreaterThan(30)
      expect(new Set(layers.map((l) => l.y)).size).toBeGreaterThan(30)
      expect(new Set(layers.map((l) => l.scale)).size).toBeGreaterThan(30)
      for (const l of layers) {
        expect(l.scale).toBeGreaterThanOrEqual(0.8)
        expect(l.scale).toBeLessThanOrEqual(1.25)
        for (const v of [l.x, l.y]) {
          expect(v).toBeGreaterThanOrEqual(0)
          expect(v).toBeLessThanOrEqual(100)
        }
      }
    }
    // The crumple and the aged paper turn independently, and no two notes look alike.
    expect(crumple.filter((l, i) => l.rotation === aged[i].rotation).length).toBeLessThan(IDS.length * 0.6)
    expect(new Set(worn.map((w) => JSON.stringify(w))).size).toBe(IDS.length)
  })

  it('never produces a coffee-ring stain, at any age or on any paper (L31)', () => {
    for (const id of IDS) {
      for (const life of [0, 0.1, 0.5, 0.95, 1]) {
        for (const options of [{}, { shaped: true }, { taped: true }]) expect(Object.keys(wearOf(id, life, options)).sort()).toEqual(['aged', 'crumple', 'edge', 'fold'])
      }
    }
  })

  it('keeps every other trait exactly as it was before the stain was removed: removing it shifts no random draw (L31)', () => {
    for (const [id, byLife] of Object.entries(WEAR_BEFORE_STAIN_REMOVAL)) {
      for (const [life, before] of Object.entries(byLife)) expect(wearOf(id, Number(life))).toEqual(before)
    }
  })

  it('grows with the life and never goes back: the textures darken in place, the rim scuffs, corners fold further', () => {
    const lives = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 1]
    for (const id of IDS) {
      const steps = lives.map((life) => wearOf(id, life))
      steps.slice(1).forEach((now, i) => {
        const before = steps[i]
        expect(now.fold?.size ?? 0).toBeGreaterThanOrEqual(before.fold?.size ?? 0)
        expect(now.edge).toBeGreaterThanOrEqual(before.edge)
        expect(alphaOf(now.crumple)).toBeGreaterThanOrEqual(alphaOf(before.crumple))
        expect(alphaOf(now.aged)).toBeGreaterThanOrEqual(alphaOf(before.aged))
        // The same scan in the same place, only stronger.
        if (before.crumple) expect(looks(now.crumple!)).toEqual(looks(before.crumple))
        if (before.aged) expect(looks(now.aged!)).toEqual(looks(before.aged))
        if (before.fold) expect(now.fold?.corner).toBe(before.fold.corner)
      })
    }
    const mean = (life: number, pick: (w: ReturnType<typeof wearOf>) => number) =>
      IDS.reduce((n, id) => n + pick(wearOf(id, life)), 0) / IDS.length
    for (const pick of [(w: ReturnType<typeof wearOf>) => alphaOf(w.crumple), (w: ReturnType<typeof wearOf>) => alphaOf(w.aged)]) {
      expect(mean(1, pick)).toBeGreaterThan(mean(0.5, pick) * 1.3)
      expect(mean(0.5, pick)).toBeGreaterThan(mean(0.15, pick))
    }
    expect(Math.max(...IDS.map((id) => wearOf(id, 1).edge))).toBeGreaterThan(0.5)
    expect(IDS.filter((id) => wearOf(id, 1).fold).length).toBeGreaterThan(IDS.filter((id) => wearOf(id, 0.5).fold).length)
  })

  it('shows creases more strongly with age than the plain paper tone: the crumple catches up late', () => {
    const ratio = (life: number) =>
      IDS.reduce((n, id) => n + alphaOf(wearOf(id, life).crumple), 0) / IDS.reduce((n, id) => n + alphaOf(wearOf(id, life).aged), 0)
    expect(ratio(0.2)).toBeLessThan(ratio(1))
  })

  it('differs in fold: corner, size and whether there is one at all', () => {
    const folded = IDS.map((id) => wearOf(id, 0.95)).filter((w) => w.fold)
    expect(new Set(folded.map((w) => w.fold!.corner)).size).toBe(4)
    expect(folded.length).toBeGreaterThan(IDS.length * 0.3)
    expect(folded.length).toBeLessThan(IDS.length * 0.9)
    expect(new Set(folded.map((w) => Math.round(w.fold!.size * 100))).size).toBeGreaterThan(4)
    for (const { fold } of folded) {
      expect(CORNERS).toContain(fold!.corner)
      expect(fold!.size).toBeGreaterThan(0.04)
      expect(fold!.size).toBeLessThanOrEqual(0.24)
    }
  })

  it('keeps every amount inside its range', () => {
    for (const id of IDS) {
      const w = wearOf(id, 1)
      expect(alphaOf(w.crumple)).toBeLessThanOrEqual(1)
      expect(alphaOf(w.aged)).toBeLessThanOrEqual(1)
      expect(w.edge).toBeLessThanOrEqual(1)
    }
  })

  it('gives shaped papers the same textures but never a dog-ear', () => {
    const shaped = IDS.map((id) => wearOf(id, 1, { shaped: true }))
    expect(shaped.every((w) => w.fold === null)).toBe(true)
    expect(shaped.every((w) => w.crumple !== null && w.aged !== null)).toBe(true)
    // The shape does not move the texture: a heart and a square with the same id wear alike.
    expect(shaped.map((w) => ({ ...w, fold: null }))).toEqual(IDS.map((id) => ({ ...wearOf(id, 1), fold: null })))
  })

  it('keeps the dog-ears of taped notes off the corners the tape holds', () => {
    const taped = IDS.map((id) => wearOf(id, 1, { taped: true }).fold).filter(Boolean)
    expect(taped.length).toBeGreaterThan(10)
    expect(new Set(taped.map((f) => f!.corner))).toEqual(new Set(['bl', 'br']))
    expect(IDS.map((id) => wearOf(id, 1, { taped: true }).crumple)).toEqual(IDS.map((id) => wearOf(id, 1).crumple))
  })
})

// Vitest runs from frontend/.
const publicDir = resolve(process.cwd(), 'public/collage')
const paperDir = `${publicDir}/paper/`
const TEXTURE_BUDGET = 80 * 1024

describe('the paper texture files (L18: real CC0 scans, same-origin WebP, small)', () => {
  const files = [...CRUMPLE_MAPS, ...AGED_MAPS].map((name) => `${name}.webp`)

  it.each(files)('%s exists, is a WebP and fits the size budget', (file) => {
    const bytes = readFileSync(paperDir + file)
    expect(bytes.subarray(0, 4).toString('latin1')).toBe('RIFF')
    expect(bytes.subarray(8, 12).toString('latin1')).toBe('WEBP')
    expect(bytes.length).toBeGreaterThan(2_000)
    expect(bytes.length).toBeLessThanOrEqual(TEXTURE_BUDGET)
  })

  it.each(files)('%s has a credit row and is the one the stylesheet draws', (file) => {
    const credits = readFileSync(`${publicDir}/CREDITS.md`, 'utf8')
    const row = credits.split('\n').find((line) => line.startsWith('|') && line.includes(`paper/${file}`))
    expect(row, `a CREDITS.md row for paper/${file}`).toBeTruthy()
    expect(row).toMatch(/https:\/\/(ambientcg\.com|commons\.wikimedia\.org)\//)
    expect(row).toMatch(/CC0 1\.0|Public domain/)
    const css = readFileSync(resolve(process.cwd(), 'src/styles/collage.css'), 'utf8')
    expect(css).toContain(`/collage/paper/${file}`)
  })
})

describe('ageing on the door', () => {
  const vars = (el: HTMLElement) => ({
    age: Number(el.style.getPropertyValue('--age')),
    fade: Number(el.style.getPropertyValue('--fade')),
    peel: Number(el.style.getPropertyValue('--peel')),
    sag: el.style.getPropertyValue('--sag'),
  })

  it('shows paper, ink and tape at 0, 50, 90 and 99 % of the life, from created_at and expires_at', async () => {
    const lives = [0, 0.5, 0.9, 0.99]
    mockApi({
      notes: {
        body: notesBody(lives.map((life, i) => makeNote(`n${i}`, life * 7 * DAYS, {
          x: 0.15 + i * 0.2,
          text: { body: `life ${life}`, x: 0.1, y: 0.1, color: 'black', font: 'caveat' },
        }))),
      },
    })
    render(<App />)

    for (const life of lives) {
      const note = await screen.findByRole('article', { name: `life ${life}` })
      const v = vars(note)
      expect(v.age).toBeCloseTo(life, 2)
      expect(v.fade).toBeCloseTo(fadeOf(life), 2)
      expect(v.peel).toBeCloseTo(peelOf(life), 2)
      expect(Math.abs(parseFloat(v.sag))).toBeCloseTo(sagOf(life), 1)
    }
  })

  it('shows a memory as it aged at the viewed instant', async () => {
    const at = new Date(NOW.getTime() - 10 * DAYS)
    history.replaceState(null, '', `/?at=${encodeURIComponent(at.toISOString())}`)
    const created = at.getTime() - 3 * DAYS
    const note = makeNote('then', 0, {
      created_at: new Date(created).toISOString(),
      expires_at: new Date(created + 7 * DAYS).toISOString(),
      text: { body: 'back then', x: 0.1, y: 0.1, color: 'black', font: 'caveat' },
    })
    mockApi({ notesAt: (instant) => ({ body: { at: instant, notes: [note] } }) })
    render(<App />)

    const el = await screen.findByRole('article', { name: 'back then' })

    expect(vars(el).age).toBeCloseTo(3 / 7, 2)
    expect(vars(el).fade).toBeCloseTo(fadeOf(3 / 7), 2)
    expect(el.classList.contains('note--fall')).toBe(false)
  })
})
