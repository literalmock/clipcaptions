---
name: ClipCaptions
description: Styled, word-by-word captions for short vertical video, made in the browser.
colors:
  caption-yellow: "#FFD23F"
  action-blue: "#3B6CF6"
  action-blue-hover: "#4D7BFF"
  ink: "#0E1116"
  graphite: "#1F242D"
  paper: "#F6F5F1"
  text: "#FFFFFF"
  text-muted: "rgba(255, 255, 255, 0.68)"
  hairline: "rgba(255, 255, 255, 0.08)"
  lit-dim: "rgba(255, 255, 255, 0.4)"
  lit-dim-paper: "rgba(14, 17, 22, 0.5)"
  checker-base: "#1A1E26"
  checker-square: "#262B35"
typography:
  display:
    fontFamily: "Plus Jakarta Sans, system-ui, -apple-system, Segoe UI, Hiragino Sans, Yu Gothic, Apple SD Gothic Neo, Malgun Gothic, Noto Sans JP, Noto Sans KR, sans-serif"
    fontSize: "clamp(48px, 6.6vw, 96px)"
    fontWeight: 800
    lineHeight: 1.02
    letterSpacing: "-0.04em"
  headline-lg:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "56px"
    fontWeight: 800
    lineHeight: 1.08
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "44px"
    fontWeight: 800
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  title-lg:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "clamp(24px, 2.4vw, 32px)"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "18px"
    fontWeight: 500
    lineHeight: 1.6
  body-sm:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 500
    lineHeight: 1.65
  label:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 700
    lineHeight: 1.5
  button:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    letterSpacing: "-0.005em"
rounded:
  sm: "8px"
  md: "12px"
  lg: "20px"
  pill: "999px"
  icon: "24%"
spacing:
  gutter: "24px"
  head-gap: "56px"
  section-y: "120px"
  section-y-mobile: "72px"
  wrap: "1200px"
components:
  button-primary:
    backgroundColor: "{colors.action-blue}"
    textColor: "{colors.text}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 22px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.action-blue-hover}"
  button-primary-lg:
    backgroundColor: "{colors.action-blue}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "0 28px"
    height: "52px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    padding: "0 22px"
    height: "44px"
  lit-word:
    backgroundColor: "{colors.caption-yellow}"
    textColor: "{colors.ink}"
    padding: "0 0.06em"
  reel-frame:
    backgroundColor: "{colors.graphite}"
    rounded: "{rounded.lg}"
  pricing-card:
    backgroundColor: "{colors.graphite}"
    textColor: "{colors.text}"
    rounded: "{rounded.lg}"
    padding: "32px"
  status-chip:
    backgroundColor: "rgba(255, 255, 255, 0.1)"
    textColor: "{colors.text}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  status-chip-testing:
    backgroundColor: "{colors.text}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "4px 10px"
  tag-outline:
    textColor: "{colors.text}"
    rounded: "{rounded.pill}"
    padding: "5px 12px"
  alpha-frame:
    backgroundColor: "{colors.checker-base}"
    rounded: "{rounded.lg}"
  nav-link:
    textColor: "{colors.text-muted}"
    rounded: "{rounded.sm}"
    padding: "0 14px"
    height: "44px"
---

# Design System: ClipCaptions

## Overview

**Creative North Star: "The Page Speaks Its Captions"**

The site behaves like the product. Every heading is a caption being spoken: as it scrolls into view its words light one at a time, spoken words stay bright, upcoming words wait dim, and the word being said wears the yellow mark. The finished state of every heading is the brand's single move from the logo: everything read, one word lit.

The world is a dark editing room. An ink ground, graphite 9:16 reel frames, oversized Plus Jakarta Sans 800 at poster scale, and almost nothing else. Structure comes from type and 1px hairlines, not from boxes; the only cards are pricing plans. Yellow highlights, blue acts, and neither colour is spent anywhere else. There is no light band: the Features claims sit on a lifted dark panel, one surface step up from the ink, the way Linear separates sections by lift rather than by colour.

Real product output carries the argument: real exported reels in real 9:16 frames, and caption-style previews that copy the editor's own templates. Nothing is drawn to stand in for a person or a video.

**Key Characteristics:**
- Scroll-lit karaoke headings on the hero, every section H2, and the final CTA heading.
- Ink ground, graphite frames, one lifted surface panel (Features); no light bands.
- One yellow lit word per heading; one blue primary action per decision.
- Lists set as type under hairlines; cards for pricing plans only.
- 9:16 reel frames with real video, muted in view, one unmuted at a time.

