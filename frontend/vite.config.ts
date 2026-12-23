import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const apiProxy = process.env.VITE_API_PROXY ?? 'http://localhost:8000'

function shareMetadata(): Plugin {
  return {
    name: 'fridge-share-metadata',
    apply: 'serve',
    async transformIndexHtml(_html, ctx) {
      const url = new URL(ctx.originalUrl ?? ctx.path, 'http://localhost')
      const note = /^\/n\/([a-f\d-]{36})\/?$/i.exec(url.pathname)?.[1]
      const at = url.pathname === '/' ? url.searchParams.get('at') : null
      if (!note && !at) return
      const query = new URLSearchParams(note ? { note } : { at: at! })
      const lang = url.searchParams.get('lang')
      if (lang) query.set('lang', lang)
      try {
        const response = await fetch(`${apiProxy}/api/fridges/global/share/metadata?${query}`, {
          signal: AbortSignal.timeout(4000),
        })
        if (!response.ok) return
        const meta = await response.json() as Record<string, string | number>
        const image = new URL(String(meta.image))
        const canonical = new URL(String(meta.url))
        const locale = lang?.toLowerCase() === 'en' ? 'en' : 'es'
        image.searchParams.set('lang', locale)
        if (lang) canonical.searchParams.set('lang', locale)
        return [
          ...Object.entries({
            'og:type': 'website',
            'og:title': meta.title,
            'og:description': meta.description,
            'og:url': canonical.href,
            'og:image': image.href,
            'og:image:width': meta.width,
            'og:image:height': meta.height,
          }).map(([property, content]) => ({ tag: 'meta', attrs: { property, content: String(content) } })),
          { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        ]
      } catch {
        // A temporary API failure should not prevent Vite from loading the app.
        return
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), shareMetadata()],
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
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
})
