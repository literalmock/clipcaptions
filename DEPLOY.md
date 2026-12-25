# Deploying ClipCaptions

Four parts, deployed separately:

| Part | Folder | What it is | Domain |
|---|---|---|---|
| Landing | `landing/` | Static Astro site: home, pricing, FAQ, about, contact, legal, error pages | `landing.clipcaptions.video` today, `clipcaptions.video` after section 3 |
| App | `app/` | Vite + React dashboard and editor | `app.clipcaptions.video` |
| API | `server/` | Express API, auth (Better Auth), admin API | your API host, e.g. `api.clipcaptions.video` |
| Worker | `worker/` | BullMQ jobs: transcription and export rendering | no public URL |

## 1. Before the first deploy

- [ ] Fill the business details in `landing/src/data/site.ts` → `COMPANY`: `legalName`, `address`, `jurisdiction`.
      They appear in the privacy policy and terms. Have both pages reviewed by a lawyer.
- [ ] Add social profile URLs to `SOCIAL` in the same file (they show in the footer and in Organization data).
- [ ] Make sure the worker host has `ffprobe` on its PATH (e.g. `apt-get install ffmpeg`), or set `FFPROBE_PATH`.
      The bundled `ffprobe-static` has no binary for Linux x64 or Apple Silicon.

## 2. Environment variables

### Landing (`landing/`, build time)
| Name | Value |
|---|---|
| `PUBLIC_APP_URL` | `https://app.clipcaptions.video` |
| `PUBLIC_APP_LIVE` | `true` once the app is live. Until then sign-up buttons open an email and login links are hidden |
| `PUBLIC_API_URL` | your API origin, e.g. `https://api.clipcaptions.video` (the contact form posts here) |

### App (`app/`, build time)
| Name | Value |
|---|---|
| `VITE_API_URL` | your API origin |
| `VITE_SITE_URL` | `https://clipcaptions.video` |

### API (`server/`)
| Name | Notes |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | host decides |
| `MONGODB_URI`, `REDIS_URL` | shared with the worker |
| `BETTER_AUTH_SECRET` | long random string |
| `BETTER_AUTH_URL` | the API origin |
| `CLIENT_URL` | comma separated, **must include** `https://app.clipcaptions.video,https://clipcaptions.video` (app sign-in and the landing contact form) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | add `https://<api>/api/auth/callback/google` as a redirect URI in Google Cloud |
| `SARVAM_API_KEY`, `GROQ_API_KEY`, `OPENAI_API_KEY`, `DEFAULT_TRANSCRIBER`, `DEFAULT_RETRANSCRIBER` | transcription |
| `CLOUDINARY_*`, `R2_*` | storage |
| ~~`ADMIN_SECRET`~~ | no longer used, delete it |

### Worker (`worker/`)
`MONGODB_URI`, `REDIS_URL`, `SARVAM_API_KEY`, `GROQ_API_KEY`, `GROQ_MODEL`, `OPENAI_API_KEY`, `OPENAI_MODEL`,
`DEFAULT_TRANSCRIBER`, `CLOUDINARY_*`, `R2_*`, optional `FFPROBE_PATH`.

## 3. Order of the domain move (landing to the root domain)

1. Deploy the API and worker with the env above. Check `GET /health`.
2. Deploy the app and attach `app.clipcaptions.video`. Sign in to check auth works.
3. Deploy the landing and attach `clipcaptions.video`, `www.clipcaptions.video` and `landing.clipcaptions.video`.
   In the same change, set `PUBLIC_APP_LIVE=true`, switch the site URL back to `https://clipcaptions.video` (`SITE` in
   `landing/src/data/site.ts`, `site` in `landing/astro.config.mjs`, `landing/public/robots.txt`, the privacy FAQ in `landing/src/i18n/`),
   and restore the 301s in `landing/vercel.json`: www and landing to the root, and old app paths to the app
   (`git show 45df828:landing/vercel.json`).
   Do not attach these domains before step 2 is live, or old links will land on a missing app.
4. Make yourself admin: `cd server && node scripts/admin.js make-admin you@example.com` with the production env.

## 4. After deploy

- [ ] `https://clipcaptions.video/robots.txt` and `/sitemap.xml` load.
- [ ] Submit the sitemap in Google Search Console.
- [ ] Send a test message from `/contact` and see it in Admin → Feedback.
- [ ] An unknown URL on both sites shows the 404 page.
- [ ] Sign up a fresh account, upload a short video, export it, then check Admin → Events shows upload, transcribe and export.

## What is where

- SEO: `landing/src/layouts/BaseLayout.astro` (meta tags, JSON-LD), `landing/src/data/` (site facts, FAQ, schema), `landing/public/robots.txt`, `landing/src/pages/sitemap.xml.ts`.
- Keyword pages: `keywordPages` in `landing/src/data/site.ts`. Set `ready: true` once a page has real copy; it then leaves noindex and joins the sitemap.
- Plans and limits: `server/src/config/plans.js` (the landing copy in `landing/src/data/site.ts` describes the same numbers).
