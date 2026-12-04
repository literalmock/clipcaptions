# Architecture

Date: 2026-09-15. Branch: `feat/caption-engine`.

## System map

Four deployables and one shared package.

```text
app/       React + Vite editor and dashboard      (Vercel)
server/    Express API, auth, video CRUD, queues  (Render/Fly)
worker/    BullMQ consumer, ffmpeg, transcription (Render/Fly)
landing/   Astro marketing site                   (Vercel)

packages/caption-engine/   imported by app, server and worker
```

MongoDB Atlas stores users and videos. Redis (Upstash) backs the BullMQ queue
`video-processing` and caches video status. Cloudflare R2 holds originals,
preview mp4s and cached audio; Cloudinary receives the rendered output.

Two flows run through the queue, both as jobs on `video-processing`:

**Upload to captions** (`process-video`). The app uploads to R2 or Cloudinary,
the server writes a `Video` and enqueues. The worker downloads, makes a preview
mp4, extracts audio, transcribes through a provider (Sarvam, Groq, OpenAI or
the Hinglish pipeline), then calls `groupWords` from the engine to turn word
timestamps into caption blocks. Blocks land in `captionsJson`.

**Edit to export** (`render-subtitles`). The editor saves `captionsJson` plus
the project-wide `captionStyle`, then asks for a render. The worker replays the
same engine over node-canvas, pipes raw BGRA frames into one ffmpeg process and
uploads the result.

The engine is what makes those two flows agree. It owns caption grouping, style
resolution, layout, placement, animation and drawing, and has no dependencies,
no DOM and no Node built-ins, so the same files run in the browser and in the
worker. Everything below explains why it exists and how it is built.

| Concern | Module |
|---------|--------|
| Word timestamps to caption blocks and line breaks | `grouping.js` |
| Caption edits that keep words, timing and ids consistent, and loading a stored project (`fromStored`) | `captionDocument.js` |
| Template catalogue | `templates.js` |
| Flat overrides merged into a resolved style | `style.js` |
| Safe zones and anchors per aspect ratio | `placement.js` |
| Animation primitives and named presets | `animation.js`, `easing.js` |
| Measuring and line boxes in caption units | `layout.js`, `units.js` |
| Drawing one frame at time t | `renderer.js` |
| The font set shared by both platforms | `fonts.js`, `fonts/` |

## Problem

Browser preview and exported video did not match. Root causes found in the audit:

| # | Cause | Where |
|---|-------|-------|
| 1 | Renderer copied into `app/src/renderer` and `worker/src/renderer`. Identical today, guaranteed to drift. | both |
| 2 | Pixel constants (`padding: 14`, `borderRadius: 12`, `shadowBlur: 16`) applied at preview scale (~400px tall) and at export scale (1080px). The Ali Abdaal box looked different because the same 12px radius is 3% of a preview and 1% of an export. | `templateDescriptors.js` |
| 3 | Renderer kept mutable state (`_wordChangeT`, `_splashCache`) so the image at time t depended on which frames were drawn before it. Seeking backwards left revealed words on screen. | `CanvasCaptionRenderer.js` |
| 4 | Browser loaded Google Fonts at every weight; worker registered a variable TTF as "normal" and "bold" so weight 600 rendered as 400. User-selectable fonts (Arial, Georgia...) were never registered in the worker. | fonts |
| 5 | `ctx.letterSpacing` exists in Chrome, not in node-canvas. | letter spacing |
| 6 | Line wrapping used measured pixel widths. Skia and cairo measure slightly differently, so a line could wrap in one and not the other. | `computeLines` |
| 7 | Transitions tab wrote `caption.effect`, which only the dead ASS path read. The canvas renderer ignored it. | fake feature |
| 8 | Preview drew the *selected* caption, not the caption at the playhead, so captions showed during gaps. | `VideoEditor.jsx` |
| 9 | Caption grouping duplicated three times (worker, server regroup, app rechunk) with diverging rules. | grouping |
| 10 | Export wrote one PNG per frame at 30 fps to disk, then two ffmpeg passes. ~30 ms per frame of pure PNG encoding. | `burnSubtitlesCanvas.js` |

## Decisions

One package, `packages/caption-engine`, plain ESM with zero dependencies, imported by the app (Vite alias `@caption-engine`), the worker, and the server. It owns everything from word timestamps to pixels.

