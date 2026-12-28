import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { fridgeKey, notesKey } from '../api/queries'
import { useRealtime } from '../store/realtime'
import { setActiveSocket } from './cursors'
import { parseMessage } from './messages'
import { applyNoteEvent, clearLeaving } from './notes'
import { FridgeSocket } from './socket'

function socketUrl() {
  const url = new URL('/ws/fridges/global', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  url.searchParams.set('kitchen', '1')
  // Use a fresh anonymous ID each day, shared by tabs and reloads of this browser.
  try {
    const key = 'fridge-visit'
    const day = new Date().toISOString().slice(0, 10)
    const saved = localStorage.getItem(key)
    if (!saved?.startsWith(day + ':')) localStorage.setItem(key, day + ':' + crypto.randomUUID())
    const id = localStorage.getItem(key)?.slice(day.length + 1)
    if (id) url.searchParams.set('visitor', id)
  } catch {
    // Storage or secure random IDs can be unavailable in private browsing.
  }
  return url.href
}

/**
 * Keeps the page in the fridge: connects, comes back after a drop and reads the notes again when it does (events may
 * have been missed), and turns server events into cache and store updates.
 */
export function useFridgeRealtime() {
  const queryClient = useQueryClient()

  useEffect(() => {
    const store = useRealtime.getState()
    const socket = new FridgeSocket(socketUrl(), {
      open: (reconnected) => {
        store.opened()
        if (reconnected) {
          void queryClient.invalidateQueries({ queryKey: notesKey })
          void queryClient.invalidateQueries({ queryKey: fridgeKey })
        }
      },
      message: (data) => {
        const message = parseMessage(data)
        if (!message) return
        if (message.type === 'presence') store.setPresence(message.count, message.kitchen)
        else if (message.type === 'visitors') store.setVisitors(message.date, message.count)
        else if (message.type === 'cursors') store.setCursors(message.cursors, performance.now())
        else applyNoteEvent(queryClient, message)
      },
      closed: (code, retrying) => store.closed(code, retrying),
    })
    setActiveSocket(socket)
    socket.start()
    return () => {
      setActiveSocket(null)
      socket.stop()
      clearLeaving()
      store.reset()
    }
  }, [queryClient])
}
