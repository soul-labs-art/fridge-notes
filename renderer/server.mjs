import { createServer } from 'node:http'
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
let browser
let active = 0
let d2Notice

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

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://renderer')
  if (request.method === 'GET' && url.pathname === '/health') {
    response.writeHead(200).end('ok')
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
  let context
  try {
    browser ??= chromium.launch().then(instance => {
      instance.once('disconnected', () => { browser = undefined })
      return instance
    }).catch(error => {
      browser = undefined
      throw error
    })
    const chromiumBrowser = await browser
    context = await chromiumBrowser.newContext({
      viewport: formats[format],
      deviceScaleFactor: 1,
      locale: lang === 'en' ? 'en-US' : 'es',
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    })
    const target = new URL('/_render/share', origin)
    target.search = new URLSearchParams({ slug, format, lang, ...(at ? { at } : { note }) })
    // A rendered card only needs the app's own scripts, assets and read-only data.
    await context.route('**/*', route => {
      const resource = new URL(route.request().url())
      return resource.origin === origin && route.request().method() === 'GET'
        ? route.continue()
        : route.abort()
    })
    const page = await context.newPage()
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
    const png = withAttribution(screenshot, notices)
    response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).end(png)
  } catch (error) {
    console.error('Share render failed:', error.message)
    response.writeHead(503).end()
  } finally {
    await context?.close().catch(() => {})
    active -= 1
  }
}).listen(Number(process.env.PORT || 3030), '::')
