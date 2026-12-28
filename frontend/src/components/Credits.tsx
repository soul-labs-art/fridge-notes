import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { PAGE_TITLES } from '../../shareMetadata'
import { About } from './About'

export function Credits() {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(() => location.pathname === '/about')
  const trigger = useRef<HTMLAnchorElement>(null)
  const titles = PAGE_TITLES[i18n.language === 'es' ? 'es' : 'en']
  const opened = useRef(false)

  // The title says which page is up: About while the dialog is open, the home title once it closes (a page opened on
  // /about had the About title from the server). Until the dialog has been open the server's title stays.
  useEffect(() => {
    if (open) {
      document.title = titles.about
      opened.current = true
    } else if (opened.current) {
      document.title = titles.home
      opened.current = false
    }
  }, [open, titles])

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
