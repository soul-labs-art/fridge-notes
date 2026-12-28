import { Component, type ReactNode } from 'react'

import i18n from '../i18n'
import { ErrorPanel } from './ErrorPanel'

export class AppErrorBoundary extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false }

  static getDerivedStateFromError() {
    return { crashed: true }
  }

  render() {
    if (!this.state.crashed) return this.props.children
    return (
      <ErrorPanel lang={i18n.language} message={i18n.t('errors.app_failed')}>
        <button type="button" className="chunk" onClick={() => location.reload()}>{i18n.t('errors.reload_page')}</button>
      </ErrorPanel>
    )
  }
}
