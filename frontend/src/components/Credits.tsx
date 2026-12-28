import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { About } from './About'

export function Credits() {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(() => location.pathname === '/about')
  const trigger = useRef<HTMLAnchorElement>(null)

  const close = () => {
    if (location.pathname === '/about') {
      history.replaceState(history.state, '', `/${location.search}${location.hash}`)
    }
    setOpen(false)
    trigger.current?.focus()
  }

  return (
    <>
      <p className="credits">
        <a ref={trigger} href={`/about?lang=${i18n.language}`} aria-haspopup="dialog"
          onClick={(event) => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            setOpen(true)
          }}>{t('credits.about')}</a>
      </p>
      {open && <About onClose={close} />}
    </>
  )
}
