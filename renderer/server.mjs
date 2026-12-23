import { createServer } from 'node:http'
import { chromium } from 'playwright-core'

const origin = new URL(process.env.RENDER_WEB_ORIGIN || 'http://web:5173').origin
const formats = {
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
  wide: { width: 1200, height: 630 },
}
const UUID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i
const SLUG = /^[a-z0-9-]{1,64}$/
let browser
let active = 0

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://renderer')
  const format = url.searchParams.get('format')
  const slug = url.searchParams.get('slug')
  const at = url.searchParams.get('at')
  const note = url.searchParams.get('note')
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
      serviceWorkers: 'block',
      reducedMotion: 'reduce',
    })
    const target = new URL('/_render/share', origin)
    target.search = new URLSearchParams({ slug, format, ...(at ? { at } : { note }) })
    // A rendered card only needs the app's own scripts, assets and read-only data.
    await context.route('**/*', route => {
      const resource = new URL(route.request().url())
      return resource.origin === origin && route.request().method() === 'GET'
        ? route.continue()
        : route.abort()
    })
    const page = await context.newPage()
    await page.routeWebSocket('**/*', socket => socket.close())
    await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 10000 })
    await page.locator('[data-share-ready]').waitFor({ timeout: 10000 })
    await page.waitForLoadState('networkidle', { timeout: 4000 })
    await page.evaluate(async () => { await document.fonts.ready })
    const png = await page.screenshot({ type: 'png', animations: 'disabled', timeout: 5000 })
    response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).end(png)
  } catch (error) {
    console.error('Share render failed:', error.message)
    response.writeHead(503).end()
  } finally {
    await context?.close().catch(() => {})
    active -= 1
  }
}).listen(3030)
