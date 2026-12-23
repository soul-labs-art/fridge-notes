import { useEffect } from 'react'

import { useTimeTravel } from '../../store/timeTravel'
import { parseAt } from './dates'

const atOf = (search: string) => parseAt(new URLSearchParams(search).get('at'), Date.now())

/**
 * Keeps the past view in the address (`?at=<ISO UTC>`): travelling pushes a history entry, back and forward travel
 * with it. The first load is read by `hydrate` (see App), so a link opens straight on its view.
 */
export function useTimeTravelUrl() {
  useEffect(() => {
    const unsubscribe = useTimeTravel.subscribe((state, previous) => {
      if (state.at === previous.at || state.at === atOf(location.search)) return
      const url = new URL(location.href)
      if (state.at) url.searchParams.set('at', state.at)
      else url.searchParams.delete('at')
      history.pushState(null, '', url)
    })
    const onPop = () => useTimeTravel.getState().hydrate(location.search)
    window.addEventListener('popstate', onPop)
    return () => {
      unsubscribe()
      window.removeEventListener('popstate', onPop)
    }
  }, [])
}
