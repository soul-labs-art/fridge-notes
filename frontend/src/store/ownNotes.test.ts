import { beforeEach, describe, expect, it, vi } from 'vitest'

import { OWN_NOTES_STORAGE_KEY, forgetOwnNote, ownNoteKey, rememberOwnNote, useOwnNotes } from './ownNotes'

// The test clock stands at 2026-12-22T12:00Z (src/test/setup.ts).
const LATER = '2026-12-29T12:00:00Z'
const EARLIER = '2026-12-20T12:00:00Z'

const stored = () => localStorage.getItem(OWN_NOTES_STORAGE_KEY)

beforeEach(() => {
  localStorage.clear()
  useOwnNotes.setState({ keys: {} })
})

/** A fresh copy of the module, as after a page reload, reading whatever storage holds. */
async function reload() {
  vi.resetModules()
  return import('./ownNotes')
}

describe('own notes, kept only in this browser', () => {
  it('keeps the key of a pinned note under a namespaced storage entry', () => {
    rememberOwnNote('n1', 'KEY-ONE', LATER)

    expect(ownNoteKey('n1')).toBe('KEY-ONE')
    expect(ownNoteKey('someone-elses')).toBeNull()
    expect(OWN_NOTES_STORAGE_KEY).toMatch(/^fridge-notes[:.]/)
    expect(JSON.parse(stored()!)).toStrictEqual({ n1: { key: 'KEY-ONE', expires: Date.parse(LATER) } })
    expect(localStorage).toHaveLength(1)
  })

  it('still knows the notes after a reload', async () => {
    rememberOwnNote('n1', 'KEY-ONE', LATER)
    rememberOwnNote('n2', 'KEY-TWO', LATER)

    const again = await reload()

    expect(again.ownNoteKey('n1')).toBe('KEY-ONE')
    expect(again.ownNoteKey('n2')).toBe('KEY-TWO')
  })

  it('forgets a note from memory and from storage, leaving the others', () => {
    rememberOwnNote('n1', 'KEY-ONE', LATER)
    rememberOwnNote('n2', 'KEY-TWO', LATER)

    forgetOwnNote('n1')

    expect(ownNoteKey('n1')).toBeNull()
    expect(ownNoteKey('n2')).toBe('KEY-TWO')
    expect(stored()).not.toContain('KEY-ONE')
    expect(stored()).toContain('KEY-TWO')
    forgetOwnNote('never-there')
    expect(ownNoteKey('n2')).toBe('KEY-TWO')
  })

  it('drops the entries of notes that are gone (expired) when it loads and when it saves another', async () => {
    localStorage.setItem(OWN_NOTES_STORAGE_KEY, JSON.stringify({
      old: { key: 'KEY-OLD', expires: Date.parse(EARLIER) },
      live: { key: 'KEY-LIVE', expires: Date.parse(LATER) },
    }))

    const again = await reload()
    expect(again.ownNoteKey('old')).toBeNull()
    expect(again.ownNoteKey('live')).toBe('KEY-LIVE')
    expect(stored()).not.toContain('KEY-OLD')

    localStorage.setItem(OWN_NOTES_STORAGE_KEY, JSON.stringify({ old: { key: 'KEY-OLD', expires: Date.parse(EARLIER) } }))
    useOwnNotes.setState({ keys: { old: { key: 'KEY-OLD', expires: Date.parse(EARLIER) } } })
    rememberOwnNote('n1', 'KEY-ONE', LATER)
    expect(ownNoteKey('old')).toBeNull()
    expect(stored()).not.toContain('KEY-OLD')
  })

  it('does not remember a note whose key is empty or whose expiry is not a date', () => {
    rememberOwnNote('n1', '', LATER)
    rememberOwnNote('n2', 'KEY-TWO', 'not a date')

    expect(ownNoteKey('n1')).toBeNull()
    expect(ownNoteKey('n2')).toBeNull()
    expect(stored()).toBeNull()
  })

  it.each([
    ['not JSON', '{oops'],
    ['not an object', '[1,2]'],
    ['a string', '"KEY"'],
    ['null', 'null'],
  ])('starts empty, without failing, when storage holds %s, and saves over it', async (_name, garbage) => {
    localStorage.setItem(OWN_NOTES_STORAGE_KEY, garbage)

    const again = await reload()
    expect(again.ownNoteKey('n1')).toBeNull()
    again.rememberOwnNote('n1', 'KEY-ONE', LATER)

    expect(again.ownNoteKey('n1')).toBe('KEY-ONE')
    expect(JSON.parse(localStorage.getItem(OWN_NOTES_STORAGE_KEY)!)).toStrictEqual({ n1: { key: 'KEY-ONE', expires: Date.parse(LATER) } })
  })

  it('skips the entries that are malformed and keeps the good ones', async () => {
    localStorage.setItem(OWN_NOTES_STORAGE_KEY, JSON.stringify({
      a: 'KEY-A',
      b: { key: 7, expires: Date.parse(LATER) },
      c: { key: 'KEY-C' },
      d: { key: 'KEY-D', expires: 'soon' },
      good: { key: 'KEY-GOOD', expires: Date.parse(LATER) },
    }))

    const again = await reload()

    expect(Object.keys(again.useOwnNotes.getState().keys)).toEqual(['good'])
  })

  it('works for the session, and never throws, when storage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('denied', 'SecurityError') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })

    const again = await reload()
    expect(again.ownNoteKey('n1')).toBeNull()
    expect(() => again.rememberOwnNote('n1', 'KEY-ONE', LATER)).not.toThrow()

    expect(again.ownNoteKey('n1')).toBe('KEY-ONE')
    expect(() => again.forgetOwnNote('n1')).not.toThrow()
    expect(again.ownNoteKey('n1')).toBeNull()
  })
})
