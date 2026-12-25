import type { TFunction } from 'i18next'

import { dateKey, dateMs } from './dates'

/** Creating a formatter is slow, and the calendar names a month in every one of its days: keep one per language. */
const monthFormats = new Map<string, Intl.DateTimeFormat>()
function monthFormat(lang: string) {
  let format = monthFormats.get(lang)
  if (!format) monthFormats.set(lang, (format = new Intl.DateTimeFormat(lang, { month: 'long', timeZone: 'UTC' })))
  return format
}

/** Month name of a UTC date in the UI language ("December" / "diciembre"). */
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

const todayYear = () => dateKey(Date.now()).slice(0, 4)

/** What the banner says about the view: a day, the end of a week, or an exact instant (a shared link may have one). */
export function viewLabel(t: TFunction, lang: string, at: string, kind: 'day' | 'week'): string {
  const date = longDate(t, lang, dateKey(Date.parse(at)))
  if (kind === 'week') return t('travel.viewingWeek', { date })
  return /T23:59:59\.999(?:999)?Z$/.test(at) ? t('travel.viewing', { date }) : t('travel.viewingAt', { date, time: at.slice(11, 16) })
}
