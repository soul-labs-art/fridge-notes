import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const apiProxy = process.env.VITE_API_PROXY ?? 'http://localhost:8000'

export default defineConfig({
  plugins: [react()],
  css: {
    // 98.css ships `@media (not(hover))`, which lightningcss rejects. errorRecovery keeps the invalid rule and only
    // warns about it instead of failing the build; browsers ignore a media query they cannot parse.
    lightningcss: { errorRecovery: true },
  },
  server: {
    host: true,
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
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
})
