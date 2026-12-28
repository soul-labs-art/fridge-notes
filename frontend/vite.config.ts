import { AsyncLocalStorage } from 'node:async_hooks'
import react from '@vitejs/plugin-react'
import { robotsTag, shareMetadata } from './shareMetadata.ts'
import { defineConfig } from 'vitest/config'

const apiProxy = process.env.VITE_API_PROXY ?? 'http://localhost:8000'
// Same default as the API's PUBLIC_ORIGIN: the dev server itself.
const publicOrigin = new URL(process.env.PUBLIC_ORIGIN || 'http://localhost:5173').origin
// transformIndexHtml does not receive the request, so the language of the visitor travels with it.
const visitor = new AsyncLocalStorage<string | undefined>()

export default defineConfig({
  plugins: [react(), {
    // index.html paints itself from an inline style: the app stylesheet must not hold back that first paint on a slow
    // connection. It loads as a print sheet and turns on when it arrives; main.tsx waits for it before it renders.
    name: 'fridge-async-stylesheet',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html: string) => html.replace(
        /<link rel="stylesheet"([^>]*)>/g,
        (_link, attributes: string) => `<link rel="stylesheet"${attributes} media="print" onload="this.media='all'">`
          + `<noscript><link rel="stylesheet"${attributes}></noscript>`,
      ),
    },
  }, {
    name: 'fridge-share-metadata',
    apply: 'serve',
    configureServer: (server) => {
      server.middlewares.use((req, res, next) => {
        const robots = robotsTag(req.originalUrl ?? req.url ?? '/')
        if (robots) res.setHeader('X-Robots-Tag', robots)
        visitor.run(req.headers['accept-language'], next)
      })
    },
    transformIndexHtml: (html, ctx) => shareMetadata(html, ctx.originalUrl ?? ctx.path, apiProxy, {
      origin: publicOrigin,
      acceptLanguage: visitor.getStore(),
    }),
  }],
  css: {
    // 98.css ships `@media (not(hover))`, which lightningcss rejects. errorRecovery keeps the invalid rule and only
    // warns about it instead of failing the build; browsers ignore a media query they cannot parse.
    lightningcss: { errorRecovery: true },
  },
  server: {
    host: true,
    allowedHosts: ['web'],
    port: 5173,
    // Bind mounts from Windows/macOS hosts do not emit file events inside Docker.
    watch: { usePolling: process.env.VITE_USE_POLLING === 'true' },
    proxy: {
      // xfwd: the API trusts one X-Forwarded-For hop, so it must see the browser's address, not the dev server's.
      '/api': { target: apiProxy, changeOrigin: true, xfwd: true },
      '/ws': { target: apiProxy, ws: true, xfwd: true },
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'app',
          include: ['src/**/*.{test,spec}.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['./src/test/setup.ts'],
        },
      },
      // The Node side: the production server and the metadata it injects, without the DOM setup of the app tests.
      { extends: true, test: { name: 'server', include: ['shareMetadata.test.ts', 'server.test.mjs'], environment: 'node' } },
    ],
  },
})
