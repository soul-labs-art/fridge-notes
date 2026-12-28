export type ErrorCode =
  | 'invalid_note'
  | 'fridge_not_found'
  | 'note_not_found'
  | 'not_your_note'
  | 'rate_limited'
  | 'text_rejected'
  | 'past_view_read_only'
  | 'payload_too_large'

export interface Stroke {
  points: [number, number][]
  color: string
  size?: 3 | 6 | 10
}

export interface DrawingShape {
  shape: string
  x: number
  y: number
  size: number
  rotation: number
  color: string
}

export interface Sticker {
  /** Catalog ID on new notes; older notes can still return saved IDs no longer in the catalog. */
  id: string
  x: number
  y: number
  rotation: number
  scale: number
}

/** One text box of a note: it hangs from its top-left corner (x, y) and turns about it, rotation in degrees (-180..180). */
export interface NoteText {
  body: string
  x: number
  y: number
  rotation: number
  color: string
  font: string
  size?: number
  width?: number
}

/** An ink mark at a normalised point on a note's paper. */
export interface Stamp {
  stamp: string
  x: number
  y: number
}

/** The public marks (oldest first) and the active visitor's own mark, if any. */
export interface NoteStamps {
  stamps: Stamp[]
  my_stamp: Stamp | null
}

/** Door and in-note positions are normalised 0-1; rotation is in degrees. */
export interface Note extends NoteStamps {
  id: string
  z: number
  paper: string
  paper_shape: string
  x: number
  y: number
  rotation: number
  /** Up to 6 boxes, 280 characters in all; empty when the note is only a drawing or stickers. */
  texts: NoteText[]
  drawing: { strokes: Stroke[]; shapes: DrawingShape[] }
  stickers: Sticker[]
  created_at: string
  expires_at: string
}

/** The answer to a pin: the note, plus the key that withdraws it. The server says the key once and keeps only its hash. */
export interface PinnedNote extends Note {
  withdraw_key?: string
}

/** What the composer posts (L39). Paper and ink are catalog keys; the server rejects unknown keys and extra fields. */
export interface NoteIn {
  paper: string
  paper_shape: string
  x: number
  y: number
  rotation: number
  texts: NoteText[]
  drawing: { strokes: Stroke[]; shapes: DrawingShape[] }
  stickers: Sticker[]
}

export interface NotesResponse {
  at: string
  notes: Note[]
}

export interface CalendarDay {
  /** UTC date, YYYY-MM-DD. */
  date: string
  note_count: number
  visitors: number
}

export interface Calendar {
  days: CalendarDay[]
}

/** Accumulated visits, with the UTC date of the requested view. */
export interface Visitors {
  date: string
  count: number
}

export interface Fridge {
  slug: string
  name: string
  capacity: number
  note_ttl_seconds: number
  visible_count: number
}

export interface CatalogEntry {
  key: string
  color: string
}

export interface Catalog {
  papers: CatalogEntry[]
  inks: CatalogEntry[]
  fonts: string[]
  paper_shapes: string[]
  shapes: string[]
  /** Sticker IDs offered in the composer. */
  stickers: string[]
  sticker_groups?: { key: string; stickers: string[] }[]
  stamps: string[]
  limits: {
    text_max: number
    strokes_max: number
    points_max: number
    stickers_max: number
    rotation_max: number
  }
}
