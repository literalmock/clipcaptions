# Creator caption templates

## Status (2026-12-01)

| Step | State |
|---|---|
| Template-driven grouping | done |
| Reference diff harness (`tools/compare.js`) | done |
| Iman Gadzhi (`imanGadzhi`) | done: 0.968 within-1px over 6 frames, see `references/imanGadzhi/README.md` |
| Palette cycling + auto-emphasis | next |
| MrBeast | after that |
| Weight crossfade, `imanClassic` | later |
| Template gallery UI | later |

Date: 2026-12-01. Branch: `feat/caption-engine`.

Goal: templates that reproduce a creator's caption style closely enough that a
viewer can't tell ours from theirs. Ali Abdaal already exists (`aliAbdaal`).
Next: Iman Gadzhi and MrBeast, then more over time.

## What "100% replication" actually takes

A caption style is six things, and each has to match separately:

| Layer | What to match | Where it lives in the engine |
|---|---|---|
| Typeface | family, weight, case, tracking, line height | `templates.js` `font`, `fonts.js` |
| Paint | fill, stroke, shadow, box, glow | `color`, `stroke`, `shadow`, `box` |
| Size & place | font size and anchor as a fraction of frame height | `font.size` (cu), `position` |
| Grouping | words per caption, line breaks, max duration | `grouping.js` (**not template-aware yet**) |
| Highlight | how the spoken word differs (color, weight, scale, box) | `highlight` |
| Motion | entry/exit/active animation, duration, easing curve | `animation`, `animation.js`, `easing.js` |

Most "X style" presets on other tools get the typeface and paint right and
approximate the rest. Grouping and motion timing are what make a style feel
right, so they need measuring, not guessing.

Blog write-ups are unreliable ground truth. Vendor posts disagree with each
other (MrBeast: Komika Axis vs CCSignLanguage) and with current footage (Iman:
posts say lowercase light-to-bold; the current clip on kalakar.io shows
uppercase "IN YOUR 20S"). Creators also change style over time, so every
template must name the era it copies.

## Method: measure from reference frames, verify by diffing

Units make this easy. The engine lays out in caption units where 1000 cu = frame
height, so a measurement taken as "fraction of height" from any reference video
maps straight into a template value.

1. **Reference pack per creator.** 5 to 10 recent shorts (same era), kept
   locally under `packages/caption-engine/references/<creator>/` and gitignored
   (their footage is not ours to commit or redistribute). Record URL and date in
   a committed `references/<creator>/README.md`.
2. **Frame extraction.** `yt-dlp` the clip, `ffmpeg -vf fps=60` around caption
   changes. 60 fps so a 0.1 s pop is 6 frames you can measure.
3. **Measure**, per creator, into a committed `references/<creator>/spec.json`:
   - font: identify with WhatTheFont / Font Matcherator on a crisp frame, confirm
     by overlaying our render; weight by stem thickness against candidates
   - cap height and baseline y as fractions of frame height → `font.size`, `position.y`
   - fill, stroke and shadow colors by pixel sampling; stroke width in cu
   - words per caption and chars per line across ~50 captions → grouping rules
   - animation: per-frame scale/offset/alpha of one word through its entry →
     duration and easing (fit to `easeOutBack`, spring, etc.)
4. **Reference diff harness** (new, builds on `test/contact-sheet.js`):
   render our template at the same timestamps with the same words and timing,
   and output side-by-side + onion-skin overlay + a caption-region SSIM score.
   Iterate on the template until the overlay lines up. Keep the rendered
   frames as golden snapshots so later engine changes can't drift a template.
5. **Sign-off** by eye on a full clip: same audio, their captions vs ours.

This turns "does it look like Iman?" into a number and a picture, and makes
template #20 the same work as template #2.

## Per-creator notes (to be confirmed by measurement)

### Iman Gadzhi (current era, from the kalakar.io preview)

- Uppercase, white, geometric sans: Montserrat ExtraBold/Bold is the likely
  match (vendor guides agree on Montserrat).
