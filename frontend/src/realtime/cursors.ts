import type { FridgeSocket } from './socket'

/** The server drops cursor updates beyond 15 per second, so the client stays just under it. */
export const CURSOR_GAP_MS = 70

let active: FridgeSocket | null = null

/** The socket cursors travel on; null while the page has none. */
export const setActiveSocket = (socket: FridgeSocket | null) => {
  active = socket
}

export const sendCursor = (x: number, y: number) => active?.send({ type: 'cursor', x, y }) ?? false

/**
 * Passes on the latest pointer position, at most once per `gap`: the first one at once, the rest as one trailing
 * send so the other visitors see where the pointer stopped.
 */
export function createCursorSender(send: (x: number, y: number) => void, gap = CURSOR_GAP_MS) {
  let last = -Infinity
  let pending: [number, number] | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  const flush = () => {
    timer = undefined
    if (!pending) return
    const [x, y] = pending
    pending = null
    last = performance.now()
    send(x, y)
  }

  return {
    move(x: number, y: number) {
      pending = [x, y]
      if (timer !== undefined) return
      const wait = last + gap - performance.now()
      if (wait <= 0) flush()
      else timer = setTimeout(flush, wait)
    },
    /** Forget what is waiting: the pointer left the fridge. */
    stop() {
      pending = null
      clearTimeout(timer)
      timer = undefined
    },
  }
}
