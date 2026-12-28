import { readFile } from 'node:fs/promises'
import { createServer as createHttpServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import compression from 'compression'
import express from 'express'
import { createProxyMiddleware } from 'http-proxy-middleware'
import { robotsTag, shareMetadata } from './shareMetadata.ts'

/** The production server: the built app, its page metadata and the proxy to the API. Not listening yet. */
export async function createServer({ api, origin, dist }) {
  const html = await readFile(join(dist, 'index.html'), 'utf8')
  const notFoundPage = await readFile(join(dist, '404.html'), 'utf8')
  const app = express()
  app.disable('x-powered-by')
  app.get('/health', (_req, res) => res.send('ok'))

  // Railway adds the client address, then this proxy appends the address of the edge.
  const proxy = { target: api, changeOrigin: true, xfwd: true }
  app.use(createProxyMiddleware({ ...proxy, pathFilter: '/api/**' }))
  app.use(compression())
  const notFound = (_req, res) => res.status(404).set('X-Robots-Tag', 'noindex').type('html').send(notFoundPage)
  // Build artifacts, not pages: the template has no metadata and the error page must not answer 200.
  app.get(['/index.html', '/404.html'], notFound)
  // Vite includes the content hash in these filenames, so they can stay cached across releases.
  app.use('/assets', express.static(join(dist, 'assets'), { index: false, immutable: true, maxAge: '1y' }))
  // The collage pictures keep their names when one is replaced, so no year and no immutable: a day fresh, then the cache
  // answers at once and revalidates (ETag) in the background for a week.
  app.use('/collage', express.static(join(dist, 'collage'), {
    index: false,
    setHeaders: (res) => res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800'),
  }))
  app.use(express.static(dist, { index: false, maxAge: '1h' }))
  app.get(['/', '/about', '/n/:id', '/_render/share'], async (req, res) => {
    const robots = robotsTag(req.originalUrl)
    if (robots) res.set('X-Robots-Tag', robots)
    const page = await shareMetadata(html, req.originalUrl, api, { origin, acceptLanguage: req.get('accept-language') })
    res.set('Cache-Control', 'no-store').type('html').send(page)
  })
  app.use(notFound)

  const server = createHttpServer(app)
  const sockets = createProxyMiddleware({ ...proxy, changeOrigin: false, pathFilter: '/ws/**' })
  server.on('upgrade', (req, socket, head) => {
    if (!req.url?.startsWith('/ws/')) return socket.destroy()
    sockets.upgrade(req, socket, head)
  })
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3000)
  const server = await createServer({
    api: new URL(process.env.API_ORIGIN).origin,
    // Canonical and Open Graph addresses; the API gets the same variable for the links it builds.
    origin: new URL(process.env.PUBLIC_ORIGIN || `http://localhost:${port}`).origin,
    dist: fileURLToPath(new URL('./dist', import.meta.url)),
  })
  server.listen(port, '::')
}
