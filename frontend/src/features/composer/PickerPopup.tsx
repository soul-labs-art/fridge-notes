import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'

interface Props {
  label: string
  icon: ReactNode
  /** Short text next to the button, such as a counter. */
  aside?: ReactNode
  children: (close: () => void) => ReactNode
}

/** A button that opens a tray of choices below it (the Win98 dropdown pickers for shapes and stickers). */
export function PickerPopup({ label, icon, aside, children }: Props) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || !open) return
    event.stopPropagation()
    setOpen(false)
    button.current?.focus()
  }

  return (
    <div className="pk" ref={root} onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        className="chunk pk__button"
        data-tip={label}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? `${id}-tray` : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {icon}
        <span>{label}</span>
        <svg className="pk__caret" viewBox="0 0 9 6" aria-hidden="true" focusable="false" shapeRendering="crispEdges">
          <path d="M0 0h9L4.5 5z" />
        </svg>
      </button>
      {aside}
      {open && (
        <div id={`${id}-tray`} className="pk__tray" role="group" aria-label={label}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}
