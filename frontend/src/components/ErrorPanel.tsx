import type { ReactNode } from 'react'

import { FridgeBackdrop } from '../features/fridge/FridgeBackdrop'
import { Cutout } from './Cutout'
import { FridgeIcon } from './pixelIcons'

interface ErrorPanelProps {
  /** Language of the message, for screen readers; the screen can show before <html lang> is set. */
  lang?: string
  message: string
  /** The actions of the screen (reload, back to the fridge): the app's own buttons. */
  children?: ReactNode
}

/**
 * A full-screen fallback: the blurred kitchen with the fridge in its place (the collage itself) and one paper
 * cut-out centred over it, holding the Win98 window About and the editor use. Public/404.html draws the same
 * screen without React, from the same pictures.
 */
export function ErrorPanel({ lang, message, children }: ErrorPanelProps) {
  return (
    <div className="errscreen" lang={lang}>
      <div className="stage__bg" aria-hidden="true" />
      <div className="errscreen__world" aria-hidden="true">
        <FridgeBackdrop />
      </div>
      <main className="errscreen__main">
        <Cutout className="errpanel">
          <div className="window collage-window errpanel__window">
            <div className="title-bar">
              <FridgeIcon className="collage-window__icon" />
              <div className="title-bar-text">
                <h1>fridge-notes</h1>
              </div>
            </div>
            <div className="window-body errpanel__body">
              <p role="alert" className="cmp__error errpanel__message">
                {message}
              </p>
              <div className="errpanel__actions">{children}</div>
            </div>
          </div>
        </Cutout>
      </main>
    </div>
  )
}
