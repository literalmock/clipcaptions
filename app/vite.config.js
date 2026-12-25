import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const engineDir = path.resolve(here, '../packages/caption-engine')
const fontsDir = path.join(engineDir, 'fonts')

// Serves the engine's font files at /fonts in dev and copies them into
// dist/fonts on build, so browser and worker rasterise the same bytes.
function captionFontsPlugin() {
  const mime = { '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2' }
  return {
    name: 'caption-fonts',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith('/fonts/')) return next()
        const file = path.join(fontsDir, path.basename(req.url.split('?')[0]))
        if (!fs.existsSync(file)) return next()
        res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream')
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        fs.createReadStream(file).pipe(res)
      })
    },
    generateBundle() {
      for (const name of fs.readdirSync(fontsDir)) {
        this.emitFile({ type: 'asset', fileName: `fonts/${name}`, source: fs.readFileSync(path.join(fontsDir, name)) })
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), captionFontsPlugin()],
  resolve: {
    alias: { '@caption-engine': path.join(engineDir, 'src/index.js') },
  },
  server: {
    port: 5173,
    fs: { allow: [here, engineDir] },
  },
})
