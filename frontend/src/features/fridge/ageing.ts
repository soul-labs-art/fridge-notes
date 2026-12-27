import type { Note } from '../../api/types'

export function isExpired(note: Note, now: number): boolean {
  return Date.parse(note.expires_at) <= now
}

/** Share of the note's lifespan already lived, 0 (just pinned) to 1 (about to expire). */
export function lifeFraction(note: Note, now: number): number {
  const created = Date.parse(note.created_at)
  const total = Date.parse(note.expires_at) - created
  if (!(total > 0)) return 1
  return Math.min(1, Math.max(0, (now - created) / total))
}

/**
 * Ink and drawing fade a little from the first days and fast near the end, so a note that is about to expire is almost
 * blank ("se cae, ya muy desvanecida", L34). Hovering restores them. 0 to 0.95 over the life.
 */
export function fadeOf(life: number): number {
  return 0.95 * (0.35 * life + 0.65 * life ** 3)
}

/** How far the tape has lifted: slowly at first, letting go near the end. 0 to 1. */
export function peelOf(life: number): number {
  return life ** 2
}

/** Degrees a note droops as its tape or magnet loosens (the side is the note's own). 0 to 3. */
export function sagOf(life: number): number {
  return 3 * life ** 2
}

export type AgeUnit = 'now' | 'minutes' | 'hours' | 'days'

export function ageLabel(note: Note, now: number): { unit: AgeUnit; n: number } {
  const minutes = Math.floor(Math.max(0, now - Date.parse(note.created_at)) / 60_000)
  if (minutes < 1) return { unit: 'now', n: 0 }
  if (minutes < 60) return { unit: 'minutes', n: minutes }
  if (minutes < 24 * 60) return { unit: 'hours', n: Math.floor(minutes / 60) }
  return { unit: 'days', n: Math.floor(minutes / (24 * 60)) }
}

/** A number from the id, fixed on every client. Also what picks a note's magnet, tilt side and fall. */
export function hash(id: string): number {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h
}

/** mulberry32: a few well-mixed numbers in [0, 1) from the note's hash, always in the same order for the same id. */
function seededRandom(id: string): () => number {
  let a = hash(id) ^ 0x9e3779b9
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type Corner = 'tl' | 'tr' | 'bl' | 'br'
export type Side = 'top' | 'right' | 'bottom' | 'left'

/** A straight wrinkle across the paper, in 0..100 paper units, darker with age. */
export interface Crease {
  x1: number
  y1: number
  x2: number
  y2: number
  alpha: number
}

/** A mark on the paper: a coffee ring, a stain or a rubbed pale patch. Centre and radius in % of the paper. */
export interface Spot {
  kind: 'ring' | 'blot' | 'rub'
  x: number
  y: number
  r: number
  alpha: number
}

/** What time has done to one paper (S5). Everything but the amounts is fixed by the id. */
export interface Wear {
  /** A dog-eared corner: size is the share of the paper's width folded over. */
  fold: { corner: Corner; size: number } | null
  creases: Crease[]
  spots: Spot[]
  /** 0..1: how scuffed and darkened the rim is. */
  edge: number
  /** An edge lifting off the door: amount 0..1. Straight edges only. */
  curl: { side: Side; amount: number } | null
}

const CORNERS: readonly Corner[] = ['tl', 'tr', 'bl', 'br']
const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left']
const SPOT_KINDS: readonly Spot['kind'][] = ['ring', 'blot', 'rub']
const FOLD_SHOWS_AT = 0.03

/** How far past its onset a trait is: 0 before it, 1 at the end of the life. */
const since = (life: number, onset: number) => Math.min(1, Math.max(0, (life - onset) / (1 - onset)))
const to3 = (v: number) => Math.round(v * 1000) / 1000
const to1 = (v: number) => Math.round(v * 10) / 10
const between = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))

