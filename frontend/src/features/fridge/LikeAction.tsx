import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type MouseEvent, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { Coffee } from 'pixelarticons/react/Coffee.js'
import { Gift } from 'pixelarticons/react/Gift.js'
import { Heart } from 'pixelarticons/react/Heart.js'
import { Music } from 'pixelarticons/react/Music.js'
import { Smile } from 'pixelarticons/react/Smile.js'
import { Sparkles } from 'pixelarticons/react/Sparkles.js'
import { Star } from 'pixelarticons/react/Star.js'
import { Sun } from 'pixelarticons/react/Sun.js'

import { setNoteStamp } from '../../api/client'
import { FRIDGE_SLUG, notesKey, useCatalog } from '../../api/queries'
import type { Note, NoteStamps, Stamp } from '../../api/types'
import { errorMessage } from '../../i18n'
import { updateNoteStamps } from '../../realtime/notes'

const ART = {
  heart: [Heart, '#b72548'],
  star: [Star, '#926000'],
  smile: [Smile, '#247649'],
  sparkles: [Sparkles, '#6d3fa4'],
  sun: [Sun, '#ad4e14'],
  coffee: [Coffee, '#77462e'],
  music: [Music, '#265caf'],
  gift: [Gift, '#9a2e77'],
} as const
const isStampKey = (key: string): key is keyof typeof ART => Object.hasOwn(ART, key)
const sameStamp = (a: Stamp, b: Stamp) => a.stamp === b.stamp && a.x === b.x && a.y === b.y
const MAX_SHOWN = 5

function StampIcon({ mark, size }: { mark: keyof typeof ART; size: number }) {
  const [Icon, color] = ART[mark]
  return <Icon width={size} height={size} style={{ color }} aria-hidden="true" focusable={false} />
}

export function StampMarks({ note, live }: { note: NoteStamps; live: boolean }) {
  const { t } = useTranslation()
  const shown = note.stamps.slice(-MAX_SHOWN)
  const own = live ? note.my_stamp : null
  // The live visitor alone can see their displaced mark, in place of the oldest public mark if full.
  if (own && !shown.some((mark) => sameStamp(mark, own))) {
    if (shown.length === MAX_SHOWN) shown.shift()
    shown.unshift(own)
  }
  return shown.map(({ stamp, x, y }, index) => isStampKey(stamp) && (
    <span key={index} className="note__stamp" role="img" aria-label={t('stamp.mark', { name: t(`stamp.names.${stamp}`) })}
      style={{ left: `${Math.round(x * 10000) / 100}%`, top: `${Math.round(y * 10000) / 100}%` }}>
      <StampIcon mark={stamp} size={14} />
    </span>
  ))
}

/** Map screen coordinates to the paper's unit square, without relying on the browser's offset units. */
function stampAt({ currentTarget, detail, clientX, clientY }: MouseEvent<HTMLButtonElement>, stamp: string): Stamp {
  const transform = detail === 0 ? null : currentTarget.querySelector('svg')?.getScreenCTM()
  if (!transform) return { stamp, x: 0.5, y: 0.5 }
  const { a, b, c, d, e, f } = transform.inverse()
  const clamp = (point: number) => Math.max(0, Math.min(1, point))
  return { stamp, x: clamp(a * clientX + c * clientY + e), y: clamp(b * clientX + d * clientY + f) }
}