- Small: roughly 2.5% of frame height cap height, so ~32 to 36 cu font size.
- Mid-frame, around y ≈ 0.43, not lower third.
- No stroke, soft dark shadow, no box.
- 1 to 3 words per caption, one line.
- Older era: lowercase with each word going light to bold as it's spoken.
  Could ship as a second variant (`imanClassic`).

Engine gaps: weight changes snap; the light-to-bold variant needs a crossfade
between two static weights (draw both, alpha by progress), since we ship
static font files, not variable fonts.

### MrBeast

- Komika Axis per most sources (one says CCSignLanguage). Confirm on frames.
- Uppercase, white fill, thick black stroke, drop shadow.
- Keyword words in bright colors (green, yellow, red), rotating.
- 1 to 3 words per caption, punchy pop/bounce entry with overshoot.

Engine gaps:
- Font licensing: Komika Axis licensing is reported inconsistently (personal
  use vs free commercial). Buy or verify a commercial license before shipping,
  or pick a licensed lookalike.
- Color per keyword: emphasis is manual per word today. Needs a template
  palette that cycles across emphasized words, and auto-emphasis (pick 1
  keyword per caption, either by heuristic or an LLM pass after transcription).

### Ali Abdaal (exists)

Run it through the same harness to confirm. Vendor description: word-by-word,
each word fades to black once said, which matches our `progressive` mode.

## Engine work, in order

1. **Template-driven grouping.** Add `grouping: { maxWords, maxChars,
   maxDuration }` to templates. `groupWords` already takes these options; the
   worker and editor need to pass the template's values, and switching template
   in the editor needs to regroup (keeping manual edits where possible).
2. **Reference diff harness** (above). Needed before any template can be
   called a match.
3. **Iman template** + restore Montserrat.
4. **Palette cycling + auto-emphasis**, then **MrBeast template**.
5. **Weight crossfade** for progressive mode, then the `imanClassic` variant.
6. **Template gallery UI**: creator avatar row + preview clip per template,
   like kalakar.io. Preview clips must be our own sample footage rendered by
   our engine, not the creator's videos.

## Naming and likeness

Caption styles (fonts, colors, timing) aren't protected, and competitors
(Submagic, Kalakar, SendShort) all ship creator-named presets. Names and faces
are different: using a real person's name, photo or a trademark (MrBeast is a
registered mark) to sell a feature carries right-of-publicity and trademark
risk. Lower-risk options: short first-name labels like Submagic's "Beast" and
"Iman", "inspired by" wording, and no creator photos or footage without
permission. Worth a quick legal check before the gallery ships with avatars.

## Bundled fonts

Every face `fonts.js` lists is in `packages/caption-engine/fonts/`, and the
browser and the worker both load that folder, so a template can use any of
them. Fonts added for premium templates ship with their licence file next to
them, added only after the licence (OFL or Apache 2.0) is confirmed:

| Family | Licence | Licence file | Used by |
|---|---|---|---|
| Luckiest Guy | Apache 2.0 (google/fonts `apache/luckiestguy`) | `LuckiestGuy-LICENSE.txt` | `slab` |
| Lilita One | OFL 1.1 (google/fonts `ofl/lilitaone`) | `LilitaOne-OFL.txt` | `ledge` |
| IBM Plex Mono | OFL 1.1 (google/fonts `ofl/ibmplexmono`) | `IBMPlexMono-OFL.txt` | `typecast` |
| Instrument Serif | OFL 1.1 (google/fonts `ofl/instrumentserif`) | `InstrumentSerif-OFL.txt` | `headline` |

## Sources

- https://submagic.co/blog/how-to-make-captions-like-iman-gadzhi
- https://sendshort.ai/guides/captions-iman-gadzhi
- https://edimakor.hitpaw.com/subtitle-tips/how-to-make-subtitles-like-iman-gadzhi.html
- https://submagic.co/blog/how-to-make-captions-like-mrbeast
- https://designbeep.com/2025/12/14/mrbeast-font/
- https://filmora.wondershare.com/ai-generation/how-to-create-mrbeast-font.html
- https://care.submagic.co/en/article/what-are-themes-and-themes-categories-1pv8wvz/
- https://www.submagic.co/blog/make-captions-like-ali-abdaal
