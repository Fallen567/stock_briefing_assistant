import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin } from 'vitest/config'

/** Files in public/ that the service worker keeps with the app shell. */
const PUBLIC_SHELL = ['offline.html', 'manifest.webmanifest', 'favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png']

/**
 * Writes dist/sw.js from sw-template.js: fills in the list of this build's files and a version made from their names
 * and the contents of the public/ shell files. A new build therefore always gets a new cache name, and the worker
 * deletes the old ones (see sw-template.js). Dev has no service worker: this runs for `vite build` only.
 */
function serviceWorker(): Plugin {
  return {
    name: 'psx-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((f) => !f.endsWith('.map')).map((f) => `/${f}`)
      const files = [...new Set(['/index.html', ...built, ...PUBLIC_SHELL.map((f) => `/${f}`)])].sort()
      const hash = createHash('sha1')
      files.forEach((f) => hash.update(f))
      PUBLIC_SHELL.forEach((f) => hash.update(readFileSync(fileURLToPath(new URL(`./public/${f}`, import.meta.url)))))
      // index.html keeps its name between builds, so its contents count too.
      hash.update(readFileSync(fileURLToPath(new URL('./index.html', import.meta.url))))
      const version = hash.digest('hex').slice(0, 12)
      const template = readFileSync(fileURLToPath(new URL('./sw-template.js', import.meta.url)), 'utf8')
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template.replaceAll('__VERSION__', version).replaceAll('__PRECACHE__', JSON.stringify(files)),
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { port: 5173, strictPort: true }, // the backend's CORS allows exactly this origin
  // Libraries in their own files (cached between app updates); the chart library loads with the Portfolio page only.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[/\\](react|react-dom|react-router|react-router-dom|scheduler)[/\\]/ },
            { name: 'motion', test: /node_modules[/\\](motion|motion-dom|motion-utils|framer-motion)[/\\]/ },
            { name: 'charts', test: /node_modules[/\\]d3-/ },
            // Hand tracking is only fetched when camera gestures are switched on (a dynamic import): keep it out of vendor.
            { name: 'mediapipe', test: /node_modules[/\\]@mediapipe[/\\]/ },
            // The animated ASCII scenes load only with the Expressive art style (dynamic imports): keep them out of vendor too.
            { name: 'ascii-magic', test: /node_modules[/\\]ascii-magic-art[/\\]/ },
            { name: 'gsap', test: /node_modules[/\\]gsap[/\\]/ },
            { name: 'three-core', test: /node_modules[/\\]three[/\\]build[/\\]three\.core\.js/ },
            { name: 'three', test: /node_modules[/\\]three[/\\]/ },
            { name: 'echarts', test: /node_modules[/\\]echarts[/\\]/ },
            { name: 'zrender', test: /node_modules[/\\]zrender[/\\]/ },
            { name: 'vendor', test: /node_modules/ },
          ],
        },
      },
    },
  },
  test: { env: { VITE_PORTFOLIO_STORAGE: 'server' }, environment: 'jsdom', setupFiles: './src/test/setup.ts', include: ['src/**/*.test.{ts,tsx}'] },
})
