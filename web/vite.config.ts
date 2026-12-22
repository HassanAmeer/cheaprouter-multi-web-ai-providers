import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const appVersion = (() => {
  try {
    return fs.readFileSync(path.resolve(__dirname, '../VERSION'), 'utf-8').trim()
  } catch {
    return ''
  }
})()

const apiTarget = process.env.VITE_API_TARGET || 'http://localhost:20131'

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [svelte(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    allowedHosts: true,
    headers: { 'Cache-Control': 'no-store' },
    ...(apiTarget
      ? {
          proxy: {
            '/api': apiTarget,
            '/v1': apiTarget,
            '/panel': apiTarget,
            '/usage': apiTarget,
            '/translator': apiTarget,
            '/debug': apiTarget,
            '/admin': apiTarget,
          },
        }
      : {}),
  },
})
