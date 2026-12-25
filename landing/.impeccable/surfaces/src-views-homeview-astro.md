---
version: 1
slug: "src-views-homeview-astro"
primary_target: "src/views/HomeView.astro"
related_targets: ["src/components"]
---

# Homepage (all languages)

Scope: `src/views/HomeView.astro` and its sections, rendered at `/` and `/<lang>`. Visitor mode: Persuade.
Audience and action: creators (Hinglish and English on `/`; English-caption creators on other languages) decide to sign up free and upload a clip. Proof: the user's finished captioned reels (coming; `src/data/showcase.ts`). No testimonials, counts or before/after exist.
Constraints: brand kit fixed (PRODUCT.md); i18n dictionaries and hreflang untouched in behavior.

## Direction contract

THESIS: The page reads like the product works: every headline is a caption being spoken, words lighting one at a time as you scroll, spoken words staying bright, upcoming ones waiting dim. It refuses the centred-headline-over-cards SaaS hero.

OWN-WORLD: Ink #0E1116 ground, graphite reel frames, oversized Plus Jakarta 800 type at poster scale with dim graphite upcoming words (#3a3f4a), one yellow #FFD23F lit word, blue #3B6CF6 only on the primary action. Captions inside real 9:16 reels.

STORY: In one screen the visitor sees a caption being "spoken" by the page and a real captioned reel; scrolling plays the headline, then shows real exports, how it works, styles, pricing; every path ends at sign up free.

FIRST VIEWPORT: Left two-thirds: the headline at up to 96px (fluid), wrapping to three or four lines by language (the English line is seven words, which sets in three at 96px; no forced breaks), first word lit, rest dim; under it subcopy, the language note where one exists, then the blue "upload" button with a one-line reassurance. Right third: one docked 9:16 reel, playing captions. Nav above, compact.

FORM: Scroll-lit headlines, my rank 3 of 7, dealt by the roll. seed: 37c3dd063c1a51b0 (surface round). Signature interaction: the hero H1 auto-plays (lit word loops on its own; user asked for this over scroll-driven, 30 Nov 2026); every section H2 and the final CTA light word by word with scroll. Hero demo reel cycles Desi Hinglish phrases on the English site.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
