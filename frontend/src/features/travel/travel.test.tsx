import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import App from '../../App'
import { DAYS, HOURS, makeNote, mockApi, notesBody } from '../../test/fixtures'
import { MockSocket, lastSocket } from '../../test/mockSocket'
import { DOOR, fitView } from '../fridge/view'

type Options = Parameters<typeof mockApi>[0]

const PAST_DAY = '2026-12-12T23:59:59.999999Z'

beforeEach(() => vi.stubEnv('TZ', 'UTC'))
afterEach(() => vi.unstubAllEnvs())

function browserTime(zone: string, now: string) {
  vi.stubEnv('TZ', zone)
  vi.setSystemTime(new Date(now))
}

/** The live fridge holds "now"; the fridge as of the 12th holds "then". */
async function boot(options: Options = {}) {
  const now = Date.now()
  const fetchMock = mockApi({
    notes: { body: notesBody([makeNote('now', HOURS, {
      created_at: new Date(now - HOURS).toISOString(), expires_at: new Date(now - HOURS + 7 * DAYS).toISOString(),
    })]) },
    notesAt: (at) => ({ body: { at, notes: [makeNote('then', 2 * DAYS, { x: 0.3 })] } }),
    visitors: (at) => ({ body: { date: at?.slice(0, 10) ?? '2026-12-22', count: at ? 5 : 7 } }),
    ...options,
  })
  render(<App />)
  await screen.findByRole('article', { name: 'body now' })
  return fetchMock
}

const requests = (fetchMock: ReturnType<typeof mockApi>, endpoint: string) =>
  fetchMock.mock.calls
    .map(([url, init]) => ({ url: new URL(String(url), 'http://localhost'), init }))
    .filter(({ url }) => url.pathname === `/api/fridges/global/${endpoint}`)

/** The `at` of every notes read, in order. */
const reads = (fetchMock: ReturnType<typeof mockApi>) => requests(fetchMock, 'notes').map(({ url }) => url.searchParams.get('at'))
const calendarReads = (fetchMock: ReturnType<typeof mockApi>) =>
  requests(fetchMock, 'calendar').map(({ url }) => url.searchParams.get('month'))
const queries = (fetchMock: ReturnType<typeof mockApi>, endpoint: string) =>
  requests(fetchMock, endpoint).map(({ url }) => Object.fromEntries(url.searchParams))

const openClock = () => fireEvent.click(screen.getByRole('button', { name: /Memories · travel to another day/ }))
const dialog = () => screen.getByRole('dialog', { name: 'Memories · Date/Time Properties' })
const day = (name: string) => within(dialog()).getByRole('gridcell', { name })
const onScreen = () => screen.queryAllByRole('article').map((n) => n.getAttribute('aria-label'))
const tab = () => screen.getByRole('button', { name: 'New note' }) as HTMLButtonElement
/** The way back on the memory banner (the date window has one too). */
const backToday = (name = 'Back to today', region = 'Read-only memory') =>
  within(screen.getByRole('region', { name: region })).getByRole('button', { name })
const atInUrl = () => new URL(location.href).searchParams.get('at')

