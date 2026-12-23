/**
 * Close codes after which retrying cannot help (README, Realtime): origin not allowed, unknown fridge, and the two this
 * client could only cause itself (a binary frame, a frame over 1 KiB), which would only happen again.
 */
export const STOP_CODES: ReadonlySet<number> = new Set([4403, 4404, 1003, 1009])

const BASE_DELAY_MS = 500
const MAX_DELAY_MS = 10_000
/** A connection that lasted this long counts as healthy: the next failure starts the backoff over. */
const HEALTHY_MS = 10_000
const OPEN = 1

export interface SocketEvents {
  /** `reconnected` is true for every connection after the first attempt: anything may have been missed. */
  open: (reconnected: boolean) => void
  message: (data: string) => void
  closed: (code: number, retrying: boolean) => void
}

/** Wait before the n-th retry: 0.5 s doubling to a 10 s cap, with jitter so clients do not retry in step. */
export const retryDelay = (attempt: number) =>
  Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt) * (0.5 + Math.random() * 0.5)

/** A WebSocket that comes back by itself until the server says it should not. */
export class FridgeSocket {
  private ws: WebSocket | null = null
  private attempt = 0
  private connections = 0
  private retry: ReturnType<typeof setTimeout> | undefined
  private healthy: ReturnType<typeof setTimeout> | undefined
  private stopped = false

  constructor(
    private readonly url: string,
    private readonly events: SocketEvents,
  ) {}

  start() {
    this.connect()
  }

  /** Sends a message if the socket is open; returns whether it did. */
  send(message: unknown): boolean {
    if (this.ws?.readyState !== OPEN) return false
    this.ws.send(JSON.stringify(message))
    return true
  }

  stop() {
    this.stopped = true
    clearTimeout(this.retry)
    clearTimeout(this.healthy)
    const ws = this.ws
    this.ws = null
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = null
      ws.close()
    }
  }

  private connect() {
    const reconnected = this.connections++ > 0
    let ws: WebSocket
    try {
      ws = new WebSocket(this.url)
    } catch {
      this.ended(1006)
      return
    }
    this.ws = ws
    ws.onopen = () => {
      this.healthy = setTimeout(() => (this.attempt = 0), HEALTHY_MS)
      this.events.open(reconnected)
    }
    ws.onmessage = (event) => {
      if (typeof event.data === 'string') this.events.message(event.data)
    }
    ws.onclose = (event) => {
      if (ws === this.ws) this.ended(event.code)
    }
  }

  private ended(code: number) {
    this.ws = null
    clearTimeout(this.healthy)
    if (this.stopped) return
    const retrying = !STOP_CODES.has(code)
    this.events.closed(code, retrying)
    if (retrying) this.retry = setTimeout(() => this.connect(), retryDelay(this.attempt++))
  }
}
