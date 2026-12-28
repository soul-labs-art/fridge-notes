import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useCalendar } from '../../api/queries'
import { Cutout } from '../../components/Cutout'
import { dateOfAt, useTimeTravel } from '../../store/timeTravel'
import { desktopQuery } from '../../ui/scale'
import { Clock } from './AnalogClock'
import {
  addDays,
  isoWeek,
  monthKey,
  monthRows,
  pad,
  shiftMonth,
  todayKey,
  weekEnd,
  weekStart,
} from './dates'
import { dayLabel, longDate, monthName, noteCount } from './format'

export const CLOCK_BUTTON_ID = 'clock-button'
/** How far back the calendar goes: the project is newer than this. */
const MIN_DATE = '2020-01-01'

const clampDate = (date: string, today: string) => (date > today ? today : date < MIN_DATE ? MIN_DATE : date)

/** Same day number in another month or year, kept inside the days that exist and are not in the future. */
function sameDayIn(date: string, month: string, today: string): string {
  const last = Number(addDays(`${shiftMonth(month, 1)}-01`, -1).slice(8))
  return clampDate(`${month}-${pad(Math.min(Number(date.slice(8)), last))}`, today)
}

/** The Win98 "Date/Time Properties" window, recreated as a taped cut-out: one click on a day travels there (L23). */
export function DateTimeWindow() {
  const open = useTimeTravel((s) => s.open)
  return open ? <Properties /> : null
}

