import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { crc32 } from 'node:zlib'
import { chromium } from 'playwright-core'

const origin = new URL(process.env.RENDER_WEB_ORIGIN || 'http://web:5173').origin
const formats = {
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
  wide: { width: 1200, height: 630 },
}
const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i
const SLUG = /^[a-z0-9-]{1,64}$/
const tapeNotice = 'Masking tape: Neitram, "Malerkrepp", https://commons.wikimedia.org/wiki/File:Malerkrepp.jpg. Cropped, straightened and tinted. CC BY-SA 3.0, https://creativecommons.org/licenses/by-sa/3.0/.'
const magnetNotice = 'Note magnet: MichaelFrey, "Round Refrigerator magnets", https://commons.wikimedia.org/wiki/File:Round_Refrigerator_magnets.jpg. Cropped, cut out and recolored. CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/.'
// Chromium grows slowly with use, so the shared browser is replaced after this many renders or this
// long without any, and started again on the next render.
const RECYCLE_AFTER_RENDERS = 200
const RECYCLE_AFTER_IDLE_MS = 10 * 60_000
const HEALTH_PROBE_MS = 2500
// A Chromium that does not answer close() is killed after this long, so it cannot block new renders.
const CLOSE_TIMEOUT_MS = 5000
// No extra launch flags: Playwright's headless Chromium already passes --disable-extensions,
// --disable-background-networking and --disable-dev-shm-usage, and --disable-gpu or --in-process-gpu
// did not lower peak memory beyond run-to-run noise.
let active = 0
let d2Notice

/**
 * One shared browser, handed out per render. A browser that reached its render limit, sat idle or
 * crashed is retired: it takes no new renders, is closed once its running renders finish, and only
 * then is the next one launched, so two browsers never coexist inside the container's memory limit.
 * A close that fails or takes longer than closeTimeoutMs is followed by kill(); the next browser starts
 * once that has returned, or has itself timed out (the old browser is then dropped and logged).
 */
export function createBrowserHolder({
  launch,
  close = instance => instance.close(),
  kill = instance => instance.kill?.(),
  maxRenders = RECYCLE_AFTER_RENDERS,
  idleMs = RECYCLE_AFTER_IDLE_MS,
  closeTimeoutMs = CLOSE_TIMEOUT_MS,
}) {
  let current
  let closing
  let crashed = false
  let idleTimer

  /** Runs action for at most closeTimeoutMs: 'done', 'failed' (it threw) or 'timeout' (still running). */
  async function bounded(action) {
    let timer
    const timedOut = new Promise(resolve => { timer = setTimeout(resolve, closeTimeoutMs, 'timeout') })
    try {
      return await Promise.race([Promise.resolve().then(action).then(() => 'done', () => 'failed'), timedOut])
    } finally {
      clearTimeout(timer)
    }
  }

  async function shut(entry) {
    let instance
    try {
      instance = await entry.launched
    } catch {
      // Never started: nothing to close.
    }
    if (instance && await bounded(() => close(instance)) !== 'done') {
      // Closing failed or hung: end the process before the next browser starts.
      if (await bounded(() => kill(instance)) === 'timeout') console.error('Chromium did not exit after kill; dropped it')
    }
    entry.finished()
    if (closing === entry.closed) closing = undefined
  }

  function retire(entry) {
    if (entry.retired) return
    entry.retired = true
    if (current === entry) {
      current = undefined
      clearTimeout(idleTimer)
    }
    entry.closed = new Promise(resolve => { entry.finished = resolve })
    closing = entry.closed
    if (entry.leases === 0) shut(entry)
  }

  function start() {
    const entry = { leases: 0, renders: 0, retired: false }
    entry.launched = launch().then(instance => {
      entry.browser = instance
      crashed = false
      instance.once('disconnected', () => {
        if (!entry.retired) crashed = true
        retire(entry)
      })
      return instance
    })
    entry.launched.catch(() => retire(entry))
    return entry
  }

  function release(entry) {
    entry.leases -= 1
    if (entry.leases > 0) return
    if (entry.retired) {
      shut(entry)
      return
    }
    idleTimer = setTimeout(() => retire(entry), idleMs)
    idleTimer.unref()
  }

  return {
    /** Lend the shared browser for one render; call release() when that render is over. */
    async acquire() {
      clearTimeout(idleTimer)
      while (closing) await closing
      current ??= start()
      const entry = current
      entry.leases += 1
      entry.renders += 1
      if (entry.renders >= maxRenders) retire(entry)
      let browser
      try {
        browser = await entry.launched
      } catch (error) {
        release(entry)
        throw error
      }
      let released = false
      return {
        browser,
        release() {
          if (released) return
          released = true
          release(entry)
        },
      }
    },
    /** Never launches a browser: a browser that is not running is not unhealthy, it starts on demand. */
    async healthy(timeoutMs = HEALTH_PROBE_MS) {
      if (crashed) return false
      const entry = current
      if (!entry?.browser) return true
      let timer
      const probe = (async () => {
        const context = await entry.browser.newContext()
        try {
          await context.newPage()
        } finally {
          await context.close().catch(() => {})
        }
        return entry.browser.isConnected()
      })()
      const timeout = new Promise(resolve => {
        timer = setTimeout(resolve, timeoutMs, false)
      })
      try {
        return await Promise.race([probe, timeout])
      } catch {
        // A browser retired while probing was closed on purpose, unless it crashed.
        return entry.retired && !crashed
      } finally {
        clearTimeout(timer)
        probe.catch(() => {})
      }
    },
  }
}