/**
 * Folded corner, creases, stains, scuffed rim and curled edge of a note at a given life fraction. The traits (whether
 * and where, how many, how big) are fixed by the id and never move; the life only decides how much of each has shown up
 * and how strongly, so a note ages in place and looks the same everywhere. A fresh note has none.
 * Shaped papers (clip-path silhouettes) get no dog-ear and no curl: only creases, stains and a scuffed rim.
 * `taped` notes keep their dog-ear off the top corners, where the tape holds them.
 */
export function wearOf(id: string, life: number, { shaped = false, taped = false } = {}): Wear {
  const rnd = seededRandom(id)
  // Drawn in a fixed order whatever the life or paper, so no option shifts another trait.
  const foldRoll = rnd()
  const cornerPick = Math.floor(rnd() * 4)
  const foldMax = 0.11 + rnd() * 0.09
  const foldOnset = 0.3 + rnd() * 0.25

  const creaseCount = 1 + Math.floor(rnd() * 4)
  const creaseStart = 0.1 + rnd() * 0.15
  const creaseStep = 0.08 + rnd() * 0.08
  const creaseRaw = Array.from({ length: 4 }, () => ({ kind: rnd(), a: rnd(), b: rnd(), c: rnd(), amp: rnd() }))

  const spotCount = Math.floor(rnd() * 4)
  const spotRaw = Array.from({ length: 3 }, () => ({ kind: rnd(), x: rnd(), y: rnd(), r: rnd(), amp: rnd(), jitter: rnd() }))

  const edgeAmp = 0.5 + rnd() * 0.5
  const curlRoll = rnd()
  const curlSide = Math.floor(rnd() * 4)
  const curlMax = 0.5 + rnd() * 0.5
  const curlOnset = 0.35 + rnd() * 0.2

  let fold: Wear['fold'] = null
  if (!shaped && foldRoll < 0.65) {
    const size = foldMax * since(life, foldOnset) ** 0.8
    if (size >= FOLD_SHOWS_AT) {
      const corner = CORNERS[cornerPick]
      fold = { corner: taped ? (corner === 'tl' ? 'bl' : corner === 'tr' ? 'br' : corner) : corner, size: to3(size) }
    }
  }

  const creases: Crease[] = []
  for (let i = 0; i < creaseCount; i++) {
    const progress = since(life, creaseStart + i * creaseStep)
    const alpha = to3((0.14 + creaseRaw[i].amp * 0.24) * progress)
    if (alpha < 0.01) continue
    const { kind, a, b, c } = creaseRaw[i]
    // Across the paper (either way) or a short cut off a corner, each a little off true.
    const lean = (b - 0.5) * 30
    const [x1, y1, x2, y2] =
      kind < 0.4
        ? [a * 10, 12 + c * 76, 100 - a * 10, between(12 + c * 76 + lean, 0, 100)]
        : kind < 0.8
          ? [12 + c * 76, a * 10, between(12 + c * 76 + lean, 0, 100), 100 - a * 10]
          : [0, 20 + a * 40, 20 + c * 40, 0]
    creases.push({ x1: to1(x1), y1: to1(y1), x2: to1(x2), y2: to1(y2), alpha })
  }

  const spots: Spot[] = []
  for (let i = 0; i < spotCount; i++) {
    const progress = since(life, 0.2 + i * 0.15 + spotRaw[i].jitter * 0.1)
    const alpha = to3((0.12 + spotRaw[i].amp * 0.23) * progress)
    if (alpha < 0.01) continue
    const { kind, x, y, r } = spotRaw[i]
    spots.push({
      kind: SPOT_KINDS[Math.min(2, Math.floor(kind * 3))],
      x: to1(8 + x * 84),
      y: to1(8 + y * 84),
      r: to1(6 + r * 9),
      alpha,
    })
  }

  const curlAmount = shaped || curlRoll >= 0.55 ? 0 : to3(curlMax * since(life, curlOnset))
  return {
    fold,
    creases,
    spots,
    edge: to3(edgeAmp * since(life, 0.08) ** 1.2),
    curl: curlAmount > 0 ? { side: SIDES[curlSide], amount: curlAmount } : null,
  }
}
