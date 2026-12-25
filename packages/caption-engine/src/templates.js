// Templates are partial styles merged over BASE_STYLE by resolveStyle().
// Every size is in caption units (1000 cu = video height). Adding a template
// is adding an entry here; the renderer has no template-specific code.

export const BASE_STYLE = {
  template: 'classic',
  font: {
    family: 'Poppins',
    weight: 700,
    italic: false,
    size: 48,
    letterSpacing: 0,
    lineHeight: 1.3,
    transform: 'none',
    align: 'center',
    underline: false,
  },
  color: '#FFFFFF',
  stroke: null,
  // One shadow { color, blur, x, y }, or a list of them drawn in order (say a
  // soft shadow, then a hard unblurred ledge over it).
  shadow: null,
  box: null,
  // Neon: { color, layers, spread } glow passes in one colour at growing
  // blur behind each word, the word's fill being the light core.
  neon: null,
  // Gradient fill for words in the base colour: { top, bottom } colours.
  gradient: null,
  // 3D depth behind each word: offset copies of the word in a darker shade.
  // { depth (cu), angle (degrees, 0 = right, 90 = down), color (null = a
  // darker shade of the word's colour) }. Off unless a template turns it on.
  extrusion: null,
  layout: {
    mode: 'stack',
    maxWidth: 0.86,
    maxLines: 2,
    wordsPerLine: 0,
    wordSpacing: 0.26,
    autoShrink: true,
    minSize: 22,
    heroSize: 140,
    contextLines: 2,
    // Stack layout: scale each line on its own to span the line width, up
    // to this many times the font size (0 = off).
    fitWidth: 0,
    // ...towards a line this many times the font size wide, capped at the
    // line width (0 = the full line width).
    fitSpan: 0,
    // Hero layout: lines of upcoming words shown faded below the hero word
    // (0 = none), the size of all context words (null = font size) and their
    // opacity (null = 0.88 for the nearest line, 0.52 further out).
    contextBelow: 0,
    contextSize: null,
    contextAlpha: null,
    // Opacity of the previous caption kept above the current one (0 off).
    previousLine: 0,
  },
  position: { preset: 'bottom', x: 0.5, y: 0.88, safeZone: 'none' },
  highlight: {
    mode: 'active',
    // glow: strength (0 = off) of a glow around the word being spoken, in
    // glowColor (null = the active colour). Under karaoke it follows the sweep.
    active: { color: null, weight: null, scale: 1, background: null, underline: false, glow: 0, glowColor: null },
    spoken: { color: null, opacity: 1, weight: null },
    upcoming: { color: null, opacity: 1, weight: null },
    transition: 0.08,
  },
  // Automatic keywords (see keywords.js): when auto is on, the words that
  // carry each caption are drawn like emphasised words, in these colours in
  // turn (empty = the emphasis colour).
  keywords: { auto: false, colors: [] },
  animation: {
    line: { in: 'fade', out: 'fade', duration: 0.16, easing: 'easeOutCubic' },
    // trail: { ghosts, spacing, alpha } fading copies behind a word while it
    // slides in (a motion blur); null = off. Word-level entries only.
    word: { in: 'none', out: 'none', duration: 0.12, easing: 'easeOutBack', level: 'word', trail: null, cursor: null, typeFade: 0, pace: 0 },
    active: { effect: 'none', amount: 0.06 },
  },
  emphasis: {
    emphasize: { color: '#a3ff12', weight: 800, glow: 0.28, scale: 1.06, italic: false },
    spotlight: { color: '#fbbf24', weight: 800, glow: 0.32, scale: 1, italic: false },
  },
  // How many words share one caption. Keys are groupWords() options
  // (maxWords, minWords, maxChars, maxDuration, maxLines, maxCharsPerLine);
  // anything left out uses GROUPING_DEFAULTS. A creator style that shows two
  // words at a time sets it here, and the worker, the regroup endpoint and the
  // editor's template switch all group by it. Read it with groupingFor().
  grouping: {},
};

