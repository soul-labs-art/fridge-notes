import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { fridgeKey, notesKey } from '../api/queries'
import { useRealtime } from '../store/realtime'
import { setActiveSocket } from './cursors'
import { parseMessage } from './messages'
import { applyNoteEvent, clearLeaving } from './notes'
import { FridgeSocket } from './socket'

const socketUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/fridges/global`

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
        if (message.type === 'presence') store.setPresence(message.count)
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
