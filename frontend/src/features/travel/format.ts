import type { TFunction } from 'i18next'

import { browserTimeZone, dateMs, endOfDay, localDateKey, todayKey } from './dates'

/** Creating a formatter is slow, and the calendar names a month in every one of its days: keep one per language. */
const monthFormats = new Map<string, Intl.DateTimeFormat>()
function monthFormat(lang: string) {
  let format = monthFormats.get(lang)
  if (!format) monthFormats.set(lang, (format = new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' })))
  return format
}

/** Month name of a calendar date in the UI language ("December" / "diciembre"). */
export const monthName = (lang: string, date: string) => monthFormat(lang).format(dateMs(date))

const parts = (lang: string, date: string) => ({ day: Number(date.slice(8, 10)), month: monthName(lang, date) })

/** "December 12" / "12 de diciembre"; the year is added only when it is not this year's. */
export function longDate(t: TFunction, lang: string, date: string): string {
  const year = date.slice(0, 4)
  return year === todayYear()
    ? t('travel.date', parts(lang, date))
    : t('travel.dateYear', { ...parts(lang, date), year })
}

/** "12 December" / "12 de diciembre": the way a grid cell is named. */
export const dayLabel = (t: TFunction, lang: string, date: string) => t('travel.dayLabel', parts(lang, date))

export const noteCount = (t: TFunction, count: number) => (count === 0 ? t('travel.noNotes') : t('travel.notes', { count }))

const todayYear = () => todayKey().slice(0, 4)

/** What the banner says about the view: a day, the end of a week, or an exact instant (a shared link may have one). */
export function viewLabel(t: TFunction, lang: string, at: string, kind: 'day' | 'week'): string {
  const ms = Date.parse(at)
  const day = localDateKey(ms)
  const date = longDate(t, lang, day)
  if (kind === 'week') return t('travel.viewingWeek', { date })
  const end = endOfDay(day)
  // Also keep the day label for older links that used millisecond rather than microsecond precision.
  if (at === end || at === `${end.slice(0, -4)}Z`) return t('travel.viewing', { date })
  const local = new Intl.DateTimeFormat(lang, {
    timeZone: browserTimeZone() ?? 'UTC',
    month: 'long', day: 'numeric', year: day.slice(0, 4) === todayYear() ? undefined : 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(ms)
  return t('travel.viewing', { date: local })
}