export const TEMPLATES = {
  classic: {
    id: 'classic',
    name: 'Classic',
    tier: 'classic',
    tags: ['Bold', 'Shadow'],
    font: { family: 'Poppins', weight: 700, size: 48 },
    color: '#FFFFFF',
    stroke: { color: '#000000', width: 3 },
    shadow: { color: 'rgba(0,0,0,0.85)', blur: 8, x: 0, y: 3 },
    highlight: { mode: 'active', active: { color: '#FFFFFF', scale: 1.06 }, transition: 0.1 },
    animation: { line: { in: 'fade', out: 'fade', duration: 0.14 } },
  },

  viral: {
    id: 'viral',
    name: 'Viral',
    tier: 'popular',
    tags: ['Uppercase', 'Pop'],
    font: { family: 'Anton', weight: 400, size: 66, transform: 'uppercase', letterSpacing: 1, lineHeight: 1.2 },
    color: '#FFFFFF',
    stroke: { color: '#000000', width: 5 },
    shadow: { color: 'rgba(0,0,0,0.9)', blur: 10, x: 2, y: 4 },
    layout: { wordsPerLine: 2, maxLines: 3, wordSpacing: 0.3 },
    highlight: { mode: 'active', active: { color: '#FFE600', scale: 1.1 }, transition: 0.08 },
    animation: {
      line: { in: 'pop', out: 'fade', duration: 0.16, easing: 'easeOutBack' },
      word: { in: 'none', duration: 0.1 },
      active: { effect: 'pulse', amount: 0.08 },
    },
  },

  aliAbdaal: {
    id: 'aliAbdaal',
    name: 'Ali Abdaal',
    tier: 'popular',
    tags: ['Box', 'Progressive'],
    font: { family: 'Inter', weight: 600, size: 42, letterSpacing: 0, lineHeight: 1.15 },
    color: '#9ca3af',
    box: {
      color: 'rgba(255,255,255,0.92)',
      radius: 14,
      padding: { top: 14, right: 28, bottom: 14, left: 28 },
      shadow: { color: 'rgba(0,0,0,0.14)', blur: 16, x: 0, y: 3 },
    },
    layout: { maxWidth: 0.92, maxLines: 1, minSize: 25 },
    position: { preset: 'custom', x: 0.5, y: 0.85 },
    highlight: {
      mode: 'progressive',
      active: { color: '#000000', weight: 700 },
      spoken: { color: '#000000', weight: 700, opacity: 1 },
      upcoming: { color: '#9ca3af', weight: 600, opacity: 0.55 },
      transition: 0.08,
    },
    animation: { line: { in: 'scale', out: 'fade', duration: 0.15, easing: 'easeOutCubic' } },
  },

  // Fitted against references/imanGadzhi with tools/compare.js: 0.968
  // within-1px match (0.77 IoU) over 6 frames. Re-run it after any change.
  imanGadzhi: {
    id: 'imanGadzhi',
    name: 'Iman Gadzhi',
    tier: 'popular',
    tags: ['Clean', 'Centered'],
    font: { family: 'Montserrat', weight: 800, size: 23.2, transform: 'uppercase', letterSpacing: 0, lineHeight: 1.2 },
    color: '#FFFFFF',
    stroke: null,
    shadow: { color: 'rgba(0,0,0,0.3)', blur: 8, x: 0, y: 0 },
    layout: { maxWidth: 0.86, maxLines: 1, autoShrink: true },
    position: { preset: 'custom', x: 0.5, y: 0.5 },
    highlight: { mode: 'none' },
    animation: {
      // Measured at 30 fps: ~12 frames of blur sharpening in at an even
      // rate, then ~4 frames of plain fade out.
      line: { in: 'blur', out: 'fade', duration: 0.4, outDuration: 0.12, easing: 'linear' },
      word: { in: 'none', duration: 0.1 },
    },
    // 2 to 4 words, at most 17 characters, across every reference caption;
    // never a single word on its own.
    grouping: { maxWords: 4, minWords: 2, maxChars: 18, singleWords: false },
  },

  glowCaption: {
    id: 'glowCaption',
    name: 'Glow',
    tier: 'popular',
    tags: ['Hero', 'Neon'],
    font: { family: 'Montserrat', weight: 800, size: 42, transform: 'uppercase', letterSpacing: 1, lineHeight: 1.32 },
    color: '#FFFFFF',
    shadow: { color: 'rgba(0,0,0,0.9)', blur: 10, x: 0, y: 2 },
    layout: { mode: 'hero', maxWidth: 0.92, heroSize: 140, contextLines: 2 },
    position: { preset: 'custom', x: 0.5, y: 0.6 },
    highlight: { mode: 'none' },
    animation: {
      line: { in: 'fade', out: 'fade', duration: 0.18 },
      word: { in: 'fade', duration: 0.25, easing: 'easeOutCubic' },
    },
    emphasis: {
      emphasize: { color: '#A3FF3F', weight: 900, glow: 0.85, scale: 1, italic: false },
      spotlight: { color: '#FFD23F', weight: 900, glow: 0.85, scale: 1, italic: false },
    },
  },

  hormozi: {
    id: 'hormozi',
    name: 'Hormozi',
    tier: 'popular',
    tags: ['Uppercase', 'Karaoke'],
    font: { family: 'Poppins', weight: 900, size: 60, transform: 'uppercase', letterSpacing: 0.5, lineHeight: 1.18 },
    color: '#FFFFFF',
    stroke: { color: '#000000', width: 6 },
    shadow: { color: 'rgba(0,0,0,0.9)', blur: 6, x: 0, y: 4 },
    layout: { maxWidth: 0.88, maxLines: 2, wordSpacing: 0.26 },
    highlight: { mode: 'karaoke', active: { color: '#FFE600', scale: 1.04 }, transition: 0.06 },
    animation: {
      line: { in: 'punch', out: 'fade', duration: 0.14, easing: 'easeOutCubic' },
      word: { in: 'none', duration: 0.1 },
    },
  },

  boxed: {
    id: 'boxed',
    name: 'Boxed',
    tier: 'classic',
    tags: ['Word box', 'Bounce'],
    font: { family: 'Montserrat', weight: 800, size: 54, lineHeight: 1.3 },
    color: '#FFFFFF',
    stroke: { color: '#000000', width: 2.5 },
    shadow: { color: 'rgba(0,0,0,0.75)', blur: 8, x: 0, y: 3 },
    layout: { maxWidth: 0.88, maxLines: 2, wordSpacing: 0.4 },
    highlight: {
      mode: 'active',
      active: { color: '#111111', background: { color: '#FFE600', radius: 12, padding: { x: 14, y: 6 } }, scale: 1.02 },
      transition: 0.1,
    },
    animation: {
      line: { in: 'slideUp', out: 'fade', duration: 0.16, easing: 'easeOutQuart' },
      word: { in: 'none', duration: 0.1 },
      active: { effect: 'pulse', amount: 0.05 },
    },
  },

  minimal: {
    id: 'minimal',
    name: 'Minimal',
    tier: 'classic',
    tags: ['Clean', 'Pill'],
    font: { family: 'Inter', weight: 600, size: 40, letterSpacing: 0.2, lineHeight: 1.3 },
    color: '#FFFFFF',
    box: { color: 'rgba(0,0,0,0.55)', radius: 18, padding: { top: 12, right: 26, bottom: 12, left: 26 }, shadow: null },
    layout: { maxWidth: 0.84, maxLines: 2 },
    highlight: { mode: 'none' },
    animation: { line: { in: 'fade', out: 'fade', duration: 0.2, easing: 'easeOutCubic' } },
  },

  editorial: {
    id: 'editorial',
    name: 'Editorial',
    tier: 'classic',
    tags: ['Serif', 'Italic'],
    font: { family: 'DM Serif Display', weight: 400, italic: true, size: 58, letterSpacing: 0, lineHeight: 1.2 },
    color: '#FFFFFF',
    shadow: { color: 'rgba(0,0,0,0.7)', blur: 12, x: 0, y: 4 },
    layout: { maxWidth: 0.86, maxLines: 2, wordSpacing: 0.24 },
    highlight: { mode: 'active', active: { color: '#FFD23F', underline: true }, transition: 0.12 },
    animation: {
      line: { in: 'blur', out: 'fade', duration: 0.24, easing: 'easeOutCubic' },
      word: { in: 'none', duration: 0.12 },
    },
    emphasis: {
      emphasize: { color: '#FFD23F', weight: 400, glow: 0.2, scale: 1.05, italic: true },
      spotlight: { color: '#7FE3FF', weight: 400, glow: 0.3, scale: 1, italic: true },
    },
  },

  neon: {
    id: 'neon',
    name: 'Neon',
    tier: 'classic',
    tags: ['Glow', 'Spring'],
    font: { family: 'Bebas Neue', weight: 400, size: 76, letterSpacing: 2, lineHeight: 1.05, transform: 'uppercase' },
    color: '#E7FBFF',
    shadow: { color: 'rgba(0,229,255,0.9)', blur: 18, x: 0, y: 0 },
    layout: { maxWidth: 0.86, maxLines: 2, wordSpacing: 0.32 },
    highlight: { mode: 'active', active: { color: '#FF3FA4', scale: 1.06 }, transition: 0.08 },
    animation: {
      line: { in: 'spring', out: 'fade', duration: 0.32, easing: 'spring' },
      word: { in: 'none', duration: 0.1 },
    },
    emphasis: {
      emphasize: { color: '#FF3FA4', weight: 400, glow: 0.7, scale: 1.08, italic: false },
      spotlight: { color: '#FFE600', weight: 400, glow: 0.7, scale: 1, italic: false },
    },
  },

  // One chunky word at a time with a solid 3D side. The side has no colour of
  // its own, so it is a darker shade of whatever the word is drawn in,
  // emphasised words included.
  slab: {
    id: 'slab',
    name: 'Slab',
    tier: 'premium',
    tags: ['3D', 'One word'],
    font: { family: 'Luckiest Guy', weight: 400, size: 88, transform: 'uppercase', letterSpacing: 1, lineHeight: 1.1 },
    color: '#FFFFFF',
    stroke: { color: '#000000', width: 5 },
    shadow: { color: 'rgba(0,0,0,0.55)', blur: 10, x: 0, y: 6 },
    extrusion: { depth: 10, angle: 65, color: null },
    layout: { maxWidth: 0.9, maxLines: 1 },
    position: { preset: 'custom', x: 0.5, y: 0.72 },
    highlight: { mode: 'none' },
    animation: {
      line: { in: 'pop', out: 'fade', duration: 0.14, easing: 'easeOutBack' },
      word: { in: 'none', duration: 0.1 },
    },
    emphasis: {
      emphasize: { color: '#FFD23F', weight: 400, glow: 0, scale: 1.08, italic: false },
      spotlight: { color: '#4FD1FF', weight: 400, glow: 0, scale: 1.08, italic: false },
    },
    grouping: { maxWords: 1, minWords: 1 },
  },

  // Chunky letters sitting on a hard ledge, with a soft shadow under both.
  ledge: {
    id: 'ledge',
    name: 'Ledge',
    tier: 'premium',
    tags: ['Chunky', 'Ledge'],
    font: { family: 'Lilita One', weight: 400, size: 72, transform: 'uppercase', letterSpacing: 0.5, lineHeight: 1.14 },
    color: '#FFFFFF',
    stroke: null,
    shadow: [
      { color: 'rgba(0,0,0,0.45)', blur: 18, x: 0, y: 12 },
      { color: '#1E1B4B', blur: 0, x: 0, y: 7 },
    ],
    layout: { maxWidth: 0.86, maxLines: 2, wordSpacing: 0.24 },
    position: { preset: 'custom', x: 0.5, y: 0.7 },
    highlight: { mode: 'active', active: { color: '#FFD23F', scale: 1.06 }, transition: 0.08 },
    animation: {
      line: { in: 'slideUp', out: 'fade', duration: 0.18, easing: 'easeOutCubic' },
      word: { in: 'none', duration: 0.1 },
    },
    emphasis: {
      emphasize: { color: '#FF8A5B', weight: 400, glow: 0, scale: 1.06, italic: false },
      spotlight: { color: '#5EEAD4', weight: 400, glow: 0, scale: 1, italic: false },
    },
  },

  // Karaoke where the spoken word lights up, glows and grows.
  pulse: {
    id: 'pulse',
    name: 'Pulse',
    tier: 'premium',
    tags: ['Karaoke', 'Glow'],
    font: { family: 'Archivo Black', weight: 400, size: 56, transform: 'uppercase', letterSpacing: 0.5, lineHeight: 1.22 },
    color: '#FFFFFF',
    stroke: { color: '#0B0B12', width: 4 },
    shadow: { color: 'rgba(0,0,0,0.6)', blur: 8, x: 0, y: 3 },
    layout: { maxWidth: 0.88, maxLines: 2, wordSpacing: 0.4 },
    position: { preset: 'custom', x: 0.5, y: 0.72 },
    highlight: { mode: 'karaoke', active: { color: '#7CFF6B', scale: 1.1, glow: 0.8 }, transition: 0.08 },
    animation: {
      line: { in: 'pop', out: 'fade', duration: 0.14, easing: 'easeOutBack' },
      word: { in: 'none', duration: 0.1 },
    },
    emphasis: {
      emphasize: { color: '#FF5FA2', weight: 400, glow: 0.5, scale: 1.08, italic: false },
      spotlight: { color: '#FFD23F', weight: 400, glow: 0.5, scale: 1.08, italic: false },
    },
  },

  // Words arrive one at a time, sliding in from the right with a motion blur.
  drift: {
    id: 'drift',
    name: 'Drift',
    tier: 'premium',
    tags: ['Slide', 'Motion blur'],
    font: { family: 'Montserrat', weight: 800, size: 54, transform: 'uppercase', letterSpacing: 0, lineHeight: 1.22 },
    color: '#FFFFFF',
    stroke: null,
    shadow: { color: 'rgba(0,0,0,0.55)', blur: 10, x: 0, y: 4 },
    layout: { maxWidth: 0.86, maxLines: 2, wordSpacing: 0.28 },
    position: { preset: 'custom', x: 0.5, y: 0.72 },
    highlight: { mode: 'active', active: { color: '#FFB020', scale: 1 }, transition: 0.1 },
    animation: {
      line: { in: 'none', out: 'fade', duration: 0.16 },
      word: { in: 'slideLeft', out: 'none', duration: 0.24, easing: 'easeOutQuart', level: 'word', trail: { ghosts: 5 } },
    },
    emphasis: {
      emphasize: { color: '#7CF5FF', weight: 900, glow: 0, scale: 1.06, italic: false },
      spotlight: { color: '#FF5FA2', weight: 900, glow: 0, scale: 1.06, italic: false },
    },
  },

  // One huge word at a time, with the words either side small and faded
  // above and below it.
  spotlight: {
    id: 'spotlight',
    name: 'Spotlight',
    tier: 'premium',
    tags: ['Hero', 'One word'],
    font: { family: 'Luckiest Guy', weight: 400, size: 150, transform: 'uppercase', letterSpacing: 1, lineHeight: 1.2 },
    color: '#FFFFFF',
    stroke: { color: '#000000', width: 6 },
    shadow: { color: 'rgba(0,0,0,0.7)', blur: 14, x: 0, y: 6 },
    layout: { mode: 'hero', maxWidth: 0.66, heroSize: 170, contextLines: 1, contextBelow: 1, contextSize: 42, contextAlpha: 0.5, wordSpacing: 0.3 },
    position: { preset: 'center', x: 0.5, y: 0.5 },
    highlight: { mode: 'none' },
    animation: {
      line: { in: 'fade', out: 'fade', duration: 0.14 },
      word: { in: 'none', duration: 0.1 },
    },
    emphasis: {
      emphasize: { color: '#FFD23F', weight: 400, glow: 0, scale: 1, italic: false },
      spotlight: { color: '#5EEAD4', weight: 400, glow: 0, scale: 1, italic: false },
    },
    // Short captions, so the context is the word before and the word after.
    grouping: { maxWords: 3, minWords: 1 },
  },

  // Heavy glowing caps that breathe in word by word, with the words that
  // carry each caption picked out automatically in green and yellow.
  spark: {
    id: 'spark',
    name: 'Spark',
    tier: 'premium',
    tags: ['Auto keywords', 'Glow'],
    font: { family: 'Montserrat', weight: 900, size: 46, transform: 'uppercase', letterSpacing: 1, lineHeight: 1.18 },
    color: '#FFFFFF',
    shadow: [
      { color: 'rgba(255,255,255,0.55)', blur: 16, x: 0, y: 0 },
      { color: 'rgba(0,0,0,0.55)', blur: 6, x: 0, y: 2 },
    ],
    layout: { maxWidth: 0.8, maxLines: 2, wordSpacing: 0.26 },
    position: { preset: 'custom', x: 0.5, y: 0.62 },
    highlight: { mode: 'none' },
    animation: {
      line: { in: 'none', out: 'fade', duration: 0.12 },
      word: { in: 'dimIn', out: 'none', duration: 0.22, easing: 'easeOutCubic', level: 'word' },
    },
    emphasis: {
      emphasize: { color: '#5CFF4D', weight: 900, glow: 0.7, scale: 1, italic: false },
      spotlight: { color: '#E9FF3A', weight: 900, glow: 0.7, scale: 1, italic: false },
    },
    keywords: { auto: true, colors: ['#5CFF4D', '#E9FF3A'] },
    grouping: { maxWords: 5, minWords: 2, maxChars: 26, singleWords: false },
  },

  // Quiet and clean: a few lowercase words at a time on a soft dark pill,
  // each word arriving grey and turning white as it is spoken.
  studio: {
    id: 'studio',
    name: 'Studio',
    tier: 'premium',
    tags: ['Clean', 'Word reveal'],
    font: { family: 'Inter', weight: 500, size: 36, letterSpacing: -0.2, lineHeight: 1.3 },
    color: '#FFFFFF',
    box: { color: 'rgba(28,30,36,0.5)', radius: 999, padding: { top: 10, right: 20, bottom: 10, left: 20 }, shadow: null },
    layout: { maxWidth: 0.78, maxLines: 1, wordSpacing: 0.26 },
    position: { preset: 'custom', x: 0.5, y: 0.75 },
    highlight: { mode: 'none' },
    animation: {
      line: { in: 'fade', out: 'fade', duration: 0.12, easing: 'easeOutCubic' },
      word: { in: 'dimIn', out: 'none', duration: 0.24, easing: 'easeOutCubic', level: 'word' },
    },
    grouping: { maxWords: 3, minWords: 2, maxChars: 22, singleWords: false },
  },

  // Monospace lines typed out letter by letter as they're spoken, led by a
  // pale block cursor with fading ghosts where the next letters will land.
  typecast: {
    id: 'typecast',
    name: 'Typecast',
    tier: 'premium',
    tags: ['Typewriter', 'Mono'],
    font: { family: 'IBM Plex Mono', weight: 600, size: 38, letterSpacing: 0, lineHeight: 1.25 },
    color: '#FFFFFF',
    // A soft white bloom around the letters over a tight dark shadow.
    shadow: [
      { color: 'rgba(255,255,255,0.45)', blur: 14, x: 0, y: 0 },
      { color: 'rgba(0,0,0,0.8)', blur: 4, x: 0, y: 2 },
    ],
    // One line at a time; the line before stays above it, dimmed.
    layout: { maxWidth: 0.86, maxLines: 1, wordSpacing: 0.6, previousLine: 0.6 },
    position: { preset: 'custom', x: 0.5, y: 0.72 },
    highlight: { mode: 'none' },
    animation: {
      // No fade out: the line moves up and stays as the previous line.
      line: { in: 'none', out: 'none', duration: 0.12 },
      // Typed at one steady pace over the first 80% of the caption, so the
      // line rests complete before the next one.
      word: { in: 'typewriter', out: 'none', duration: 10, level: 'char', typeFade: 0.12, pace: 0.8, cursor: { color: '#EDEDED', alpha: 0.85, ghosts: 1, height: 1.15 } },
    },
    // Short single lines: about 21 monospace letters fit across a vertical frame.
    grouping: { maxWords: 4, minWords: 2, maxChars: 22, maxLines: 1, singleWords: false },
  },


  // Magazine headline: one or two words at a time in a tall serif, each line
  // grown towards a common width (up to 2.6 times the font size), stacked tight in red.
  headline: {
    id: 'headline',
    name: 'Headline',
    tier: 'premium',
    tags: ['Serif', 'Fill width'],
    font: { family: 'Instrument Serif', weight: 400, size: 70, letterSpacing: -2, lineHeight: 0.86 },
    color: '#F2462E',
    shadow: { color: 'rgba(0,0,0,0.25)', blur: 12, x: 0, y: 3 },
    layout: { maxWidth: 0.9, maxLines: 2, wordsPerLine: 1, fitWidth: 2.6, fitSpan: 4.2, wordSpacing: 0.2 },
    position: { preset: 'top', x: 0.5, y: 0.2 },
    highlight: { mode: 'none' },
    animation: {
      line: { in: 'none', out: 'fade', duration: 0.1 },
      word: { in: 'rise', out: 'none', duration: 0.2, easing: 'easeOutQuart', level: 'word' },
    },
    grouping: { maxWords: 2, minWords: 1, maxChars: 16, singleWords: true },
  },
};

// How the picker sorts templates: premium and popular ones are featured at
// the top, classic ones are listed below.
export const TEMPLATE_TIERS = ['premium', 'popular', 'classic'];

export const TEMPLATE_IDS = Object.keys(TEMPLATES);

export function getTemplate(id) {
  return TEMPLATES[id] || TEMPLATES.classic;
}
