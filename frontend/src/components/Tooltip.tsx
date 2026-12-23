import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

import { toLocal } from '../ui/scale'
import { placeTooltip } from './tooltipPosition'

/** How long the pointer rests on a control before its tooltip appears; keyboard focus shows it at once. */
export const HOVER_DELAY_MS = 500

interface Tip {
  host: HTMLElement
  text: string
  /** A tip the pointer opened closes when it leaves; one focus opened closes on blur. */
  source: 'hover' | 'focus'
}

const hostOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null

const textOf = (host: HTMLElement) => host.dataset.tip?.trim() ?? ''

/** The control already says it: its own label or visible text is the tip, so nothing needs describing. */
const alreadyNamed = (host: HTMLElement, text: string) =>
  host.getAttribute('aria-label') === text || host.textContent?.trim() === text

/** Focus that came from the keyboard (or a script), not from pressing the control with the pointer. */
function keyboardFocus(el: Element) {
  try {
    return el.matches(':focus-visible')
  } catch {
    return true
  }
}

/**
 * One Win98-style tooltip for the whole page (S25). Any element with `data-tip="text"` gets it: after a short delay
 * under the mouse, at once on keyboard focus, gone on Escape, blur, pointer leave or press. It is placed above or
 * below the control and never over it, ignores the pointer, and does not animate under reduced motion.
 */
export function TooltipLayer() {
  const id = useId()
  const [tip, setTip] = useState<Tip | null>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const current = useRef<Tip | null>(null)
  const hideRef = useRef(() => {})

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    // A tip the user dismissed (Escape, a press) stays away until the pointer or focus leaves that control.
    let dismissed: HTMLElement | null = null

    const hide = () => {
      clearTimeout(timer)
      timer = undefined
      current.current = null
      setTip(null)
    }
    hideRef.current = hide
    const show = (next: Tip) => {
      clearTimeout(timer)
      current.current = next
      setTip(next)
    }
    const leave = (host: HTMLElement | null, related: EventTarget | null, source: Tip['source']) => {
      if (!host || (related instanceof Node && host.contains(related))) return
      if (dismissed === host) dismissed = null
      if (current.current?.host === host && current.current.source === source) hide()
      else if (source === 'hover') clearTimeout(timer)
    }

    const onOver = (event: PointerEvent) => {
      const host = hostOf(event.target)
      if (event.pointerType === 'touch' || !host || host === dismissed || current.current?.host === host) return
      clearTimeout(timer)
      const text = textOf(host)
      if (text) timer = setTimeout(() => show({ host, text, source: 'hover' }), HOVER_DELAY_MS)
    }
    const onOut = (event: PointerEvent) => leave(hostOf(event.target), event.relatedTarget, 'hover')
    const onFocusIn = (event: FocusEvent) => {
      const host = hostOf(event.target)
      const text = host && textOf(host)
      if (host && text && host !== dismissed && keyboardFocus(event.target as Element)) show({ host, text, source: 'focus' })
    }
    const onFocusOut = (event: FocusEvent) => leave(hostOf(event.target), event.relatedTarget, 'focus')
    const onPointerDown = (event: PointerEvent) => {
      dismissed = hostOf(event.target)
      hide()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !current.current) return
      // The first Escape only puts the tooltip away: the dialog or panel under it stays as it is.
      event.preventDefault()
      event.stopPropagation()
      dismissed = current.current.host
      hide()
    }

    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerout', onOut)
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('click', hide, true)
    document.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('blur', hide)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerout', onOut)
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('click', hide, true)
      document.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('blur', hide)
    }
  }, [])

  // Describe the control while the tip is up, unless its own name already says the same thing.
  useEffect(() => {
    if (!tip || alreadyNamed(tip.host, tip.text) || tip.host.hasAttribute('aria-describedby')) return
    const host = tip.host
    host.setAttribute('aria-describedby', id)
    return () => host.removeAttribute('aria-describedby')
  }, [tip, id])

  // Sit next to the control and follow it while it moves (a pan, a note growing under the pointer); leave if it goes.
  useLayoutEffect(() => {
    const el = bubble.current
    if (!tip || !el) return
    // The top layer keeps the tip above a modal dialog that is open.
    try {
      el.showPopover?.()
    } catch {
      // Already shown or not supported: it is a fixed box anyway.
    }
    let frame = 0
    let last = ''
    const place = () => {
      if (!tip.host.isConnected) return hideRef.current()
      // The control's box is in screen pixels, the tooltip is laid out in page pixels (see toLocal).
      const box = tip.host.getBoundingClientRect()
      const at = placeTooltip({
        target: { left: toLocal(box.left), top: toLocal(box.top), right: toLocal(box.right), bottom: toLocal(box.bottom) },
        size: { w: el.offsetWidth, h: el.offsetHeight },
        viewport: { w: toLocal(window.innerWidth), h: toLocal(window.innerHeight) },
      })
      const key = `${at.left}|${at.top}`
      if (key !== last) {
        last = key
        el.style.left = `${at.left}px`
        el.style.top = `${at.top}px`
      }
      el.dataset.side = at.side
      frame = requestAnimationFrame(place)
    }
    place()
    return () => cancelAnimationFrame(frame)
  }, [tip])

  return tip ? (
    <div ref={bubble} id={id} className="tip" role="tooltip" popover="manual">
      {tip.text}
    </div>
  ) : null
}
