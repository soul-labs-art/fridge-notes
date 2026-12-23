/** Calendar arithmetic on UTC dates written `YYYY-MM-DD`. The fridge keeps days in UTC (L22), so does this. */

const DAY_MS = 86_400_000

export const pad = (n: number) => String(n).padStart(2, '0')

export const dateKey = (ms: number) => new Date(ms).toISOString().slice(0, 10)
export const dateMs = (date: string) => Date.parse(`${date}T00:00:00Z`)
export const addDays = (date: string, days: number) => dateKey(dateMs(date) + days * DAY_MS)
export const monthKey = (date: string) => date.slice(0, 7)
export const todayKey = () => dateKey(Date.now())

/** Monday = 0 … Sunday = 6. */
export const weekday = (date: string) => (new Date(dateMs(date)).getUTCDay() + 6) % 7

export const weekStart = (date: string) => addDays(date, -weekday(date))
export const weekEnd = (date: string) => addDays(date, 6 - weekday(date))

/** The ISO 8601 week number: the week with the year's first Thursday is week 1. */
export function isoWeek(date: string): number {
  const thursday = addDays(weekStart(date), 3)
  const firstThursday = weekStart(`${thursday.slice(0, 4)}-01-04`)
  return Math.floor((dateMs(thursday) - dateMs(addDays(firstThursday, 3))) / (7 * DAY_MS)) + 1
}

/** The last instant of a UTC day, as the ISO string the API takes in `?at=`. */
export const endOfDay = (date: string) => `${date}T23:59:59.999999Z`

export const daysInMonth = (month: string) => {
  const [year, m] = month.split('-').map(Number)
  return new Date(Date.UTC(year, m, 0)).getUTCDate()
}

export const shiftMonth = (month: string, by: number) => {
  const [year, m] = month.split('-').map(Number)
  const index = year * 12 + (m - 1) + by
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`
}

/** The weeks of a month as rows of seven dates (Monday first); days outside the month are null. */
export function monthRows(month: string): (string | null)[][] {
  const first = `${month}-01`
  const cells: (string | null)[] = [
    ...Array.from({ length: weekday(first) }, () => null),
    ...Array.from({ length: daysInMonth(month) }, (_, i) => `${month}-${pad(i + 1)}`),
  ]
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, r) => cells.slice(r * 7, r * 7 + 7))
}

const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.(\d+))?)?(?:Z|[+-]\d{2}:\d{2})$/

/** A `?at=` value the API would take: an ISO instant with a zone, not in the future. Normalised to UTC, else null. */
export function parseAt(value: string | null, nowMs: number): string | null {
  const match = value && ISO_WITH_ZONE.exec(value)
  if (!match) return null
  const ms = Date.parse(value)
  const micros = (match[1] ?? '').slice(3, 6).padEnd(3, '0')
  if (!Number.isFinite(ms) || ms > nowMs || (ms === nowMs && micros !== '000')) return null
  const iso = new Date(ms).toISOString()
  return micros === '000' ? iso : `${iso.slice(0, -1)}${micros}Z`
}