function Properties() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const at = useTimeTravel((s) => s.at)
  const kind = useTimeTravel((s) => s.kind)
  const returnedToToday = useTimeTravel((s) => s.returnedToToday)
  const today = todayKey()
  const selected = dateOfAt(at)
  const [focus, setFocus] = useState(selected ?? today)
  const [mode, setMode] = useState(kind)
  const [yearText, setYearText] = useState(focus.slice(0, 4))
  const dialog = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const moved = useRef(true)
  const month = monthKey(focus)
  const calendar = useCalendar(month)
  const counts = new Map(calendar.data?.days.map((d) => [d.date, d.note_count]))

  // The keyboard moves the grid's one tab stop; the button that holds it takes the focus.
  useEffect(() => {
    if (!moved.current) return
    moved.current = false
    grid.current?.querySelector<HTMLElement>('[role="gridcell"][tabindex="0"]')?.focus()
  }, [focus])

  useEffect(() => {
    const dismissOutside = (event: PointerEvent) => {
      const panel = dialog.current?.parentElement
      const clock = document.getElementById(CLOCK_BUTTON_ID)
      const path = event.composedPath()
      if ((panel && path.includes(panel)) || (clock && path.includes(clock))) return
      useTimeTravel.getState().setOpen(false)
    }
    document.addEventListener('pointerdown', dismissOutside, true)
    return () => document.removeEventListener('pointerdown', dismissOutside, true)
  }, [])

  const goTo = (date: string, keepFocus = true) => {
    const next = clampDate(date, today)
    moved.current = keepFocus
    setFocus(next)
    setYearText(next.slice(0, 4))
  }

  const travel = (date: string, nextMode = mode, closeOnMobile = false) => {
    if (date > today) return
    const time = useTimeTravel.getState()
    if (nextMode === 'week') time.goToWeek(date)
    else time.goToDay(date)
    goTo(date, false)
    if (closeOnMobile && !window.matchMedia(desktopQuery).matches) close(false)
  }

  const close = (restoreFocus = true) => {
    useTimeTravel.getState().setOpen(false)
    if (restoreFocus) document.getElementById(CLOCK_BUTTON_ID)?.focus()
  }

  const backToToday = () => {
    useTimeTravel.getState().backToToday()
    if (!window.matchMedia(desktopQuery).matches) close()
  }

  const onGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key } = event
    const target = event.target as HTMLElement
    if (target.getAttribute('role') !== 'gridcell' || event.ctrlKey || event.metaKey || event.altKey) return
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    if (Object.hasOwn(steps, key)) goTo(addDays(focus, steps[key]))
    else if (key === 'Home') goTo(weekStart(focus))
    else if (key === 'End') goTo(weekEnd(focus))
    else if (key === 'PageUp' || key === 'PageDown') goTo(sameDayIn(focus, shiftMonth(month, key === 'PageUp' ? -1 : 1), today))
    else if (key === 'Enter') travel(focus, mode, true)
    else return
    event.preventDefault()
  }

  const commitYear = () => {
    const year = Number(yearText)
    if (/^\d{4}$/.test(yearText) && year >= 2020 && `${year}-01-01` <= today) goTo(sameDayIn(focus, `${year}-${focus.slice(5, 7)}`, today), false)
    else setYearText(focus.slice(0, 4))
  }

  const prevMonth = shiftMonth(month, -1)
  const nextMonth = shiftMonth(month, 1)
  const atFirstMonth = `${prevMonth}-28` < MIN_DATE
  const atLastMonth = `${nextMonth}-01` > today
  const base = selected ?? today
  const previous = addDays(base, mode === 'week' ? -7 : -1)
  const next = addDays(base, mode === 'week' ? 7 : 1)
  const weekdayFormat = new Intl.DateTimeFormat(lang, { weekday: 'short', timeZone: 'UTC' })
  const weekdays = Array.from({ length: 7 }, (_, i) => weekdayFormat.format(Date.UTC(2024, 0, 1 + i)))

  return (
    <Cutout className="dtp" tapes={1}>
      <div
        ref={dialog}
        className="window dtp__window"
        role="dialog"
        aria-labelledby="dtp-title"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            close()
          }
        }}
      >
        <div className="title-bar">
          <div className="title-bar-text">
            <h2 id="dtp-title">{t('travel.window')}</h2>
          </div>
          <button type="button" className="tbb" aria-label={t('travel.close')} data-tip={t('travel.close')} onClick={(event) => close(event.detail === 0)}>
            <svg viewBox="0 0 12 12" width="12" height="12" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
              <path d="M2 2h2v2H2zM4 4h2v2H4zM6 6h2v2H6zM8 8h2v2H8zM8 2h2v2H8zM6 4h2v2H6zM4 6h2v2H4zM2 8h2v2H2z" />
            </svg>
          </button>
        </div>
        <div className="window-body dtp__body">
          <div className="dtp__main">
            <fieldset className="gb">
              <legend>{t('travel.groupDate')}</legend>
              <div className="dtp__row">
                <button type="button" className="sq dtp__month-step" aria-label={t('travel.prevMonth')} data-tip={t('travel.prevMonth')} disabled={atFirstMonth} onClick={() => goTo(sameDayIn(focus, prevMonth, today), false)}>
                  ‹
                </button>
                <select
                  aria-label={t('travel.month')}
                  data-tip={t('travel.month')}
                  value={month.slice(5)}
                  onChange={(event) => goTo(sameDayIn(focus, `${focus.slice(0, 4)}-${event.target.value}`, today), false)}
                >
                  {Array.from({ length: 12 }, (_, i) => {
                    const value = pad(i + 1)
                    const first = `${focus.slice(0, 4)}-${value}-01`
                    return (
                      <option key={value} value={value} disabled={first > today}>
                        {monthName(lang, first)}
                      </option>
                    )
                  })}
                </select>
                <span className="dtp__year">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    aria-label={t('travel.year')}
                    data-tip={t('travel.year')}
                    value={yearText}
                    onChange={(event) => setYearText(event.target.value)}
                    onBlur={commitYear}
                    onKeyDown={(event) => event.key === 'Enter' && commitYear()}
                  />
                  <span className="dtp__spin">
                    <button type="button" aria-label={t('travel.yearUp')} data-tip={t('travel.yearUp')} onClick={() => goTo(sameDayIn(focus, `${Number(focus.slice(0, 4)) + 1}-${focus.slice(5, 7)}`, today), false)}>
                      <svg viewBox="0 0 8 6" aria-hidden="true" focusable="false"><path d="M0 5h8L4 1z" /></svg>
                    </button>
                    <button type="button" aria-label={t('travel.yearDown')} data-tip={t('travel.yearDown')} onClick={() => goTo(sameDayIn(focus, `${Number(focus.slice(0, 4)) - 1}-${focus.slice(5, 7)}`, today), false)}>
                      <svg viewBox="0 0 8 6" aria-hidden="true" focusable="false"><path d="M0 1h8L4 5z" /></svg>
                    </button>
                  </span>
                </span>
                <button type="button" className="sq dtp__month-step dtp__month-step--next" aria-label={t('travel.nextMonth')} data-tip={t('travel.nextMonth')} disabled={atLastMonth} onClick={() => goTo(sameDayIn(focus, nextMonth, today), false)}>
                  ›
                </button>
              </div>
              <div ref={grid} className="dtp__grid" role="grid" aria-label={t('travel.grid')} onKeyDown={onGridKeyDown}>
                <div className="dtp__week dtp__week--head" role="row">
                  <span className="dtp__week-head" role="columnheader">{t('travel.weekHead')}</span>
                  {weekdays.map((name, index) => (
                    <span key={name} role="columnheader" aria-label={name}>
                      {lang.startsWith('es') ? 'LMXJVSD'[index] : name.slice(0, 1)}
                    </span>
                  ))}
                </div>
                {monthRows(month).map((row) => {
                  const anchor = row.find((d) => d !== null)!
                  const end = weekEnd(anchor)
                  return (
                    <div key={anchor} className="dtp__week" role="row">
                      <div role="rowheader">
                        <button
                          type="button"
                            className="wk"
                          aria-label={t('travel.weekButton', { n: isoWeek(anchor), date: longDate(t, lang, end) })}
                          aria-disabled={weekStart(anchor) > today}
                          onClick={() => weekStart(anchor) <= today && travel(anchor, 'week', true)}
                        >
                          {isoWeek(anchor)}
                        </button>
                      </div>
                      {row.map((date, i) => {
                        if (!date) return <span key={`blank-${i}`} role="gridcell" aria-hidden="true" className="dc dc--blank" />
                        const future = date > today
                        const count = counts.get(date)
                        const known = !future && count !== undefined
                        const name = known ? t('travel.dayName', { date: dayLabel(t, lang, date), notes: noteCount(t, count) }) : dayLabel(t, lang, date)
                        const active = date === (selected ?? today)
                        const classes = ['dc', date === today && 'dc--today', active && 'dc--selected', known && count === 0 && 'dc--empty']
                        return (
                          <button
                            key={date}
                            type="button"
                            role="gridcell"
                            className={classes.filter(Boolean).join(' ')}
                            aria-label={name}
                            aria-disabled={future}
                            aria-selected={active}
                            aria-current={date === today ? 'date' : undefined}
                            tabIndex={date === focus ? 0 : -1}
                            onClick={() => travel(date, mode, true)}
                          >
                            {Number(date.slice(8))}
                            {known && count > 0 && <i className="dc__n">{count}</i>}
                          </button>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            </fieldset>
            <fieldset className="gb gb--time">
              <legend>{t('travel.groupTime')}</legend>
              <Clock />
            </fieldset>
          </div>
          <div className="dtp__options">
            <fieldset className="gb dtp__mode">
              <legend>{t('travel.mode')}</legend>
              {(['day', 'week'] as const).map((item) => (
                <label key={item}>
                  <input type="radio" name="travel-mode" checked={mode === item} onChange={() => {
                    setMode(item)
                    if (selected) travel(selected, item)
                  }} />
                  {t(`travel.mode_${item}`)}
                </label>
              ))}
            </fieldset>
            <button type="button" className="sq" aria-label={t(`travel.previous_${mode}`)} data-tip={t(`travel.previous_${mode}`)} disabled={previous < MIN_DATE}
              onClick={() => travel(previous)}>‹</button>
            <button type="button" className="sq" aria-label={t(`travel.next_${mode}`)} data-tip={t(`travel.next_${mode}`)} disabled={base === today}
              onClick={() => travel(next > today ? today : next)}>›</button>
          </div>
          <p className="dtp__status" role="status">
            {at ? t('travel.hintTravelled') : t(returnedToToday ? 'travel.hintToday' : 'travel.hint')}
          </p>
          {calendar.isError && (
            <div className="dtp__foot">
              <span role="status">{t('travel.calendarUnavailable')}</span>
              <button type="button" disabled={calendar.isFetching} onClick={() => void calendar.refetch()}>
                {t('fridge.retry')}
              </button>
            </div>
          )}
          <div className="dtp__foot">
            <button type="button" className="chunk" disabled={at === null} onClick={backToToday}>
              {t('travel.back')}
            </button>
          </div>
        </div>
      </div>
    </Cutout>
  )
}
