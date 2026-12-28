/** A read index.html started before the app existed (its inline script, see index.html). */
export interface EarlyRead {
  response: Promise<Response>
  /** The 15 s deadline the read was started with, the same the client gives its own. */
  signal: AbortSignal
  /** When the answer's headers arrived (ms since epoch); 0 while it is still on its way. */
  done: number
}

declare global {
  interface Window {
    __early?: Record<string, EarlyRead>
  }
}

/**
 * How long an answer may wait for the app. The live connection opens with the app, so what happened between the answer
 * and that moment would be missing from it; a read that old is dropped and the app asks again.
 */
const MAX_AGE_MS = 10_000

/** The read the page started for this address, once: later asks (a refresh, a retry) go to the network and are current. */
export function takeEarly(path: string): EarlyRead | undefined {
  const read = window.__early?.[path]
  if (!read) return undefined
  delete window.__early![path]
  return read.done && Date.now() - read.done > MAX_AGE_MS ? undefined : read
}