// Playwright's Browser has no way to kill its process, so Chromium is launched as a server on loopback
// (which can be killed) and this process connects to it. A close that never returns is then killed.
const servers = new WeakMap()
const holder = createBrowserHolder({
  async launch() {
    const server = await chromium.launchServer({ host: '127.0.0.1' })
    try {
      const browser = await chromium.connect(server.wsEndpoint())
      servers.set(browser, server)
      return browser
    } catch (error) {
      await server.kill().catch(() => {})
      throw error
    }
  },
  close: browser => servers.get(browser).close(),
  kill: browser => servers.get(browser).kill(),
})

/**
 * One context per browser and language, opened on first use and shared by the renders that follow. A context has
 * its own HTTP cache, so only the first render pays for the app's scripts, fonts and pictures; a context of its own
 * per render started every card from an empty cache. A context that failed to open is not kept, and a context that
 * stopped working can be forgotten so the next render opens a new one. They go away with their browser.
 */
export function createContextPool(open) {
  const pools = new WeakMap()
  const contextOf = (browser, key) => {
    let contexts = pools.get(browser)
    if (!contexts) pools.set(browser, contexts = new Map())
    let entry = contexts.get(key)
    if (!entry) {
      entry = { opened: open(browser, key) }
      contexts.set(key, entry)
      const kept = entry
      kept.opened.then(
        (context) => { kept.context = context },
        () => { if (contexts.get(key) === kept) contexts.delete(key) },
      )
    }
    return entry.opened
  }
  contextOf.forget = (browser, key, context) => {
    const contexts = pools.get(browser)
    if (contexts?.get(key)?.context === context) contexts.delete(key)
  }
  return contextOf
}

const contextOf = createContextPool(async (browser, lang) => {
  const context = await browser.newContext({
    viewport: formats.wide,
    deviceScaleFactor: 1,
    locale: lang === 'en' ? 'en-US' : 'es',
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  })
  // A rendered card only needs the app's own scripts, assets and read-only data.
  await context.route('**/*', route => {
    const resource = new URL(route.request().url())
    return resource.origin === origin && route.request().method() === 'GET'
      ? route.continue()
      : route.abort()
  })
  return context
})

/** Keep the attribution with the PNG, outside the artwork itself. */
function withAttribution(png, notices) {
  if (!notices.length) return png
  const type = Buffer.from('iTXt')
  const data = Buffer.from(`Copyright\0\0\0\0\0${notices.join('\n\n')}`)
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(Buffer.concat([type, data])))
  return Buffer.concat([png.subarray(0, -12), length, type, data, checksum, png.subarray(-12)])
}

function d2License() {
  d2Notice ??= fetch(new URL('/collage/D2-ICONS-LICENSE.txt', origin), {
    signal: AbortSignal.timeout(5000),
  }).then((response) => {
    if (!response.ok) throw new Error('D2 license notice unavailable')
    return response.text()
  }).catch((error) => {
    d2Notice = undefined
    throw error
  })
  return d2Notice
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://renderer')
  if (request.method === 'GET' && url.pathname === '/health') {
    const healthy = await holder.healthy()
    response.writeHead(healthy ? 200 : 503).end(healthy ? 'ok' : 'browser unavailable')
    return
  }
  const format = url.searchParams.get('format')
  const slug = url.searchParams.get('slug')
  const at = url.searchParams.get('at')
  const note = url.searchParams.get('note')
  const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'es'
  if (request.method !== 'GET' || url.pathname !== '/image') {
    response.writeHead(404).end()
    return
  }
  if (!Object.hasOwn(formats, format) || !SLUG.test(slug ?? '') ||
      Boolean(at) === Boolean(note) ||
      (at && (at.length > 40 || !Number.isFinite(Date.parse(at)))) ||
      (note && !UUID.test(note))) {
    response.writeHead(400).end()
    return
  }
  if (active >= 2) {
    response.writeHead(429, { 'Retry-After': '2' }).end()
    return
  }
  active += 1
  // Leave time for the API's 25-second request to receive the completed PNG.
  const deadline = performance.now() + 23_000
  const remaining = () => Math.max(1, deadline - performance.now())
  let lease
  let context
  let page
  let png
  try {
    lease = await holder.acquire()
    context = await contextOf(lease.browser, lang)
    const target = new URL('/_render/share', origin)
    target.search = new URLSearchParams({ slug, format, lang, ...(at ? { at } : { note }) })
    try {
      page = await context.newPage()
    } catch (error) {
      contextOf.forget(lease.browser, lang, context)
      throw error
    }
    await page.setViewportSize(formats[format])
    await page.routeWebSocket('**/*', socket => socket.close())
    await page.goto(target.href, { waitUntil: 'commit', timeout: Math.min(8000, remaining()) })
    // The card reports its own readiness after layout, fonts and image decoding.
    await page.locator('[data-share-ready]').waitFor({ timeout: remaining() })
    const [usesD2, usesMagnet] = await Promise.all([
      page.locator('.sc-hero :is(img[src^="/stickers/d2/"], path[data-shape^="d2-"], [data-paper-shape])').count(),
      page.locator('.sc-hero .note__magnet').count(),
    ])
    const [screenshot, notice] = await Promise.all([
      page.screenshot({ type: 'png', animations: 'disabled', timeout: remaining() }),
      usesD2 ? d2License() : undefined,
    ])
    const notices = [tapeNotice]
    if (usesMagnet) notices.push(magnetNotice)
    if (notice) notices.push(notice)
    png = withAttribution(screenshot, notices)
  } catch (error) {
    console.error('Share render failed:', error.message)
  } finally {
    // The page is closed, and its slot free, before the reply: a visitor's next request must not find it taken.
    await page?.close().catch(() => {})
    lease?.release()
    active -= 1
  }
  if (png) response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).end(png)
  else response.writeHead(503).end()
})

// Importing this file (for its tests) must not open a port.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  server.listen(Number(process.env.PORT || 3030), '::')
}
