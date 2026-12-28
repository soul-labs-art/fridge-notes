import { create } from 'zustand'

/** Where this browser keeps the keys to withdraw the notes it pinned (S7). They live nowhere else. */
export const OWN_NOTES_STORAGE_KEY = 'fridge-notes:own-notes'

/** The withdrawal key of one note, and when the note expires (ms): after that the note is gone and so is the entry. */
interface OwnNote {
  key: string
  expires: number
}

const isEntry = (value: unknown): value is OwnNote =>
  typeof value === 'object' && value !== null &&
  typeof (value as OwnNote).key === 'string' && (value as OwnNote).key !== '' &&
  typeof (value as OwnNote).expires === 'number' && Number.isFinite((value as OwnNote).expires)

/** The entries of notes that are not gone yet. */
function alive(entries: Record<string, OwnNote>): Record<string, OwnNote> {
  const now = Date.now()
  return Object.fromEntries(Object.entries(entries).filter(([, entry]) => entry.expires > now))
}

/** What storage holds, skipping whatever is malformed. Storage may be unavailable or corrupt: then it holds nothing. */
function load(): Record<string, OwnNote> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(OWN_NOTES_STORAGE_KEY) ?? 'null')
    if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return {}
    return alive(Object.fromEntries(Object.entries(saved).filter(([, entry]) => isEntry(entry))))
  } catch {
    return {}
  }
}

function save(keys: Record<string, OwnNote>) {
  try {
    if (Object.keys(keys).length === 0) localStorage.removeItem(OWN_NOTES_STORAGE_KEY)
    else localStorage.setItem(OWN_NOTES_STORAGE_KEY, JSON.stringify(keys))
  } catch {
    // Storage is full or blocked: the keys still work until the page is closed.
  }
}

interface OwnNotesState {
  keys: Record<string, OwnNote>
}

export const useOwnNotes = create<OwnNotesState>(() => ({ keys: load() }))
save(useOwnNotes.getState().keys)

function replace(keys: Record<string, OwnNote>) {
  useOwnNotes.setState({ keys })
  save(keys)
}

/** Keeps the key a pin answered with. Nothing is kept for an answer without a usable key or expiry. */
export function rememberOwnNote(id: string, key: string, expiresAt: string) {
  const entry = { key, expires: Date.parse(expiresAt) }
  if (!isEntry(entry)) return
  replace({ ...alive(useOwnNotes.getState().keys), [id]: entry })
}

/** The note is gone (withdrawn, hidden, fallen): its key is of no use any more. */
export function forgetOwnNote(id: string) {
  const { [id]: gone, ...rest } = useOwnNotes.getState().keys
  if (gone) replace(rest)
}

/** The key to withdraw a note this browser pinned, for the one request that needs it. */
export const ownNoteKey = (id: string): string | null => useOwnNotes.getState().keys[id]?.key ?? null

/** Whether this browser pinned the note (null: a view that never offers withdrawal). */
export const useOwnsNote = (id: string | null) => useOwnNotes((state) => id !== null && Object.hasOwn(state.keys, id))