export function StampAction({ note }: { note: Note }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const keys = (useCatalog().data?.stamps ?? []).filter(isStampKey)
  const [step, setStep] = useState<null | 'pick' | { stamp: keyof typeof ART; paper: HTMLElement }>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const picker = useRef<HTMLDivElement>(null)
  const target = useRef<HTMLButtonElement>(null)
  const hintLabel = useRef<HTMLSpanElement>(null)
  const hint = useId()
  const close = () => {
    trigger.current?.focus({ preventScroll: true })
    setStep(null)
  }
  const mutation = useMutation({
    mutationFn: (stamp: Stamp | null) => setNoteStamp(FRIDGE_SLUG, note.id, stamp),
    onSuccess: (marks) => {
      updateNoteStamps(client, note.id, marks)
      void client.invalidateQueries({ queryKey: notesKey })
      if (target.current === document.activeElement || picker.current?.contains(document.activeElement)) close()
      else setStep(null)
    },
  })
  useLayoutEffect(() => {
    if (step === 'pick') picker.current?.querySelector('button')?.focus({ preventScroll: true })
    else if (step) target.current?.focus({ preventScroll: true })
  }, [step])

  const placing = step && step !== 'pick' ? step : null
  useEffect(() => {
    const label = hintLabel.current
    if (!placing || !label) return

    // The message lets clicks through to the paper, so read the mouse position against its bounds.
    const trackMouse = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return
      const { left, right, top, bottom } = label.getBoundingClientRect()
      label.toggleAttribute('data-under-pointer',
        event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom)
    }
    const clear = () => label.removeAttribute('data-under-pointer')
    document.addEventListener('pointermove', trackMouse, { passive: true })
    document.addEventListener('pointerleave', clear)
    return () => {
      document.removeEventListener('pointermove', trackMouse)
      document.removeEventListener('pointerleave', clear)
    }
  }, [placing])

  if (!keys.length) return null
  const active = placing?.stamp ?? note.my_stamp?.stamp ?? 'sparkles'
  return (
    <div className="note__stamp-action" onKeyDown={(event) => {
      if (event.key === 'Escape' && step && !mutation.isPending) {
        event.preventDefault()
        event.stopPropagation()
        mutation.reset()
        close()
      }
    }}>
      <button ref={trigger} type="button" className="note__act" aria-label={t('stamp.choose')} data-tip={t('stamp.choose')}
        aria-expanded={step === 'pick'} aria-disabled={mutation.isPending} onClick={() => {
          if (mutation.isPending) return
          mutation.reset()
          if (step === 'pick') close()
          else setStep('pick')
        }}>
        <StampIcon mark={isStampKey(active) ? active : 'sparkles'} size={16} />
      </button>
      {step === 'pick' && (
        <div ref={picker} className="note__stamp-picker" role="group" aria-label={t('stamp.choose')}>
          {keys.map((stamp) => (
            <button key={stamp} type="button" className="note__act" aria-label={t(`stamp.names.${stamp}`)}
              data-tip={t(`stamp.names.${stamp}`)} aria-pressed={stamp === note.my_stamp?.stamp}
              aria-disabled={mutation.isPending} onClick={(event) => {
                if (mutation.isPending) return
                const paper = event.currentTarget.closest('.note')?.querySelector<HTMLElement>('.note__paper')
                if (paper) setStep({ stamp, paper })
              }}>
              <StampIcon mark={stamp} size={16} />
            </button>
          ))}
          {note.my_stamp && (
            <button type="button" className="note__act note__stamp-remove" aria-disabled={mutation.isPending}
              onClick={() => { if (!mutation.isPending) mutation.mutate(null) }}>
              {t('stamp.remove')}
            </button>
          )}
        </div>
      )}
      {placing && createPortal(
        <button ref={target} type="button" className="note__stamp-target" aria-label={t('stamp.place')}
          aria-describedby={hint} aria-disabled={mutation.isPending} onClick={(event) => {
            if (!mutation.isPending) mutation.mutate(stampAt(event, placing.stamp))
          }}>
          <svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 1 1" preserveAspectRatio="none"
            style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} />
        </button>,
        placing.paper,
      )}
      {(placing || mutation.isError) && (
        <div className={`note__stamp-message${step === 'pick' ? ' note__stamp-message--picker' : ''}`}>
          {placing && <span ref={hintLabel} className="note__stamp-hint" id={hint}>{t('stamp.hint')}</span>}
          {mutation.isError && <span role="status">{errorMessage(t, mutation.error)}</span>}
        </div>
      )}
    </div>
  )
}
