import type { Note, Stamp } from '../api/types'

export interface GhostCursor {
  id: string
  x: number
  y: number
}

export interface KitchenVisitors {
  members: string[]
  you: string
}

/** What the server sends over `/ws/fridges/{slug}` (README, Realtime). */
export type ServerMessage =
  | { type: 'presence'; count: number; kitchen?: KitchenVisitors }
  | { type: 'note.pinned'; note: Note }
  | { type: 'note.fallen'; id: string }
  | { type: 'note.hidden'; id: string }
  /** The visitor who pinned the note withdrew it: it is gone for good, memories included. */
  | { type: 'note.withdrawn'; id: string }
  | { type: 'note.stamps'; id: string; stamps: Stamp[] }
  | { type: 'cursors'; cursors: GhostCursor[] }
  /** The lifetime visit count. */
  | { type: 'visitors'; date: string; count: number }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null
const isUnit = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 1

const isStamp = (v: unknown): v is Stamp =>
  isRecord(v) && typeof v.stamp === 'string' && isUnit(v.x) && isUnit(v.y)
const areStamps = (v: unknown): v is Stamp[] => Array.isArray(v) && v.every(isStamp)

/** Enough of a note for the fridge to draw it without crashing; the server owns the rest. */
function isNote(v: unknown): v is Note {
  if (!isRecord(v) || typeof v.id !== 'string') return false
  const drawing = v.drawing
  return (
    typeof v.paper === 'string' &&
    typeof v.paper_shape === 'string' &&
    typeof v.x === 'number' &&
    typeof v.y === 'number' &&
    typeof v.rotation === 'number' &&
    typeof v.created_at === 'string' &&
    typeof v.expires_at === 'string' &&
    Array.isArray(v.stickers) &&
    areStamps(v.stamps) &&
    Array.isArray(v.texts) &&
    isRecord(drawing) &&
    Array.isArray(drawing.strokes) &&
    Array.isArray(drawing.shapes)
  )
}

/** The message a frame carries, or null when it is not JSON, not a known type, or malformed. */
export function parseMessage(data: unknown): ServerMessage | null {
  let value: unknown
  try {
    value = typeof data === 'string' ? JSON.parse(data) : null
  } catch {
    return null
  }
  if (!isRecord(value)) return null
  switch (value.type) {
    case 'presence': {
      if (typeof value.count !== 'number' || !Number.isFinite(value.count) || value.count < 0) return null
      const count = Math.floor(value.count)
      const { members, you } = value
      if (Array.isArray(members) && members.every((id): id is string => typeof id === 'string') && typeof you === 'string') {
        return { type: 'presence', count, kitchen: { members, you } }
      }
      return { type: 'presence', count }
    }
    case 'visitors':
      return typeof value.date === 'string' && typeof value.count === 'number' && Number.isInteger(value.count) && value.count >= 0
        ? { type: 'visitors', date: value.date, count: value.count }
        : null
    case 'note.pinned':
      return isNote(value.note) ? { type: 'note.pinned', note: { ...value.note, my_stamp: null } } : null
    case 'note.fallen':
    case 'note.hidden':
    case 'note.withdrawn':
      return typeof value.id === 'string' ? { type: value.type, id: value.id } : null
    case 'note.stamps':
      return typeof value.id === 'string' && areStamps(value.stamps)
        ? { type: 'note.stamps', id: value.id, stamps: value.stamps }
        : null
    case 'cursors':
      return Array.isArray(value.cursors)
        ? {
            type: 'cursors',
            cursors: value.cursors.flatMap((c: unknown) =>
              isRecord(c) && typeof c.id === 'string' && isUnit(c.x) && isUnit(c.y) ? [{ id: c.id, x: c.x, y: c.y }] : [],
            ),
          }
        : null
    default:
      return null
  }
}
