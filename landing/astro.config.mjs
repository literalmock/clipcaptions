// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The landing demo draws captions with the editor's own engine, so it shows
// exactly what the app exports. Its fonts are served from the engine at
// /fonts/caption/* in dev and copied into dist on build (no duplicate files).
const here = path.dirname(fileURLToPath(import.meta.url));
const engineDir = path.resolve(here, '../packages/caption-engine');
const fontsDir = path.join(engineDir, 'fonts');

/** @returns {import('vite').Plugin} */
const captionFontsDev = () => ({
  name: 'caption-fonts-dev',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/fonts/caption/')) return next();
      const file = path.join(fontsDir, path.basename(req.url.split('?')[0]));
      if (!fs.existsSync(file)) return next();
      res.setHeader('Content-Type', 'font/ttf');
      fs.createReadStream(file).pipe(res);
    });
  },
});

// Local-only preview reels: third-party clips in the gitignored .preview/
// folder, served at /_preview/* by the dev server only, so a production build
// never contains them. Listed by previewReels in src/data/showcase.ts (dev only).
const previewDir = path.join(here, '.preview');
/** @returns {import('vite').Plugin} */
const previewReelsDev = () => ({
  name: 'preview-reels-dev',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith('/_preview/')) return next();
      const file = path.join(previewDir, path.basename(req.url.split('?')[0]));
      if (!fs.existsSync(file)) return next();
      const size = fs.statSync(file).size;
      res.setHeader('Content-Type', file.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg');
      res.setHeader('Accept-Ranges', 'bytes');
      // Browsers stream video with range requests.
      const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
      if (m) {
        const start = m[1] ? +m[1] : 0, end = m[2] ? +m[2] : size - 1;
        res.statusCode = 206;
        res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
        res.setHeader('Content-Length', String(end - start + 1));
        fs.createReadStream(file, { start, end }).pipe(res);
      } else {
        res.setHeader('Content-Length', String(size));
        fs.createReadStream(file).pipe(res);
      }
    });
  },
});

/** @returns {import('astro').AstroIntegration} */
const captionFontsBuild = () => ({
  name: 'caption-fonts-build',
  hooks: {
    'astro:build:done': ({ dir }) => {
      const out = path.join(fileURLToPath(dir), 'fonts', 'caption');
      fs.mkdirSync(out, { recursive: true });
      for (const name of fs.readdirSync(fontsDir)) {
        if (name.endsWith('.ttf')) fs.copyFileSync(path.join(fontsDir, name), path.join(out, name));
      }
    },
  },
});

export default defineConfig({
  site: 'https://landing.clipcaptions.video',
  // One URL per page: /pricing, never /pricing/ (Vercel cleanUrls serves pricing.html there).
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [captionFontsBuild()],
  vite: {
    plugins: [tailwindcss(), captionFontsDev(), previewReelsDev()],
    resolve: { alias: { '@caption-engine': path.join(engineDir, 'src/index.js') } },
    server: { fs: { allow: [here, engineDir] } },
  },
});
