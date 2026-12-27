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

/** Real CC0 paper scans in public/collage/paper/ (CREDITS.md): a crumpled paper in two lightings, and an aged paper in two crops. */
export const CRUMPLE_MAPS = ['crumple-soft', 'crumple-creases'] as const
export const AGED_MAPS = ['aged-foxed', 'aged-clean'] as const

/** One scan laid over the paper (multiply): which map, how it is turned, shifted and scaled, and how strongly it shows. */
export interface PaperLayer {
  /** Index into CRUMPLE_MAPS or AGED_MAPS. */
  map: number
  rotation: 0 | 90 | 180 | 270
  /** Shift of the repeating tile, in % of the tile. */
  x: number
  y: number
  /** 0.8..1.25 of the paper's width. */
  scale: number
  /** 0..1: opacity of the layer. */
  alpha: number
}

/** A coffee ring: centre in % of the paper, diameter in % of its width, squashed (0.7..1) and turned. */
export interface Stain {
  x: number
  y: number
  size: number
  squash: number
  tilt: number
  alpha: number
}

/** What time has done to one paper (S5, L18). Everything but the amounts is fixed by the id. */
export interface Wear {
  /** A dog-eared corner: size is the share of the paper's width folded over. */
  fold: { corner: Corner; size: number } | null
  /** Crumpled paper: the folds and creases, stronger and sharper as the note ages. */
  crumple: PaperLayer | null
  /** Aged paper: yellowing, fibres and foxing. */
  aged: PaperLayer | null
  stain: Stain | null
  /** 0..1: how scuffed and darkened the rim is. */
  edge: number
}

const CORNERS: readonly Corner[] = ['tl', 'tr', 'bl', 'br']
const TURNS = [0, 90, 180, 270] as const
/** A note this young is still clean paper. */
const CLEAN_UNTIL = 0.04
const FOLD_SHOWS_AT = 0.03
const SHOWS_AT = 0.01

/** How far past its onset a trait is: 0 before it, 1 at the end of the life. */
const since = (life: number, onset: number) => Math.min(1, Math.max(0, (life - onset) / (1 - onset)))
const to3 = (v: number) => Math.round(v * 1000) / 1000
const to1 = (v: number) => Math.round(v * 10) / 10

/**
 * The folded corner, the crumple and aged-paper textures, the stain and the scuffed rim of a note at a given life
 * fraction. The traits (whether and where, which scan, how it is turned, shifted and scaled) are fixed by the id and
 * never move; the life only decides how strongly each shows, so a note ages in place and looks the same everywhere.
 * Up to 4 % of its life a note is clean. The crumple catches up late, so creases deepen as the paper yellows.
 * Shaped papers (clip-path silhouettes) get no dog-ear. `taped` notes keep their dog-ear off the top corners, where
 * the tape holds them.
 */
export function wearOf(id: string, life: number, { shaped = false, taped = false } = {}): Wear {
  const rnd = seededRandom(id)
  // Drawn in a fixed order whatever the life or paper, so no option shifts another trait.
  const foldRoll = rnd()
  const cornerPick = Math.floor(rnd() * 4)
  const foldMax = 0.14 + rnd() * 0.1
  const foldOnset = 0.3 + rnd() * 0.25
  const edgeAmp = 0.5 + rnd() * 0.5

  const layer = (maps: number, amp: number, curve: number): PaperLayer => ({
    map: Math.floor(rnd() * maps),
    rotation: TURNS[Math.floor(rnd() * 4)],
    x: to1(rnd() * 100),
    y: to1(rnd() * 100),
    scale: to3(0.8 + rnd() * 0.45),
    alpha: to3(Math.min(1, (0.55 + rnd() * 0.45) * amp ** curve)),
  })
  const progress = since(life, CLEAN_UNTIL)
  const crumple = layer(CRUMPLE_MAPS.length, progress, 1.5)
  const aged = layer(AGED_MAPS.length, progress, 0.8)

  const stainRoll = rnd()
  const stainOnset = 0.25 + rnd() * 0.25
  const stainAmp = 0.3 + rnd() * 0.35
  const stainX = rnd()
  const stainY = rnd()
  const stainSize = rnd()
  const stainSquash = rnd()
  const stainTilt = rnd()

  let fold: Wear['fold'] = null
  if (!shaped && foldRoll < 0.65) {
    const size = foldMax * since(life, foldOnset) ** 0.8
    if (size >= FOLD_SHOWS_AT) {
      const corner = CORNERS[cornerPick]
      fold = { corner: taped ? (corner === 'tl' ? 'bl' : corner === 'tr' ? 'br' : corner) : corner, size: to3(size) }
    }
  }

  const stainAlpha = to3(stainAmp * since(life, stainOnset) ** 0.7)
  return {
    fold,
    crumple: life > CLEAN_UNTIL && crumple.alpha >= SHOWS_AT ? crumple : null,
    aged: life > CLEAN_UNTIL && aged.alpha >= SHOWS_AT ? aged : null,
    stain:
      stainRoll < 0.35 && stainAlpha >= SHOWS_AT
        ? {
            x: to1(15 + stainX * 70),
            y: to1(15 + stainY * 70),
            size: to1(26 + stainSize * 22),
            squash: to3(0.75 + stainSquash * 0.25),
            tilt: to1(stainTilt * 180),
            alpha: stainAlpha,
          }
        : null,
    edge: to3(edgeAmp * since(life, 0.08) ** 1.2),
  }
}
