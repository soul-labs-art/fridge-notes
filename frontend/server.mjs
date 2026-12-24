import { readFile } from 'node:fs/promises'
import compression from 'compression'
import express from 'express'
import { createProxyMiddleware } from 'http-proxy-middleware'
import { shareMetadata } from './shareMetadata.ts'

const api = new URL(process.env.API_ORIGIN).origin
const html = await readFile(new URL('./dist/index.html', import.meta.url), 'utf8')
const app = express()
app.disable('x-powered-by')
app.get('/health', (_req, res) => res.send('ok'))

// Railway adds the client address, then this proxy appends the address of the edge.
const proxy = { target: api, changeOrigin: true, xfwd: true }
app.use(createProxyMiddleware({ ...proxy, pathFilter: '/api/**' }))
app.use(compression())
// Vite includes the content hash in these filenames, so they can stay cached across releases.
app.use('/assets', express.static('dist/assets', { index: false, immutable: true, maxAge: '1y' }))
app.use(express.static('dist', { index: false, maxAge: '1h' }))
app.get(['/', '/about', '/n/:id', '/_render/share'], async (req, res) => {
  res.set('Cache-Control', 'no-store').type('html').send(await shareMetadata(html, req.originalUrl, api))
})

const server = app.listen(Number(process.env.PORT || 3000), '::')
const sockets = createProxyMiddleware({ ...proxy, changeOrigin: false, pathFilter: '/ws/**' })
server.on('upgrade', (req, socket, head) => {
  if (!req.url?.startsWith('/ws/')) return socket.destroy()
  sockets.upgrade(req, socket, head)
})