## Colors

A near-black ink world with two functional accents, each with exactly one job.

### Primary
- **Caption Yellow** (caption-yellow): the lit word. It fills the current word of a scroll-lit heading and the logo's spoken word. Functionally it also marks `::selection`, the text caret, and the focus ring (2px outline, 2px offset), and it appears inside product caption samples where the real template uses it.

### Secondary
- **Action Blue** (action-blue, hover action-blue-hover): primary actions only. The signup buttons in header, hero, pricing's starting plan and final CTA. Also the form `accent-color`.

### Neutral
- **Ink** (ink): the page ground and the text colour on yellow and on paper.
- **Graphite** (graphite): reel frames, caption-style tiles, pricing cards, the language menu and table-of-contents panel.
- **Surface** (surface, #161A21): the lifted Features panel, one step above ink, with a hairline border and a 6% white top-edge highlight. Paper (#F6F5F1) is kept in the kit but no section uses it.
- **White** (text): headings and primary text on ink.
- **Muted White** (text-muted): subcopy, ledes, descriptions, nav links, step numerals.
- **Hairline** (hairline): every 1px divider, card border, frame border and ghost button stroke on ink. Raised to 28% white for the popular plan and hovered style tiles.
- **Checker Base / Checker Square** (checker-base, checker-square): the two tones of the transparency checkerboard (24px tile, 12px squares) inside the roadmap's transparent-layer frame. They mean "no background here" and appear nowhere else.
- **Lit Dim** (lit-dim on ink, lit-dim-paper on paper via `--lit-dim`): upcoming words of a scroll-lit heading. Both hold at least 3:1 against their ground at heading sizes.

### Named Rules
**The One Lit Word Rule.** Yellow appears only on the lit word, the functional selection/caret/focus states, and inside product caption samples. Never on badges, icons, rules, numerals, link underlines, hover borders or static highlights.

**The Yellow Highlights, Blue Acts Rule.** Blue is reserved for the primary action, plus the background atmosphere below. No gradients or glows on elements, no third accent. Secondary actions are ghost buttons on a hairline.

**The Lift, Not Bands Rule.** Sections separate by space, hairlines and one surface step (ink to surface), never by a light band. A heading on paper, if paper ever returns, sets `--lit-dim` to the paper value so dim words keep 3:1.

## Typography

**Display Font:** Plus Jakarta Sans (self-hosted via Fontsource, weights 400/500/700/800; the latin 800 file is preloaded), with system-ui fallback
**Body Font:** Plus Jakarta Sans
**CJK Fallback:** Hiragino Sans, Hiragino Kaku Gothic ProN, Yu Gothic, Apple SD Gothic Neo, Malgun Gothic, Noto Sans JP, Noto Sans KR

**Character:** One family doing everything, from poster-scale 800 headlines with tight negative tracking to calm 500-weight body. The brand kit pins the face; the detector's overused-font flag carries a recorded exception for it.

### Hierarchy
- **Display** (800, clamp 48px to 96px, 1.02, -0.04em, max 13ch, balanced): the hero H1 only, 3 to 4 lines depending on language.
- **Headline Large** (800, 56px, 1.08, -0.035em; 36px under 768px): text-page H1 (PageShell) and the final CTA heading.
- **Headline** (800, 44px, 1.1, -0.03em, balanced; 32px under 768px): every section H2, and plan prices.
- **Title Large** (800, clamp 24px to 32px, 1.2): feature claims on the Features panel; step titles use 800 at clamp 22px to 26px.
- **Title** (700, 19px to 20px, -0.01em): list-row titles, plan names, FAQ questions (18px).
- **Body** (500, 18px, 1.6): base copy and ledes (ledes capped at 600px; hero subcopy at 54ch).
- **Body Small** (500, 16px, 1.65): descriptions under hairline rows, FAQ answers; long-form legal prose runs 17px at 1.75 within 760px.
- **Label** (700, 14px): step numerals (tabular), reassurance lines, meta. Footer column titles are 12px 700, 0.1em tracking, uppercase, muted.

### Named Rules
**The CJK Tracking Rule.** In Japanese and Korean, headings relax to -0.01em tracking; Japanese uses strict line breaking and flush highlight chunks; Korean breaks between words (`keep-all`).

**The Plain Heading Rule.** Headings stand alone. No label, kicker or eyebrow sits above a heading; the scroll-lit line is the only device a heading carries.

## Layout

A 1200px wrap with 24px gutters (16px under 400px). Sections breathe at 120px vertical padding, 72px under 768px; section heads sit 56px (48px for strips) above their content and cap at 640px to 760px wide.

The hero is a two-column grid: copy left, a docked 9:16 reel at clamp(260px, 24vw, 340px) on the right, gap clamp(40px, 6vw, 96px). The hero does not pin: the user asked for the headline to play on its own, so it loops on a timer (every word bright, the lit word moving every 450ms) while the page scrolls normally. Below 899px the grid stacks and the reel centres at min(300px, 78vw). With real exports listed it plays them as stories (see Reel Frame), controls under the frame. Without them the reel frame plays the live-caption demo: phrases one at a time, each word lit in turn (Desi Hinglish such as "ekdum jhakaas hai" and "full paisa vasool" on the English site, English lines elsewhere), on the plain graphite frame.

Content lists are type on hairlines: two- or three-column grids whose items each open with a 1px top rule (How it works, Features, Use cases, Intro points, FAQ). Horizontal reel and style strips scroll with snap, aligned to the wrap edge, and on phones always let the next tile peek in.

The roadmap (English site only, above Pricing) follows the same grammar: a lead item on a top hairline with the transparent-layer frame at clamp(220px, 22vw, 300px) left and its story right (gap clamp(40px, 6vw, 96px)), then a three-column hairline index (title, description, a fixed 104px status column right-aligned so descriptions share one left edge). Under 900px the lead stacks with the frame centred at min(280px, 72vw), and each row puts the status beside the title with the description below.

Breakpoints observed: 430 (header signup hides), 480, 600 (style strip peek), 768, 860 (nav collapses, language picker moves into the menu), 900 (hero and grids stack), 960 (pricing stacks).

**The Hairline Index Rule.** Page structure is never a grid of same-size cards. Groups of claims, steps or audiences are rows under 1px hairlines.

## Elevation & Depth

Flat by default. Depth comes from tonal steps (ink to graphite) and hairline borders. Two soft ambient shadows exist, both on objects that float above the page; the header uses a translucent ink with backdrop blur.

### Shadow Vocabulary
- **Reel lift** (`box-shadow: 0 30px 60px -20px rgba(0, 0, 0, 0.6)`): the hero's docked reel only.
- **Menu float** (`box-shadow: 0 16px 40px rgba(0, 0, 0, 0.45)`): the language picker dropdown.

### Named Rules
**The No Glow Rule.** Shadows are dark and diffuse, never coloured. No glows on buttons, text, cards or frames; no hard offset shadows.

### Atmosphere (background light)
Added 2 Dec 2026 at the user's request so the dark ground isn't flat; revised the same day so light flows down the page instead of stopping at section edges. Light belongs to the room, never to an element.
- **Light pool:** each lit section (`.has-atmos`, clipped horizontally only) holds one `.atmos` layer behind content. Its light is a fixed-size box (1800 by 1100px; 1000 by 900px under 900px) centred on a point of the section (`--atmos-x`, `--atmos-y`), so it spills into the sections above and below and fades to nothing inside its own edges. There is no hard edge anywhere.
- **Wash:** Action Blue, `closest-side` radial: 30% at the centre, 10% at 38%, gone by 62%, over a wider 8% falloff. `.atmos-soft` runs it at 60%.
- **Grid:** 1px white lines at 5.5% on a 64px grid (48px under 900px), masked to fade from the light's centre. Only on the hero and the final CTA.
- **Path down the page:** hero (grid, under the reel at 72%), how it works (soft, left), caption styles (under the tiles), Features (behind the panel's top-right corner), Hinglish (soft, left), roadmap (behind the transparent-layer frame), pricing (behind the plans), final CTA (grid, rising from below). Use cases, why captions and FAQ stay unlit so the lit ones read as places.

## Shapes

Gently rounded throughout: 8px for nav links, menu items and small hit targets; 12px for buttons and the language menu; 20px for reel frames, style tiles, pricing cards and panels. Pills (999px) for plan badges and the discount chip. The lit word uses a soft 0.14em corner, the logo tile a 24% squircle. Video and caption previews always sit in a 9:16 frame with a hairline border, clipped to its radius.

## Components

### Buttons
Solid and quiet: weight does the work, not decoration.
- **Shape:** gently curved (12px), min height 44px (52px large).
- **Primary:** Action Blue fill and border, white 15px 700 label, 0 22px padding (0 28px large, 16px label).
- **Hover / Focus:** fill lightens to the hover blue over 200ms ease-out; focus shows the 2px yellow ring.
- **Ghost:** transparent with a hairline stroke and white label; hover lifts the stroke to 20% white and adds a 4% white wash. Used for login and non-starting plans; a disabled "coming soon" ghost dims its label to 60%.
- On phones under 480px, hero and CTA buttons go full width.

### Chips
- **Plan badge:** white pill, ink 12px 700 label; "coming soon" variant at 10% white with white text. Discount chip at 8% white. Never yellow.
- **Status chip (roadmap):** the same pill vocabulary. "Coming soon" at 10% white with white text; "In testing" inverts to a white pill with ink text, so the further-along item reads brighter. Never yellow, never a third colour.
- **Outline tag:** names inside a roadmap row (upcoming creator styles): 1px stroke at 16% white, 999px radius, 13px 700 white label, no fill.

### Cards / Containers
- **Features panel:** one lifted container, not a card grid: surface fill, hairline border, 6% white inset top highlight, 20px radius, padding clamp(40px, 6vw, 80px) by clamp(24px, 6vw, 80px). The four claims inside stay type under hairlines.
- **Pricing cards:** graphite, hairline border, 20px radius, 32px padding (28px on phones), three across, stacking at 960px into a 520px column. The starting plan raises its border to 28% white. Feature ticks are drawn muted checkmarks.

### Navigation
- Fixed 68px header, ink at 80% with 16px backdrop blur; a hairline appears once scrolled. Three-zone grid: logo, centred links (15px 500, muted, white on hover or when their section is in view), then language picker, login and a compact blue signup. Under 860px links collapse into a hairline-ruled drop menu behind a 44px toggle.
- **Language picker:** a muted 13px 700 summary opening a graphite menu (12px radius, menu-float shadow) of all 8 languages, each with its own `hreflang`.

### Scroll-Lit Heading (signature)
The heading reads as a caption being spoken. Each word is its own span; upcoming words render in Lit Dim, spoken words return to the heading colour, the current word takes the yellow fill with ink text. Transitions run 180ms on `cubic-bezier(0.16, 1, 0.3, 1)`. Two modes. `auto` (the hero H1): every word bright, the yellow lit word walks the line every 450ms, looping. `enter` (section headings and the final CTA): one rAF-throttled scroll listener lights words as each heading travels from 88% to 38% of the viewport. Without JS or under reduced motion, the finished state renders (last word lit). The accessible name is the whole sentence; word spans are hidden from assistive tech. Text without spaces (Japanese) is split with Intl.Segmenter at build time, punctuation riding with the word before it; a heading that cannot be split renders plain, never as one yellow block.

### Reel Frame
A 9:16 graphite frame, 20px radius, hairline border, video covering. Only real exported reels go inside: muted autoplay while 60% in view, paused out of view, and only one reel unmuted at a time across the whole page (a `cc:sound` event mutes the rest). Until exports exist the hero frame shows the product's own animated caption on the plain frame, never a drawn subject.

**Nothing covers a caption.** Controls never sit inside the frame where captions live: sound and play buttons, style chips and titles go under the frame. The only overlay allowed is the hero's story bars along the top edge.

- **Hero story player:** with exports listed, the hero frame plays all of them back to back. Thin story bars across the top (3px, 30% white track, white fill growing with playback; click one to jump), a 180ms dip to graphite at each cut, and the next reel preloaded. Under the frame, a row with the current template's name in a chip on the left and 40px round play/pause and sound buttons on the right (sound inverts to a white fill when on and stays on across reels). It plays only while the hero is in view; under reduced motion it waits for play.
- **Real exports flow:** a centred cover-flow, not a strip. The middle reel (clamp(176px, 17vw, 240px) wide) plays with the reel-lift shadow and a stronger hairline; each step out shrinks 12% (to 62% at least) and fades, up to three each side, looping both ways. It moves on when the middle reel ends, or by clicking a side reel, swiping, the arrow keys, or the round previous / sound / next buttons centred under it. Only the template's name sits under each reel (white in the middle, muted elsewhere). Under reduced motion nothing auto-advances or animates.
- **Footage credit:** a 13px muted line under the wall credits every footage source in use, linked, with its licence (Creative Commons footage needs attribution). It renders from `footageCredits` in `src/data/showcase.ts`; keep it whenever such footage is listed.

### Live Editor Demo
A working slice of the editor (English site, after How it works). One lifted surface panel (like Features) with a centred tab bar on a hairline: quiet 15px 700 muted labels, the selected tab raised onto graphite with a 14% white hairline, never blue or yellow. Below, an editor window (ink, 12px radius, graphite chrome bar with three neutral dots and the file name, the one reel-lift-style shadow) holding a 9:16 graphite preview frame and its controls; beside it the active tab's title (Title Large), text and the single blue primary action.
- **Truth rule:** captions are drawn by the product's own engine (`@caption-engine` CaptionRenderer, the editor's renderFrame) with the engine's own font files served at `/fonts/caption/`, loaded per template on demand. Nothing in the frame is drawn by hand, and the frame never shows a fake subject.
- **Controls:** template choices are a radio group of 40px tiles (3% white fill, hairline; selected at 10% white with a 36% white stroke). Text fields are 4% white with a 12% hairline that lifts to 40% on focus. Word chips share the tile style; a highlighted word carries a 2px white underline inset. Secondary actions (Download .srt, Sign up to export) are ghost buttons.
- **Motion:** plays in a loop only while on screen; under reduced motion it starts paused on a frame mid-caption. Choosing a word pauses on that word so the change shows.
- Under 1080px the copy moves above the window; under 640px the preview stacks over its controls and tabs scroll sideways.

### Transparent-Layer Frame
The roadmap's lead visual: a 9:16 frame (20px radius, hairline border) filled with the transparency checkerboard, the editor's own sign for "no background". The hero's demo caption plays on it (Montserrat 800, black stroke, current word in a yellow box, phrases cycling every 520ms through the shared caption player). Its one moment: a graphite layer covers the checkerboard and wipes upward over 900ms (`cubic-bezier(0.16, 1, 0.3, 1)`, 250ms delay) when the frame scrolls into view, leaving the caption alone on the transparent layer. Without JS or under reduced motion the checkerboard shows directly. A 13px 700 muted file label (`captions.mov · ProRes 4444 · transparent`) sits under it.

### Editor Logo Row
Third-party editor marks set in a row beside their names: 28px monochrome logos in the text colour (Simple Icons paths, never redrawn or recoloured to brand hues), 10px gap to a 16px 700 name. Editors without a published mark are named in a muted line of text instead of drawn.

### Caption Style Tile
A 9:16 graphite tile per editor template (Viral, Hormozi, Boxed, Editorial, Neon, Classic), its sample line set in that template's own face and colours. Hover or focus plays the line word by word at 420ms. These are product samples: their template fonts and colours (including non-brand yellows, neon and text shadows) belong to the product and never leak into site chrome.

## Do's and Don'ts

### Do:
- **Do** build every section H2 and the final CTA heading with the scroll-lit heading, ending on a lit last word.
- **Do** keep dim upcoming words at 40% white on ink and 50% ink on paper so they hold 3:1.
- **Do** spend blue only on the primary action and give every page path a route to sign up free.
- **Do** set groups of claims, steps and audiences as type under 1px hairlines.
- **Do** show video only as real exports in 9:16 frames, muted in view, one unmuted at a time.
- **Do** relax tracking to -0.01em for Japanese and Korean headings and keep `keep-all` for Korean.
- **Do** carry hreflang and per-language canonicals on every page; non-English pages describe English captions only.
- **Do** keep status labels in the plan-badge pill vocabulary: 10% white for "Coming soon", a white pill with ink text for "In testing".
- **Do** set third-party logos monochrome in the text colour, at one size, from an existing published mark.

### Don't:
- **Don't** use yellow on badges, icons, rules, numerals, link underlines, hover borders or static highlights.
- **Don't** use gradients, glows or coloured shadows on elements, or a third accent colour. Background light is only the Atmosphere layer, in Action Blue and white.
- **Don't** put an eyebrow, kicker or label above a heading.
- **Don't** build page structure from grids of same-size cards; cards are for pricing plans only.
- **Don't** bring back light bands; separate sections by lift, space and hairlines.
- **Don't** draw stand-in people, phones or fake video subjects inside a reel frame.
- **Don't** let caption-template fonts or colours escape the style tiles into site chrome.
- **Don't** use the transparency checkerboard anywhere except a frame that stands for an export with no background.
