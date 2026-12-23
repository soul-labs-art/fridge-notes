import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const apiProxy = process.env.VITE_API_PROXY ?? 'http://localhost:8000'

export default defineConfig({
  plugins: [react()],
  css: {
    // 98.css ships `@media (not(hover))`, which lightningcss rejects; drop that one rule instead of failing the build.
    lightningcss: { errorRecovery: true },
  },
  server: {
    host: true,
    port: 5173,
    // Bind mounts from Windows/macOS hosts do not emit file events inside Docker.
    watch: { usePolling: process.env.VITE_USE_POLLING === 'true' },
    proxy: {
      '/api': { target: apiProxy, changeOrigin: true },
      '/ws': { target: apiProxy, ws: true },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
})
