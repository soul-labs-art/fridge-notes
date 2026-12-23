import { vi } from 'vitest'

/** A WebSocket the tests drive by hand: `open()`, `receive(message)` and `drop(code)` play the server's part. */
export class MockSocket {
  static instances: MockSocket[] = []
  static readonly OPEN = 1

  readonly url: string
  readyState = 0
  sent: string[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: string }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  closedByClient = false

  constructor(url: string) {
    this.url = url
    MockSocket.instances.push(this)
  }

  open() {
    this.readyState = 1
    this.onopen?.()
  }

  receive(message: unknown) {
    this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) })
  }

  /** The server (or the network) ends the connection. */
  drop(code: number) {
    this.readyState = 3
    this.onclose?.({ code })
  }

  send(data: string) {
    this.sent.push(data)
  }

  close() {
    this.closedByClient = true
    this.readyState = 3
  }

  /** What the client sent, parsed. */
  get messages(): unknown[] {
    return this.sent.map((s) => JSON.parse(s) as unknown)
  }
}

export function installMockSocket() {
  MockSocket.instances = []
  vi.stubGlobal('WebSocket', MockSocket)
}

/** The newest socket the app opened. */
export const lastSocket = () => MockSocket.instances[MockSocket.instances.length - 1]
