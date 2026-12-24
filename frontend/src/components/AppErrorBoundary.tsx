import { Component, type ReactNode } from 'react'

import i18n from '../i18n'

export class AppErrorBoundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false }

  static getDerivedStateFromError() {
    return { crashed: true }
  }

  render() {
    if (!this.state.crashed) return this.props.children
    return (
      <main className="about window" lang={i18n.language}>
        <div className="title-bar"><h1 className="title-bar-text">fridge-notes</h1></div>
        <div className="window-body">
          <p role="alert">{i18n.t('errors.app_failed')}</p>
          <button type="button" className="chunk" onClick={() => location.reload()}>{i18n.t('errors.reload_page')}</button>
        </div>
      </main>
    )
  }
}
