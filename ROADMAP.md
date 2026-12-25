# Roadmap: coming soon

Working list of upcoming features. Each item has a short **landing copy** line so it
can go straight into a "Coming soon" section on the landing page later.

Status: `[ ]` not started · `[~]` in progress / built behind a flag · `[x]` shipped

---

## 1. Export to your editor (alpha channel)

Render captions on a transparent background so editors can drop them on top of
their own timeline, instead of burning them into the video.

- [ ] Transparent caption export
  - Formats: ProRes 4444 `.mov` (Premiere, Final Cut, DaVinci), WebM VP9 with alpha
    (web, CapCut), PNG sequence (anything)
  - Same renderer as the burned-in export, just no video layer
- [ ] Editor presets with one-click export
  - Adobe Premiere Pro
  - DaVinci Resolve
  - Final Cut Pro
  - Adobe After Effects
  - CapCut
- [ ] Editable caption files: VTT (SRT already ships), plus FCPXML / Premiere XML so captions
  arrive as text layers the editor can still change

**Landing copy:** "Captions on a transparent layer. Drop them into Premiere Pro,
DaVinci Resolve, Final Cut or CapCut and keep editing."

**Landing visual:** row of editor logos (Premiere Pro, DaVinci Resolve, Final Cut
Pro, After Effects, CapCut) with a "Soon" badge. Use each company's official
press-kit logo and follow its brand guidelines; don't redraw them.

## 2. More creator-style templates

Already shipped: Hormozi, Ali Abdaal, Iman Gadzhi.

- [ ] MrBeast style: huge bold words, bright colour pops, one or two words at a time
- [ ] Dhruv Rathee style: clean explainer captions for Hindi / Hinglish
- [ ] Raj Shamani / Ankur Warikoo style: podcast-clip captions with keyword highlights

**Landing copy:** "Caption styles inspired by the creators you watch. New ones every month."

> Name templates as "inspired by" styles. Before putting a real creator's name or
> face on the landing page, check that we're allowed to (or use descriptive names
> like "Podcast Punch" with the inspiration in small print).

## 3. Smarter captions (AI)

- [~] AI caption splitting: breaks lines where a person would pause, not at a fixed
  word count. Built, off by default (`CAPTION_SPLITTER=ai` to turn on).
- [~] Hinglish spelling fixes ("binkul" → "bilkul", "zaruvat" → "zaroorat") with
  word timings kept. Built with the AI splitter.
- [~] Auto emphasis: highlights the key word in a caption. Built with the AI splitter.

**Landing copy:** "Captions that break like a human editor would, with Hinglish
spelled the way you actually write it."

## 4. More languages

Sarvam already supports these, so it's mostly UI and testing.

- [ ] Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Odia

**Landing copy:** "Hindi, Hinglish, English, and 9 more Indian languages."

## 5. Workflow

- [ ] Folders / projects to group videos
- [ ] Batch upload: caption several videos with one template in one go
- [ ] Brand kit: save your fonts, colours and template as your default

**Landing copy:** "Set your style once. Caption every video the same way."

---

## Landing page section idea

"Coming soon" block after Features:

- One card per group above (icon, title, one-line copy, "Soon" badge)
- Editor logos animate in one by one on the export card
- Creator template card shows a looping preview of each style
- "Get notified" button reusing the EarlyAccess form
- [x] On the landing page: `landing/src/components/Roadmap.astro` (English site only, copy in `src/i18n/en.ts` → `roadmap`)
