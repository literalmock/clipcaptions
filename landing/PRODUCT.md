# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Creators who post short vertical video**: YouTubers (Shorts and long-form clips), Instagram Reels and TikTok creators. Two groups, served equally on the English site:
  - Indian creators who speak **Hinglish** (Hindi and English mixed in one sentence) and want captions in Roman script.
  - Creators who speak **English** and want styled, word-by-word captions.
- Job: turn a finished clip into a captioned, ready-to-post video quickly, without editing software or caption skills.
- Secondary: social media agencies and brands captioning many client reels (named in use cases; not a separate product).

## Product Purpose

ClipCaptions transcribes a short video and renders animated, word-by-word captions in a chosen style, edited and exported from the browser. Success: a visitor uploads a clip, gets readable styled captions in minutes, and exports an MP4 they post.

## Positioning

- Hinglish done right: mixed Hindi-English speech transcribed into one consistent Roman script, which generic caption tools get wrong.
- Styled captions in the browser: creator-grade caption styles (karaoke highlight, word boxes, bold uppercase, serif, neon) without plugins or an editing app. Reference for the expected caption quality: kalakar.io's styled captions (quality bar only, not a design to copy).
- Non-English sites (es, ja, fr, de, pt, ko, it) market **English** styled captions only and never mention Hinglish.

## Operating Context

- Marketing site: `clipcaptions.video` (Astro, static, `landing/`). App: `app.clipcaptions.video`. API: separate host.
- Visitors arrive from search and social links, mostly on phones.
- Signup is open; Free plan is live. Editor (₹50/mo, was ₹499) and Creator (₹100/mo, was ₹999) are "coming soon".

## Capabilities and Constraints

- Transcription: Hinglish (Roman script output) and English only. No other spoken languages yet.
- Exports: MP4 with burned-in captions, or SRT. No watermark on any plan.
- Uploads: MP4, MOV, MKV, WebM up to 250 MB. Video length: 5 min (Free, Editor), 10 min (Creator).
- Free plan: 5 minutes of transcription (lifetime), every template, 5 GB storage.
- Caption templates in the editor: Classic, Viral, Hormozi, Boxed, Editorial, Neon (also Glow, Minimal, Ali Abdaal).
- Site is translated into 8 languages via `src/i18n/<lang>.ts`; hreflang and per-language canonicals must stay intact.

## Brand Commitments

- Name: ClipCaptions (one word).
- Brand kit (binding): ink #0E1116, graphite #1F242D, surface #161A21, paper #F6F5F1, yellow #FFD23F, blue #3B6CF6, Plus Jakarta Sans. Logo: dark tile with two caption lines, the spoken word lit yellow.
- Signature: **one word lit up in yellow**. Yellow highlights; blue acts. No gradients or glows on elements and no extra accent colours; the only gradient is a soft Action Blue background light that flows down the page behind sections (user decision, 2 Dec 2026). The page is dark throughout; no light bands.
- Voice: short, direct, confident, creator-friendly. No em dashes or hyphens as sentence punctuation.
- Legal identity: not yet registered. Operator is "ClipCaptions, India"; contact hello@clipcaptions.video. No company name or street address until registration.

## Evidence on Hand

- Coming from the user: **finished captioned reels** (exported MP4s, vertical 9:16) showing different caption styles. Not yet in the repo.
- Not available, must not be fabricated: before/after pairs, testimonials or quotes, user counts, client logos, ratings, press, accuracy percentages.

## Product Principles

1. Show the captions, not claims: the product is visual, so real exports carry the argument.
2. Honest about language: say exactly which spoken languages work.
3. Fast to value: every page path leads to signing up free and uploading a clip.
4. One idea, everywhere: the lit word is the brand's single visual move.

## Accessibility & Inclusion

- WCAG AA contrast; respect `prefers-reduced-motion`; captions and media need text alternatives.