async function travelTo12th() {
  openClock()
  fireEvent.click(await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' }))
  await screen.findByText('Viewing December 12')
}

describe('the clock opens the date and time window', () => {
  it('shows the month as a grid with each day\'s note count, dimming days without notes', async () => {
    const fetchMock = await boot()

    openClock()

    expect(await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' })).toBeTruthy()
    expect(day('15 December, 1 note')).toBeTruthy()
    expect(day('13 December, no notes').classList.contains('dc--empty')).toBe(true)
    expect(day('12 December, 3 notes').classList.contains('dc--empty')).toBe(false)
    expect(within(day('12 December, 3 notes')).getByText('3')).toBeTruthy()
    expect(calendarReads(fetchMock)).toEqual(['2026-12'])
    expect((within(dialog()).getByRole('combobox', { name: 'Month' }) as HTMLSelectElement).value).toBe('12')
    expect((within(dialog()).getByRole('textbox', { name: 'Year' }) as HTMLInputElement).value).toBe('2026')
    expect(screen.getByRole('button', { name: /Memories · travel to another day/ }).getAttribute('aria-expanded')).toBe('true')
  })

  it('draws an analog clock and a digital one', async () => {
    await boot()

    openClock()

    expect(dialog().querySelector('svg.analog')).toBeTruthy()
    expect(within(dialog()).getByRole('timer')).toBeTruthy()
  })

  it('goes to the previous month and back, never past the current one', async () => {
    const fetchMock = await boot()
    openClock()
    await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' })
    expect((within(dialog()).getByRole('button', { name: 'Next month' }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Previous month' }))

    expect(await within(dialog()).findByRole('gridcell', { name: '12 November, 3 notes' })).toBeTruthy()
    expect(calendarReads(fetchMock)).toEqual(['2026-12', '2026-11'])
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Next month' }))
    expect(await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' })).toBeTruthy()
  })

  it('closes with its X, with Escape and with the clock, and keeps no Accept button', async () => {
    await boot()
    openClock()
    expect(within(dialog()).queryByRole('button', { name: /OK|Accept/ })).toBeNull()

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    openClock()
    fireEvent.keyDown(dialog(), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: /Memories · travel to another day/ })).toBe(document.activeElement)
    openClock()
    openClock()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is translated', async () => {
    await boot()
    fireEvent.click(screen.getByRole('button', { name: 'Español' }))

    fireEvent.click(screen.getByRole('button', { name: /Recuerdos · viajar a otro día/ }))

    const win = screen.getByRole('dialog', { name: 'Recuerdos · Propiedades de Fecha y hora' })
    expect(await within(win).findByRole('gridcell', { name: '12 de diciembre, 3 notas' })).toBeTruthy()
    expect(within(win).getByRole('button', { name: 'Volver a hoy' })).toBeTruthy()
  })
})

describe('the browser’s local calendar', () => {
  it('opens on December 31 behind UTC, without shifting date-only weekdays or months', async () => {
    const zone = 'America/Los_Angeles'
    browserTime(zone, '2027-01-01T00:30:00Z')
    const fetchMock = await boot({ calendar: () => ({ body: { days: [{ date: '2026-12-31', note_count: 4, visitors: 6 }] } }) })

    openClock()
    const today = await within(dialog()).findByRole('gridcell', { name: '31 December, 4 notes' })
    expect(today.getAttribute('aria-current')).toBe('date')
    expect(within(dialog()).getByRole('option', { name: 'December' })).toHaveProperty('selected', true)
    expect(within(dialog()).getAllByRole('columnheader').slice(1).map((header) => header.getAttribute('aria-label')))
      .toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
    expect(within(dialog()).getByRole('button', { name: 'Next month' })).toHaveProperty('disabled', true)
    expect(queries(fetchMock, 'calendar')).toEqual([{ month: '2026-12', tz: zone }])
    expect(queries(fetchMock, 'visitors')).toEqual([{ tz: zone }])

    fireEvent.click(today)
    expect(reads(fetchMock)).toEqual([null])
    expect(atInUrl()).toBeNull()
    expect(tab().disabled).toBe(false)
  })

  it('opens January 1 ahead of UTC and keeps a cross-year ISO week live until it ends', async () => {
    const zone = 'Pacific/Kiritimati'
    browserTime(zone, '2026-12-31T10:30:00Z')
    const fetchMock = await boot({ calendar: () => ({ body: { days: [] } }) })

    openClock()
    expect(day('1 January').getAttribute('aria-current')).toBe('date')
    expect(day('2 January').getAttribute('aria-disabled')).toBe('true')
    expect(queries(fetchMock, 'calendar')).toEqual([{ month: '2027-01', tz: zone }])
    fireEvent.click(day('2 January'))
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Week 53, ending January 3' }))
    expect(reads(fetchMock)).toEqual([null])
    expect(atInUrl()).toBeNull()
    expect(tab().disabled).toBe(false)

    openClock()
    fireEvent.keyDown(day('1 January'), { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(day('31 December'))
    fireEvent.keyDown(day('31 December'), { key: 'Enter' })

    const at = '2026-12-31T09:59:59.999999Z'
    expect(await screen.findByText('Viewing December 31, 2026')).toBeTruthy()
    expect(queries(fetchMock, 'calendar')).toEqual([{ month: '2027-01', tz: zone }, { month: '2026-12', tz: zone }])
    expect(reads(fetchMock)).toEqual([null, at])
    expect(atInUrl()).toBe(at)
    expect(tab().disabled).toBe(true)
  })

  it('selects the last instant of a 23-hour spring Sunday for both day and week travel', async () => {
    const zone = 'America/Los_Angeles'
    browserTime(zone, '2026-03-09T07:30:00Z')
    const fetchMock = await boot({ calendar: () => ({ body: { days: [] } }) })

    openClock()
    fireEvent.click(day('7 March'))
    expect(await screen.findByText('Viewing March 7')).toBeTruthy()
    openClock()
    fireEvent.click(day('8 March'))
    expect(await screen.findByText('Viewing March 8')).toBeTruthy()
    openClock()
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Week 10, ending March 8' }))

    const saturday = '2026-03-08T07:59:59.999999Z'
    const sunday = '2026-03-09T06:59:59.999999Z'
    expect(await screen.findByText('Viewing the week ending March 8')).toBeTruthy()
    expect(reads(fetchMock)).toEqual([null, saturday, sunday])
    expect(queries(fetchMock, 'visitors')).toEqual([{ tz: zone }, { at: saturday, tz: zone }, { at: sunday, tz: zone }])
    expect(await screen.findByRole('img', { name: 'Visits through March 8: 5' })).toBeTruthy()
    expect(atInUrl()).toBe(sunday)
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method && init?.body === undefined)).toBe(true)
  })

  it('shows an offset-bearing share at local date and time but reads the same precise instant', async () => {
    const zone = 'America/Los_Angeles'
    browserTime(zone, '2027-01-01T02:00:00Z')
    const shared = '2027-01-01T05:30:12.123456+05:00'
    const at = '2027-01-01T00:30:12.123456Z'
    history.replaceState(null, '', `/?at=${encodeURIComponent(shared)}`)
    const fetchMock = mockApi({
      notesAt: (instant) => ({ body: { at: instant, notes: [] } }),
      visitors: (instant) => ({ body: { date: '2026-12-31', count: instant === at ? 5 : 99 } }),
    })
    render(<App />)

    expect(await screen.findByText('Viewing December 31 at 16:30')).toBeTruthy()
    expect(screen.getByText('Showing the fridge as it was on December 31. It is read-only.').getAttribute('role')).toBe('status')
    expect(await screen.findByRole('img', { name: 'Visits through December 31: 5' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Español' }))
    expect(await screen.findByText('Viendo el 31 de diciembre a las 16:30')).toBeTruthy()
    expect(reads(fetchMock)).toEqual([at])
    expect(queries(fetchMock, 'visitors')).toEqual([{ at, tz: zone }])
    expect(atInUrl()).toBe(shared)
    expect(screen.getByRole('button', { name: 'Nota nueva' })).toHaveProperty('disabled', true)
  })

  it('does not re-use another zone’s cached calendar or visitor reads', async () => {
    const now = '2026-12-22T12:00:00Z'
    browserTime('America/Los_Angeles', now)
    const fetchMock = await boot()
    openClock()
    await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' })
    openClock()

    browserTime('Pacific/Kiritimati', now)
    fireEvent.click(screen.getByRole('button', { name: 'Español' }))
    fireEvent.click(screen.getByRole('button', { name: /Recuerdos · viajar a otro día/ }))
    await screen.findByRole('gridcell', { name: '12 de diciembre, 3 notas' })

    expect(queries(fetchMock, 'calendar')).toEqual([
      { month: '2026-12', tz: 'America/Los_Angeles' }, { month: '2026-12', tz: 'Pacific/Kiritimati' },
    ])
    expect(queries(fetchMock, 'visitors')).toEqual([{ tz: 'America/Los_Angeles' }, { tz: 'Pacific/Kiritimati' }])
  })

  it('falls back to UTC when the browser cannot report a zone', async () => {
    browserTime('America/Los_Angeles', '2027-01-01T00:30:00Z')
    const resolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (this: Intl.DateTimeFormat) {
      return { ...resolvedOptions.call(this), timeZone: '' }
    })
    const fetchMock = await boot({ calendar: () => ({ body: { days: [] } }) })

    openClock()
    expect(day('1 January').getAttribute('aria-current')).toBe('date')
    fireEvent.keyDown(day('1 January'), { key: 'ArrowLeft' })
    fireEvent.keyDown(day('31 December'), { key: 'Enter' })

    const at = '2026-12-31T23:59:59.999999Z'
    expect(await screen.findByText('Viewing December 31, 2026')).toBeTruthy()
    expect(reads(fetchMock)).toEqual([null, at])
    expect(queries(fetchMock, 'calendar')).toEqual([{ month: '2027-01' }, { month: '2026-12' }])
    expect(queries(fetchMock, 'visitors')).toEqual([{}, { at }])
  })
})

describe('one click travels', () => {
  it('goes to the end of that day at once, with a banner and a way back', async () => {
    const fetchMock = await boot()
    openClock()

    fireEvent.click(await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' }))

    expect(await screen.findByText('Viewing December 12')).toBeTruthy()
    expect(reads(fetchMock)).toEqual([null, PAST_DAY])
    expect(await screen.findByRole('article', { name: 'body then' })).toBeTruthy()
    expect(onScreen()).toEqual(['body then'])
    expect(backToday()).toBeTruthy()
    expect(screen.getByText('memory · read only')).toBeTruthy()
  })

  it('says so in Spanish', async () => {
    await boot()
    fireEvent.click(screen.getByRole('button', { name: 'Español' }))
    fireEvent.click(screen.getByRole('button', { name: /Recuerdos · viajar a otro día/ }))

    fireEvent.click(await screen.findByRole('gridcell', { name: '12 de diciembre, 3 notas' }))

    expect(await screen.findByText('Viendo el 12 de diciembre')).toBeTruthy()
    expect(backToday('Volver a hoy', 'Recuerdo de solo lectura')).toBeTruthy()
  })

  it('allows sharing in the past while notes and stamps stay read-only', async () => {
    await boot()
    await travelTo12th()

    expect(tab().disabled).toBe(true)
    const note = await screen.findByRole('article', { name: 'body then' })
    fireEvent.mouseEnter(note)
    fireEvent.focus(note)
    fireEvent.pointerDown(note, { pointerType: 'touch' })

    expect(within(note).getByRole('button', { name: 'Share this note' })).toBeTruthy()
    expect(within(note).queryAllByRole('button')).toHaveLength(1)
  })

  it('closes the composer that was open when the visitor travels', async () => {
    await boot()
    fireEvent.click(tab())
    await screen.findByRole('complementary', { name: 'New note' })

    openClock()
    fireEvent.click(await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' }))
    await screen.findByText('Viewing December 12')

    expect(screen.queryByRole('complementary', { name: 'New note' })).toBeNull()
  })

  it('does not apply live notes to the past, and has them again on the way back', async () => {
    await boot()
    await travelTo12th()
    await screen.findByRole('article', { name: 'body then' })
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))

    act(() => lastSocket().receive({ type: 'note.pinned', note: makeNote('fresh', 0, { x: 0.8 }) }))
    act(() => lastSocket().receive({ type: 'note.hidden', id: 'now' }))

    expect(onScreen()).toEqual(['body then'])
    expect(document.querySelectorAll('.note--fade, .note--fall')).toHaveLength(0)
    fireEvent.click(backToday())
    await waitFor(() => expect(onScreen()).toContain('body fresh'))
  })

  it('"Back to today" restores the live fridge, the composer and the address', async () => {
    await boot()
    await travelTo12th()

    fireEvent.click(backToday())

    expect(screen.queryByText('Viewing December 12')).toBeNull()
    expect(await screen.findByRole('article', { name: 'body now' })).toBeTruthy()
    expect(onScreen()).toEqual(['body now'])
    expect(tab().disabled).toBe(false)
    expect(atInUrl()).toBeNull()
  })

  it('treats today as the live fridge, and does nothing for days still to come', async () => {
    const fetchMock = await boot()
    openClock()
    await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' })

    fireEvent.click(day('23 December'))
    fireEvent.click(day('31 December'))
    expect(day('23 December').getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(day('22 December, no notes'))

    expect(reads(fetchMock)).toEqual([null])
    expect(screen.queryByRole('region', { name: 'Read-only memory' })).toBeNull()
    expect(atInUrl()).toBeNull()
  })

  it('travels to the end of a week from its week number', async () => {
    const fetchMock = await boot()
    openClock()
    await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' })

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Week 50, ending December 13' }))

    expect(await screen.findByText('Viewing the week ending December 13')).toBeTruthy()
    expect(reads(fetchMock)).toEqual([null, '2026-12-13T23:59:59.999999Z'])
  })

  it('treats the week that is still running as the live fridge', async () => {
    const fetchMock = await boot()
    openClock()
    await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' })

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Week 52, ending December 27' }))

    expect(reads(fetchMock)).toEqual([null])
  })

  it('closes the calendar on a compact screen and offers the way back when reopened', async () => {
    await boot()
    await travelTo12th()

    expect(screen.queryByRole('dialog', { name: 'Memories · Date/Time Properties' })).toBeNull()
    openClock()
    expect(within(dialog()).getByRole('status').textContent).toBe('Pick another day, or go back to today.')
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Back to today' }))

    expect(screen.queryByText('Viewing December 12')).toBeNull()
  })

  it('closes the calendar on a compact screen when "Back to today" is pressed, and the focus returns to the clock', async () => {
    await boot()
    await travelTo12th()
    openClock()

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Back to today' }))

    expect(screen.queryByText('Viewing December 12')).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /travel to another day/ }))
  })

  it('keeps the calendar open on a desktop screen after "Back to today", like choosing a day does', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    await boot()
    openClock()
    fireEvent.click(await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' }))
    await screen.findByText('Viewing December 12')

    fireEvent.click(within(dialog()).getByRole('button', { name: 'Back to today' }))

    expect(screen.queryByText('Viewing December 12')).toBeNull()
    expect(dialog()).toBeTruthy()
  })

  it('dismisses on an outside press and leaves the clock and calendar controls operable', async () => {
    await boot()
    openClock()
    const month = within(dialog()).getByRole('combobox', { name: 'Month' })
    fireEvent.pointerDown(month, { pointerType: 'touch' })
    expect(dialog()).toBeTruthy()

    const clock = screen.getByRole('button', { name: /travel to another day/ })
    fireEvent.pointerDown(clock)
    expect(dialog()).toBeTruthy()
    fireEvent.click(clock)
    expect(screen.queryByRole('dialog')).toBeNull()

    openClock()
    fireEvent.pointerDown(screen.getByRole('heading', { name: 'fridge-notes' }), { pointerType: 'touch' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows what the server says when a day cannot be read', async () => {
    await boot({ notesAt: () => ({ status: 422, body: { error: { code: 'invalid_note', field: 'at' } } }) })
    openClock()

    fireEvent.click(await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' }))

    expect((await screen.findByRole('alert')).textContent).toContain('That date cannot be shown.')
    expect(backToday()).toBeTruthy()
  })

  it('says when the fridge was empty that day', async () => {
    await boot({ notesAt: (at) => ({ body: { at, notes: [] } }) })

    await travelTo12th()

    expect(await screen.findByText('The fridge was empty that day.')).toBeTruthy()
  })
})

describe('the address keeps the past view (?at=)', () => {
  it('pushes the instant when travelling and drops it on the way back', async () => {
    await boot()
    const before = history.length

    await travelTo12th()
    expect(atInUrl()).toBe(PAST_DAY)
    expect(history.length).toBe(before + 1)

    fireEvent.click(backToday())
    expect(atInUrl()).toBeNull()
    expect(history.length).toBe(before + 2)
  })

  it('follows the back and forward buttons', async () => {
    await boot()
    await travelTo12th()

    act(() => history.back())
    await waitFor(() => expect(screen.queryByText('Viewing December 12')).toBeNull())
    expect(await screen.findByRole('article', { name: 'body now' })).toBeTruthy()

    act(() => history.forward())
    expect(await screen.findByText('Viewing December 12')).toBeTruthy()
    expect(await screen.findByRole('article', { name: 'body then' })).toBeTruthy()
  })

  it('opens the past view a link points at', async () => {
    history.replaceState(null, '', '/?at=2026-12-05T23:59:59.999Z')
    const fetchMock = mockApi({ notesAt: (at) => ({ body: { at, notes: [makeNote('then', 2 * DAYS)] } }) })
    render(<App />)

    expect(await screen.findByText('Viewing December 5')).toBeTruthy()
    expect(await screen.findByRole('article', { name: 'body then' })).toBeTruthy()
    expect(reads(fetchMock)).toEqual(['2026-12-05T23:59:59.999Z'])
    expect(tab().disabled).toBe(true)
  })

  it('shows an exact instant with its time, as a shared link may carry', async () => {
    history.replaceState(null, '', '/?at=2026-12-05T14:30:00Z')
    mockApi({ notesAt: (at) => ({ body: { at, notes: [] } }) })
    render(<App />)

    expect(await screen.findByText('Viewing December 5 at 14:30')).toBeTruthy()
  })

  it.each([
    ['without a zone', '2026-12-05T10:00:00'],
    ['in the future', '2027-01-01T00:00:00Z'],
    ['that is not a date', 'garbage'],
    ['empty', ''],
  ])('ignores an ?at= %s and shows the live fridge', async (_name, value) => {
    history.replaceState(null, '', `/?at=${encodeURIComponent(value)}`)
    const fetchMock = mockApi({ notes: { body: notesBody([makeNote('now', HOURS)]) } })
    render(<App />)

    expect(await screen.findByRole('article', { name: 'body now' })).toBeTruthy()
    expect(reads(fetchMock)).toEqual([null])
    expect(screen.queryByText(/Viewing/)).toBeNull()
  })
})

describe('keyboard', () => {
  it('moves between days with the arrows, between months with Page Up and Down, and travels with Enter', async () => {
    const fetchMock = await boot()
    openClock()
    await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' })
    const focused = () => document.activeElement?.getAttribute('aria-label')
    await waitFor(() => expect(focused()).toBe('22 December, no notes'))

    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' })
    expect(focused()).toBe('21 December, no notes')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(focused()).toBe('14 December, no notes')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    expect(focused()).toBe('22 December, no notes')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(focused()).toBe('1 December, no notes')
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' })
    await waitFor(() => expect(focused()).toBe('30 November, no notes'))
    expect(calendarReads(fetchMock)).toEqual(['2026-12', '2026-11'])
    fireEvent.keyDown(document.activeElement!, { key: 'PageDown' })
    await waitFor(() => expect(focused()).toBe('22 December, no notes'))

    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' })
    expect(focused()).toBe('8 December, no notes')
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' })

    expect(await screen.findByText('Viewing December 8')).toBeTruthy()
    expect(reads(fetchMock)).toEqual([null, '2026-12-08T23:59:59.999999Z'])
  })

  it('does not run past today with the arrows', async () => {
    await boot()
    openClock()
    await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' })
    await waitFor(() => expect(document.activeElement?.getAttribute('aria-label')).toBe('22 December, no notes'))

    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })

    expect(document.activeElement?.getAttribute('aria-label')).toBe('22 December, no notes')
  })

  it('has one tab stop in the grid', async () => {
    await boot()
    openClock()
    await within(dialog()).findByRole('gridcell', { name: '12 December, 3 notes' })

    const stops = within(dialog()).getAllByRole('gridcell').filter((c) => c.getAttribute('tabindex') === '0')

    expect(stops).toHaveLength(1)
  })
})

describe('lifetime visits (S18)', () => {
  it('starts from the server count and follows the live count', async () => {
    mockApi({ visitors: () => ({ body: { date: '2026-12-22', count: 7 } }) })
    render(<App />)
    expect(screen.getByRole('img', { name: 'Total visits: —' })).toBeTruthy()
    const odometer = await screen.findByRole('img', { name: 'Total visits: 7' })
    expect(odometer.textContent).toBe('000007')
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))

    act(() => lastSocket().receive({ type: 'visitors', date: '2026-12-22', count: 42 }))

    expect(screen.getByRole('img', { name: 'Total visits: 42' }).textContent).toBe('000042')
    expect(screen.getByText('Made with love from an internet bench')).toBeTruthy()
  })

  it('shows the live count even when the first read failed', async () => {
    mockApi({})
    render(<App />)
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))

    act(() => lastSocket().receive({ type: 'visitors', date: '2026-12-22', count: 3 }))

    expect(screen.getByRole('img', { name: 'Total visits: 3' })).toBeTruthy()
  })

  it('reads the total through the visited instant and keeps it when live visits arrive', async () => {
    const fetchMock = await boot()
    await travelTo12th()

    const odometer = await screen.findByRole('img', { name: 'Visits through December 12: 5' })
    expect(odometer.textContent).toBe('000005')
    act(() => lastSocket().receive({ type: 'visitors', date: '2026-12-22', count: 99 }))

    expect(screen.getByRole('img', { name: 'Visits through December 12: 5' })).toBeTruthy()
    const asked = fetchMock.mock.calls.map(([url]) => new URL(String(url), 'http://localhost')).filter((u) => u.pathname.endsWith('/visitors'))
    expect(asked.map((u) => u.searchParams.get('at'))).toEqual([null, PAST_DAY])
    fireEvent.click(backToday())
    expect(await screen.findByRole('img', { name: 'Total visits: 99' })).toBeTruthy()
  })

  it('counts past six digits without breaking', async () => {
    mockApi({})
    render(<App />)
    await waitFor(() => expect(MockSocket.instances).toHaveLength(1))

    act(() => lastSocket().receive({ type: 'visitors', date: '2026-12-22', count: 1234567 }))

    expect(screen.getByRole('img', { name: 'Total visits: 1234567' }).textContent).toBe('1234567')
  })
})

describe('the memory banner is taped on the fridge door (S27)', () => {
  const banner = () => screen.getByRole('region', { name: 'Read-only memory' })
  const place = () => ({
    left: parseFloat(banner().style.left),
    top: parseFloat(banner().style.top),
    width: parseFloat(banner().style.width),
  })
  // The fridge fits the 1000x800 box jsdom gives it: this is where its door is on screen.
  const door = () => {
    const { zoom, tx, ty } = fitView({ w: 1000, h: 800 })
    return { left: tx + DOOR.x * zoom, top: ty + DOOR.y * zoom, right: tx + (DOOR.x + DOOR.w) * zoom }
  }

  it('hangs inside the door, at its top, over its upper edge', async () => {
    await boot()
    await travelTo12th()

    const { left, top, width } = place()
    expect(left).toBeGreaterThanOrEqual(door().left)
    expect(left + width).toBeLessThanOrEqual(door().right)
    expect(top).toBeGreaterThanOrEqual(door().top)
    expect(top).toBeLessThanOrEqual(door().top + 24)
    expect(within(banner()).getByText('memory · read only')).toBeTruthy()
    expect(within(banner()).getByText('Viewing December 12')).toBeTruthy()
  })

  it('keeps its size and stays on screen at every zoom', async () => {
    await boot()
    await travelTo12th()
    const before = place()

    for (let i = 0; i < 5; i++) fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    fireEvent.keyDown(screen.getByRole('region', { name: /Whole fridge/ }), { key: 'ArrowDown', shiftKey: true })
    const after = place()

    expect(after.width).toBe(before.width)
    expect(after.left).toBeGreaterThanOrEqual(0)
    expect(after.left + after.width).toBeLessThanOrEqual(1000)
    expect(after.top).toBeGreaterThanOrEqual(0)
    expect(after.top).toBeLessThan(800)
  })

  it('goes back to today with its button', async () => {
    await boot()
    await travelTo12th()

    fireEvent.click(backToday())

    expect(screen.queryByRole('region', { name: 'Read-only memory' })).toBeNull()
    expect(await screen.findByRole('article', { name: 'body now' })).toBeTruthy()
  })
})