**Reference coordinate space.** All layout happens in caption units (cu): 1000 cu equals the video height, width is `1000 * aspect`. Every template constant (font size, padding, radius, stroke, shadow) is in cu. The renderer scales once per frame by `height / 1000`. A 12 cu radius is the same fraction of the frame in a 400px preview and a 1080p export. Shadows are converted to device pixels explicitly because canvas shadow parameters ignore the transform.

**Pure frame function.** `renderFrame(ctx, scene, t, viewport)` draws the state at video time `t` from `scene = { captions, style }`. No instance state affects output. The only cache is a layout memo keyed by inputs, which is a pure optimisation. Seeking to the same `t` twice produces byte-identical pixels (tested with node-canvas).

**Line breaks are data, not measurements.** Breaks come from, in order: `caption.manualBreaks`, the template's `wordsPerLine`, or a balanced split by character count into at most `maxLines` lines. None of these use pixel widths, so Skia/cairo measurement differences cannot flip a wrap. Fitting the widest line inside `maxWidth` is done by a continuous font-size shrink, where a 0.5% measurement difference yields a 0.5% size difference instead of a different layout.

**Same font bytes everywhere.** `packages/caption-engine/fonts` holds static per-weight files. The app serves them through a small Vite plugin and loads them with the FontFace API before drawing; the worker registers the same files with node-canvas. System fonts are gone from the picker because they cannot be guaranteed on the render host.

**Letter spacing drawn by hand.** When spacing is non-zero the renderer draws glyph by glyph on both platforms, never via `ctx.letterSpacing`.

**Animations are functions of time.** `animation.js` maps `(preset, phase, progress)` to a transform `{ alpha, scale, dx, dy, blur, rotate }`. Line animations run on `[caption.start, caption.end]`, word animations on the word's own `[start, end]` from the transcript, character animations subdivide the word's interval. Blur is emulated with offset passes because node-canvas has no `ctx.filter`. Springs use the closed-form damped oscillator, so there is no integration state.

**Export streams raw frames.** The worker renders each frame with node-canvas and writes the premultiplied BGRA buffer to ffmpeg's stdin. One ffmpeg process decodes the source, overlays with `alpha=premultiplied`, and encodes. Frames with no visible caption reuse one zeroed buffer. No PNGs, no intermediate `.mov`, no temp directory of frames. The overlay frame rate matches the source (capped at 60).

**Global caption style.** `Video.captionStyle` holds the template id plus flat overrides. Captions may carry a `style` override object (position, per-caption tweaks). `resolveStyle(global, captionOverride)` produces the fully-resolved style the renderer reads. Old `captionsJson` where every caption carried a full `style` still resolves because the per-caption override path is the same merge.

**One clock.** A small playback store wraps the `<video>` element. Per-frame consumers (overlay canvas, timeline playhead) subscribe to the rAF loop and touch the DOM directly. React state only changes on discrete events (active caption id, active word index, coarse time for the readout).

## Alternatives considered

The task suggested `/arena` for the rendering architecture. The comparison was done inline because each alternative has a concrete disqualifier:

| Approach | Verdict |
|----------|---------|
| ASS subtitles via libass in ffmpeg | Cannot express per-word entry timing from transcript timestamps beyond `\k` karaoke, no rounded boxes, no glow, no spring easing. Kept only as SRT fallback when a video has no `captionsJson`. |
| SVG/DOM preview + headless Chromium in the worker | Pixel-exact by definition but adds a 300 MB browser to the render host, ~10x slower per frame, and a new failure surface. Rejected for cost. |
| Pre-rendered per-caption alpha clips composited by ffmpeg | Same per-frame rendering cost as streaming, plus disk churn and a concat step. Streaming is strictly simpler. |
| PNG sequence + ffconcat (existing) | Sparse for gaps but 20 to 40 ms PNG encode per caption frame. A 45-minute talking-head video is ~80k caption frames. Rejected. |
| Raw BGRA pipe, one ffmpeg pass (chosen) | ~2 ms per frame on the node side; ffmpeg's x264 encode dominates and is unavoidable. Blank frames are a shared buffer write. |

## Limitations that remain

- Shadow blur is rasterised by Skia in the browser and by cairo in the worker. The blur radius matches, the falloff curve differs by a few percent. Visually equivalent, not byte-identical.
- Glyph advance widths differ by well under 1% between the two text stacks. Balanced-by-characters line breaks and continuous shrink make this invisible, but a caption's box can be a pixel wider in one of them.
- Blur animations are an approximation (multi-pass offset draw), identical on both sides, softer than a true Gaussian.
- No face or subject detection. Placement uses per-aspect safe zones.
