import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import App from '../App'
import { HOURS, NOW, makeNote, mockApi, notesBody } from '../test/fixtures'
import { HOVER_DELAY_MS } from './Tooltip'
import { placeTooltip } from './tooltipPosition'

/** The tooltips wait on timers: fake them once the app has loaded (waitFor cannot run with them faked). */
function fakeTimers() {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(NOW)
}

const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
const tooltip = () => screen.queryByRole('tooltip')

async function openComposer() {
  await waitFor(() => expect(screen.queryByText('Loading the fridge…')).toBeNull())
  fireEvent.click(screen.getByRole('button', { name: 'New note' }))
  return screen.getByRole('complementary', { name: 'New note' })
}

/** Hover with a mouse for longer than the delay and read what the tooltip says. */
function hoverText(el: Element) {
  fireEvent.pointerOver(el, { pointerType: 'mouse' })
  wait(HOVER_DELAY_MS)
  const text = tooltip()?.textContent ?? null
  fireEvent.pointerOut(el, { pointerType: 'mouse' })
  return text
}

beforeEach(() => {
  mockApi({})
})

describe('tooltips', () => {
  it('shows the tool name after a short hover delay, in English and in Spanish', async () => {
    render(<App />)
    await openComposer()
    fakeTimers()
    const eraser = screen.getByRole('button', { name: 'Eraser' })

    fireEvent.pointerOver(eraser, { pointerType: 'mouse' })
    wait(HOVER_DELAY_MS - 1)
    expect(tooltip()).toBeNull()
    wait(1)
    expect(tooltip()?.textContent).toBe('Eraser')
    fireEvent.pointerOut(eraser, { pointerType: 'mouse' })
    expect(tooltip()).toBeNull()

    vi.useRealTimers()
    fireEvent.click(screen.getByRole('button', { name: 'Español' }))
    fakeTimers()
    expect(hoverText(screen.getByRole('button', { name: 'Borrador' }))).toBe('Borrador')
  })

  it('does not show when the pointer leaves before the delay, nor for touch', async () => {
    render(<App />)
    await openComposer()
    fakeTimers()
    const undo = screen.getByRole('button', { name: 'Undo' })

    fireEvent.pointerOver(undo, { pointerType: 'mouse' })
    wait(HOVER_DELAY_MS - 100)
    fireEvent.pointerOut(undo, { pointerType: 'mouse' })
    wait(HOVER_DELAY_MS)
    expect(tooltip()).toBeNull()

    fireEvent.pointerOver(undo, { pointerType: 'touch' })
    wait(HOVER_DELAY_MS * 2)
    expect(tooltip()).toBeNull()
  })

  it('shows at once on keyboard focus and hides on Escape without closing anything else', async () => {
    render(<App />)
    await openComposer()
    fakeTimers()
    const eraser = screen.getByRole('button', { name: 'Eraser' })

    act(() => eraser.focus())
    expect(tooltip()?.textContent).toBe('Eraser')

    fireEvent.keyDown(eraser, { key: 'Escape' })
    expect(tooltip()).toBeNull()
    expect(screen.getByRole('complementary', { name: 'New note' })).toBeTruthy()
    expect(document.activeElement).toBe(eraser)
  })

  it('hides on blur', async () => {
    render(<App />)
    await openComposer()
    fakeTimers()
    const pen = screen.getByRole('button', { name: 'Draw' })

    act(() => pen.focus())
    expect(tooltip()?.textContent).toBe('Draw')
    act(() => pen.blur())
    expect(tooltip()).toBeNull()
  })

  it('hides when the control is pressed', async () => {
    render(<App />)
    await openComposer()
    fakeTimers()
    const pen = screen.getByRole('button', { name: 'Draw' })

    fireEvent.pointerOver(pen, { pointerType: 'mouse' })
    wait(HOVER_DELAY_MS)
    expect(tooltip()).not.toBeNull()
    fireEvent.pointerDown(pen, { pointerType: 'mouse', button: 0 })
    expect(tooltip()).toBeNull()
  })

  it('describes a control whose name does not already say it, and leaves a named one alone', async () => {
    render(<App />)
    await openComposer()
    fakeTimers()
    const eraser = screen.getByRole('button', { name: 'Eraser' })
    const font = screen.getByRole('combobox', { name: /Handwriting/ })

    act(() => eraser.focus())
    expect(eraser.hasAttribute('aria-describedby')).toBe(false)
    act(() => font.focus())
    const tip = tooltip()!
    expect(tip.textContent).toBe('Handwriting')
    expect(font.getAttribute('aria-describedby')).toBe(tip.id)
    act(() => font.blur())
    expect(font.hasAttribute('aria-describedby')).toBe(false)
  })

  it('names every composer tool, swatch and picker', async () => {
    render(<App />)
    await openComposer()
    fakeTimers()

    const expected: [Element, string][] = [
      [screen.getByRole('button', { name: 'Move' }), 'Move'],
      [screen.getByRole('button', { name: 'Draw' }), 'Draw'],
      [screen.getByRole('button', { name: 'Eraser' }), 'Eraser'],
      [screen.getByRole('button', { name: 'Write' }), 'Write'],
      [screen.getByRole('button', { name: 'Undo' }), 'Undo'],
      [screen.getByRole('button', { name: 'Shapes' }), 'Shapes'],
      [screen.getByRole('button', { name: 'Stickers' }), 'Stickers'],
      [screen.getByRole('radio', { name: 'Blue ink' }).closest('label')!, 'Blue ink'],
      [screen.getByRole('radio', { name: 'Pink paper' }).closest('label')!, 'Pink paper'],
      [screen.getByRole('radio', { name: 'Fine brush' }).closest('label')!, 'Fine brush'],
      [screen.getByRole('combobox', { name: /Handwriting/ }), 'Handwriting'],
      [screen.getByRole('combobox', { name: /Paper shape/ }), 'Paper shape'],
      [screen.getByRole('button', { name: 'Minimize the note panel' }), 'Minimize the note panel'],
      [screen.getByRole('button', { name: 'Rotate left' }), 'Rotate left'],
      [screen.getByRole('button', { name: 'Remove' }), 'Remove'],
    ]
    for (const [el, text] of expected) expect(hoverText(el), text).toBe(text)
  })

  it('names the placement controls', async () => {
    render(<App />)
    await openComposer()
    fireEvent.change(screen.getByRole('textbox', { name: 'Note text' }), { target: { value: 'hola' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pin it on the fridge' }))
    const bar = screen.getByRole('group', { name: 'Place the note' })
    fakeTimers()

    expect(hoverText(within(bar).getByRole('button', { name: 'Move left' }))).toBe('Move left')
    expect(hoverText(within(bar).getByRole('button', { name: 'Rotate right' }))).toBe('Rotate right')
    expect(hoverText(within(bar).getByRole('button', { name: 'Cancel' }))).toBe('Back to the editor (Esc)')
    expect(hoverText(screen.getByRole('button', { name: /Pin here/ }))).toBe('Pin the note here')
  })

  it('names the zoom, minimap, taskbar and calendar window controls', async () => {
    render(<App />)
    await waitFor(() => expect(screen.queryByText('Loading the fridge…')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    fireEvent.click(screen.getByRole('button', { name: /Date and time/ }))
    const dialog = screen.getByRole('dialog', { name: 'Date/Time Properties' })
    fakeTimers()

    const expected: [Element, string][] = [
      [screen.getByRole('button', { name: 'Zoom in' }), 'Zoom in'],
      [screen.getByRole('button', { name: 'Zoom out' }), 'Zoom out'],
      [screen.getByRole('button', { name: 'Fit the whole fridge' }), 'Fit the whole fridge'],
      [screen.getByRole('group', { name: 'Minimap' }), 'Minimap'],
      [screen.getByRole('button', { name: 'Español' }), 'Español'],
      [screen.getByRole('button', { name: 'English' }), 'English'],
      [screen.getByRole('button', { name: 'Share this moment' }), 'Share this moment'],
      [screen.getByRole('button', { name: /Date and time/ }), 'Date and time'],
      [screen.getByText('— people in the kitchen'), 'Visitors connected right now'],
      [within(dialog).getByRole('button', { name: 'Close' }), 'Close'],
      [within(dialog).getByRole('button', { name: 'Previous month' }), 'Previous month'],
      [within(dialog).getByRole('button', { name: 'Next year' }), 'Next year'],
    ]
    for (const [el, text] of expected) expect(hoverText(el), text).toBe(text)
  })

  it('names the like, share and report buttons on a note', async () => {
    mockApi({ notes: { body: notesBody([makeNote('n1', HOURS)]) } })
    render(<App />)
    const note = await screen.findByRole('article')
    act(() => note.focus())
    fakeTimers()

    expect(hoverText(within(note).getByRole('button', { name: /^Like note/ }))).toBe('Like note, 0 likes')
    expect(hoverText(within(note).getByRole('button', { name: 'Share this note' }))).toBe('Share this note')
    expect(hoverText(within(note).getByRole('button', { name: 'Report this note' }))).toBe('Report this note')
  })
})

describe('placeTooltip', () => {
  const viewport = { w: 1000, h: 800 }
  const size = { w: 80, h: 20 }
  const target = (left: number, top: number, w = 30, h = 30) => ({ left, top, right: left + w, bottom: top + h })

  it('sits above the target, centred, without touching it', () => {
    const t = target(300, 400)
    const at = placeTooltip({ target: t, size, viewport })
    expect(at.side).toBe('top')
    expect(at.left).toBe(t.left + 15 - size.w / 2)
    expect(at.top + size.h).toBeLessThan(t.top)
  })

  it('goes below when there is no room above', () => {
    const t = target(300, 4)
    const at = placeTooltip({ target: t, size, viewport })
    expect(at.side).toBe('bottom')
    expect(at.top).toBeGreaterThan(t.bottom)
  })

  it('stays inside the viewport at the edges', () => {
    expect(placeTooltip({ target: target(0, 400), size, viewport }).left).toBeGreaterThanOrEqual(0)
    const right = placeTooltip({ target: target(985, 400), size, viewport })
    expect(right.left + size.w).toBeLessThanOrEqual(viewport.w)
  })
})
