import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'

export interface SelectOption {
  value: string
  content: ReactNode
}

interface Props {
  label: string
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
}

/** Win98 drop-down list (select-only combobox pattern): the closed box shows the choice, the list picks one. */
export function Win98Select({ label, value, options, onChange }: Props) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const selected = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )

  useEffect(() => {
    if (!open) return
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  useEffect(() => {
    if (open) (list.current?.children[active] as HTMLElement | undefined)?.scrollIntoView?.({ block: 'nearest' })
  }, [open, active])

  const show = () => {
    setActive(selected)
    setOpen(true)
  }
  const pick = (index: number) => {
    onChange(options[index].value)
    setOpen(false)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const { key } = event
    const last = options.length - 1
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault()
      if (!open) show()
      else setActive((i) => Math.max(0, Math.min(last, i + (key === 'ArrowDown' ? 1 : -1))))
    } else if ((key === 'Home' || key === 'End') && open) {
      event.preventDefault()
      setActive(key === 'Home' ? 0 : last)
    } else if ((key === 'Enter' || key === ' ') && open) {
      event.preventDefault()
      pick(active)
    } else if (key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    } else if (key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div className="cbx" ref={root}>
      <span id={`${id}-label`} className="vh">
        {label}
      </span>
      <button
        type="button"
        className="cbx__button"
        data-tip={label}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-activedescendant={open ? `${id}-option-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        // Some browsers activate a button on the Space key-up: it must not reopen the list Space just closed.
        onKeyUp={(event) => event.key === ' ' && event.preventDefault()}
      >
        <span id={`${id}-value`} className="cbx__value">
          {options[selected]?.content}
        </span>
        <span className="cbx__arrow" aria-hidden="true">
          <svg viewBox="0 0 9 6" focusable="false" shapeRendering="crispEdges">
            <path d="M0 0h9L4.5 5z" />
          </svg>
        </span>
      </button>
      {open && (
        <ul ref={list} id={`${id}-list`} className="cbx__list" role="listbox" aria-labelledby={`${id}-label`} tabIndex={-1}>
          {options.map((option, i) => (
            <li
              key={option.value}
              id={`${id}-option-${i}`}
              role="option"
              aria-selected={i === selected}
              className={i === active ? 'is-active' : undefined}
              onPointerEnter={() => setActive(i)}
              onClick={() => pick(i)}
            >
              {option.content}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
