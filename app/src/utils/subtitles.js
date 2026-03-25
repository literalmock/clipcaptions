import { CAPTION_THEMES, splitToWordChunks } from './captionThemes.js';

export const DEFAULT_STYLE = {
  // Layout / position fields ONLY — these are safe to merge into every subtitle.
  // DO NOT add fontFamily, color, fontSize, or stroke here — those are
  // template-specific and must come from the template descriptor, not from
  // DEFAULT_STYLE, or they will override theme-specific values in applyStyleOverrides.
  align: 'center',
  position: 'bottom', // top | middle | bottom | custom
  xPct: 0.5,
  yPct: 0.9,
  theme: 'classic',
};

const POSITION_Y = { top: 0.1, middle: 0.5, bottom: 0.9 };

export const positionToYPct = (position) => POSITION_Y[position] ?? 0.9;

const toNumber = (value, fallback = 0) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
};

export const normalizeSubtitle = (subtitle, index = 0) => {
  const style = { ...DEFAULT_STYLE, ...(subtitle.style || {}) };
  const start = Math.max(0, toNumber(subtitle.start, index * 2));
  const end = Math.max(start + 0.2, toNumber(subtitle.end, start + 2));

  const result = {
    id: subtitle.id ?? index + 1,
    start,
    end,
    text: normalizeToLatin(String(subtitle.text || '')),
    style,
  };

  // Preserve word-level timestamps if present (critical for sync accuracy)
  if (Array.isArray(subtitle.words) && subtitle.words.length > 0) {
    result.words = subtitle.words;
  }

  // Preserve transition/effect settings
  if (subtitle.effect) result.effect = subtitle.effect;
  if (subtitle.transition) result.transition = subtitle.transition;

  return result;
};

export const normalizeToLatin = (value) => {
  const text = String(value || '')
    .replace(/\r?\n+/g, ' ')
    .replace(/[""]/g, '"')
    .replace(/['']/g, "'")
    .replace(/[/|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\s+/, ''); // only trim leading space so trailing space during typing is preserved
  return text;
};

/**
 * Find the subtitle active at `currentTime`.
 * Uses O(log n) binary search for 60fps performance.
 * Falls back to a small EPSILON window to allow captions to render
 * slightly before they start and linger slightly after they end.
 */
const EPSILON = 0.30;

export const findActiveSubtitle = (subtitles, currentTime) => {
  if (!subtitles.length) return null;

  // Binary search for the subtitle whose start <= currentTime
  let lo = 0;
  let hi = subtitles.length - 1;
  let best = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (subtitles[mid].start <= currentTime) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  // Check exact match at `best`
  if (best >= 0 && currentTime >= subtitles[best].start && currentTime <= subtitles[best].end) {
    return subtitles[best];
  }

  // Check next subtitle (may be within EPSILON lookahead)
  if (best + 1 < subtitles.length) {
    const next = subtitles[best + 1];
    if (currentTime >= next.start - EPSILON && currentTime <= next.end + EPSILON) {
      return next;
    }
  }

  // Check current with EPSILON window (allows linger after end)
  if (best >= 0) {
    const curr = subtitles[best];
    if (currentTime >= curr.start - EPSILON && currentTime <= curr.end + EPSILON) {
      return curr;
    }
  }

  return null;
};

/* ── SRT ─────────────────────────────────────────────── */

const toSrtTime = (seconds) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.round((seconds % 1) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
};

export const subtitlesToSrt = (subtitles) =>
  subtitles
    .map(
      (sub, i) =>
        `${i + 1}\n${toSrtTime(sub.start)} --> ${toSrtTime(sub.end)}\n${normalizeToLatin(sub.text)}`
    )
    .join('\n\n');

export const parseSrtToSubtitles = (srtContent) => {
  const blocks = String(srtContent || '')
    .replace(/\r/g, '')
    .split('\n\n')
    .map((b) => b.trim())
    .filter(Boolean);

  const toSeconds = (t) => {
    const [h, m, secMs] = t.split(':');
    const [s, ms] = secMs.split(',');
    return Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;
  };

  return blocks.map((block, index) => {
    const lines = block.split('\n');
    const timeLine = lines.find((l) => l.includes('-->')) || '';
    const textLines = lines.filter((l) => l !== timeLine && !/^\d+$/.test(l));
    const [startRaw, endRaw] = timeLine.split('-->').map((p) => p.trim());

    return normalizeSubtitle(
      { id: index + 1, start: toSeconds(startRaw), end: toSeconds(endRaw), text: textLines.join(' ') },
      index
    );
  });
};

/* ── ASS (Advanced SubStation Alpha) ─────────────────── */

// Used for global styles [V4+ Styles] - &HAABBGGRR (AA = Alpha, 00 = Opaque)
const hexToAssBGR = (hex) => {
  const r = (hex || '#ffffff').slice(1, 3);
  const g = (hex || '#ffffff').slice(3, 5);
  const b = (hex || '#ffffff').slice(5, 7);
  return `&H00${b}${g}${r}`.toUpperCase();
};

// Used for inline event overrides [Events] - &HBBGGRR& (No Alpha)
const hexToAssColor = (hex) => {
  const r = (hex || '#ffffff').slice(1, 3);
  const g = (hex || '#ffffff').slice(3, 5);
  const b = (hex || '#ffffff').slice(5, 7);
  return `&H${b}${g}${r}&`.toUpperCase();
};

// Extract the first font name from a CSS font-family string (e.g. '"Anton", sans-serif' → 'Anton')
const extractFirstFont = (cssFontFamily) => {
  const match = String(cssFontFamily || 'Arial').match(/["']?([a-zA-Z][^"',]*)["']?/);
  return match ? match[1].trim() : 'Arial';
};

const positionToAssAlignment = (position) => {
  if (position === 'top') return 8;
  if (position === 'middle') return 5;
  if (position === 'custom') return 5;
  return 2;
};

const toAssTime = (seconds) => {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  const cs = Math.round((s % 1) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
};


export const subtitlesToAss = (subtitles, vw = 1920, vh = 1080) => {
  // Build one ASS style per unique theme used
  const usedKeys = [...new Set(['classic', ...subtitles.map((s) => s.style?.theme || 'classic')])];

  const styleLines = usedKeys.map((key) => {
    const t = CAPTION_THEMES[key] || CAPTION_THEMES.classic;
    const rep = subtitles.find((s) => (s.style?.theme || 'classic') === key);
    const rst = rep?.style || {};
    const fontName = extractFirstFont(rst.fontFamily || t.fontFamily);
    const isAliAbdaal = key === 'aliAbdaal';
    const primaryColor = hexToAssBGR(rst.color ?? (isAliAbdaal ? '#111111' : t.color));
    const fs = rst.fontSize ?? t.fontSize;
    const bold = t.fontWeight === '900' || t.fontWeight === '700' ? 1 : 0;
    const spacing = parseFloat(t.letterSpacing) || 0;

    const hasBox = !!t.background;
    // For Ali Abdaal: We must use BorderStyle 3. Natively, ASS does not support border-radius for boxes.
    // The previous 'BorderStyle 1 (Outline)' trick traces character height variations (ascenders/descenders),
    // which incorrectly yields a bumpy 'cloud' contour rather than a flat UI box.
    const borderStyle = isAliAbdaal ? 3 : (hasBox ? 3 : 1);
    
    // For BorderStyle 3, Outline determines the padding of the box.
    const outline = isAliAbdaal
      ? 15   // Generous padding for the clean rectangular box
      : (hasBox ? 10 : ((t.strokeWidth ?? 2) / 2));
    const shadow = isAliAbdaal ? 0 : (hasBox ? 0 : 1);
    // For Ali Abdaal: white background (via large outline), dark text
    const outlineColor = isAliAbdaal
      ? hexToAssBGR('#FFFFFF')  // white outline creates the pill background
      : hasBox
      ? hexToAssBGR(t.background)
      : hexToAssBGR(rst.stroke ?? t.stroke);
    const backColor = isAliAbdaal
      ? hexToAssBGR('#FFFFFF') // white shadow core
      : hasBox
      ? hexToAssBGR(t.background) // Use theme background color for other boxes
      : '&H80000000'; // transparent for non-box styles
    const secondaryAss = isAliAbdaal ? hexToAssBGR(t.secondaryColor || '#9CA3AF') : '&H000000FF';

    return `Style: ${key},${fontName},${fs},${primaryColor},&H000000FF,${outlineColor},${backColor},${bold},0,0,0,100,100,${spacing},0,${borderStyle},${outline},${shadow},2,10,10,30,1`;
  }).join('\n');

  const header = [
    '[Script Info]',
    'Title: Clip Captions Subtitles',
    'ScriptType: v4.00+',
    `PlayResX: ${vw}`,
    `PlayResY: ${vh}`,
    'WrapStyle: 0',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    styleLines,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ].join('\n');

  const events = subtitles
    .map((sub) => {
      const st = sub.style || DEFAULT_STYLE;
      const themeKey = st.theme || 'classic';
      const theme = CAPTION_THEMES[themeKey] || CAPTION_THEMES.classic;
      const effectKey = sub.effect || 'fade';

      let text = normalizeToLatin(sub.text);
      if (theme.textTransform === 'uppercase') text = text.toUpperCase();

      const posX = Math.round((st.xPct !== undefined ? st.xPct : 0.5) * vw);
      const posY = Math.round((st.yPct !== undefined ? st.yPct : 0.9) * vh);
      const alignment = positionToAssAlignment(st.position);
      const overrides = [`\\an${alignment}`, `\\pos(${posX},${posY})`];

      const repSt = subtitles.find((s2) => (s2.style?.theme || 'classic') === themeKey)?.style || {};
      if (st.fontSize && st.fontSize !== (repSt.fontSize ?? theme.fontSize)) overrides.push(`\\fs${st.fontSize}`);
      if (st.color && st.color !== (repSt.color ?? theme.color)) overrides.push(`\\1c${hexToAssColor(st.color)}`);
      if (!theme.background && st.stroke && st.stroke !== (repSt.stroke ?? theme.stroke)) {
        overrides.push(`\\3c${hexToAssColor(st.stroke)}`);
      }

      // ── Reliable Fallback Words Generator ────────────────────────────
      // Mimics React frontend exact word synthesis so highlight works even on old SRT caches
      let words = Array.isArray(sub.words) && sub.words.length > 0 ? sub.words : null;
      if (!words) {
        const tokens = text.split(/\s+/).filter(Boolean);
        const start = sub.start || 0;
        const end = Math.max(start + 0.2, sub.end || start + 0.2);
        const duration = end - start;
        words = tokens.map((w, i) => ({
          word: w,
          start: start + (duration * i) / Math.max(tokens.length, 1),
          end: i === tokens.length - 1 ? end : start + (duration * (i + 1)) / Math.max(tokens.length, 1),
        }));
      }

      // ── Ali Abdaal: Word-level state rendering ─────
      if (themeKey === 'aliAbdaal') {
        const activeAss = hexToAssColor(theme.activeColor || '#111111');
        const secondaryAss = hexToAssColor(theme.secondaryColor || '#9CA3AF');

        const aliOverrides = [
          ...overrides,
          '\\3c&HFFFFFF&',    // White padding border
          '\\4c&HFFFFFF&',    // White back color (box)
          '\\bord15',         // Padding thickness
          '\\shad0',          // No shadow for modern flat look
        ];

        // Emit exact consecutive subtitle slices to mimic React state changes
        const lines = [];
        
        // Time segments: before w0, w0..w1, w1..w2, ..., wN..end
        const timeSegments = [];
        let cursor = sub.start;
        
        for (let i = 0; i < words.length; i++) {
          const w = words[i];
          if (w.start > cursor) {
            timeSegments.push({ start: cursor, end: w.start, activeWordIdx: i - 1 });
            cursor = w.start;
          }
          const nextStart = i < words.length - 1 ? words[i + 1].start : sub.end;
          const endBound = Math.max(w.start + 0.01, Math.min(nextStart, sub.end));
          timeSegments.push({ start: cursor, end: endBound, activeWordIdx: i });
          cursor = endBound;
        }
        
        if (cursor < sub.end) {
          timeSegments.push({ start: cursor, end: sub.end, activeWordIdx: words.length - 1 });
        }

        // Build one Dialogue line per time segment
        for (const seg of timeSegments) {
          if (seg.end - seg.start < 0.01) continue; // Skip zero-duration frames
          
          let segText = `{${aliOverrides.join('')}}`;
          for (let j = 0; j < words.length; j++) {
            const isSpoken = j <= seg.activeWordIdx;
            const wText = theme.textTransform === 'uppercase' ? words[j].word.toUpperCase() : words[j].word;
            const colorTag = `{\\1c${isSpoken ? activeAss : secondaryAss}}`;
            // Note: trailing space inside the tag construct mimics the React inline-block gap reliably in ASS
            segText += `${colorTag}${wText}`;
            if (j < words.length - 1) segText += ' ';
          }
          lines.push(`Dialogue: 0,${toAssTime(seg.start)},${toAssTime(seg.end)},${themeKey},,0,0,0,,${segText}`);
        }

        return lines;
      }

      // ── Regular themes ─────────────────────────────────────────────
      if (theme.wordSplit) {
        const chunks = splitToWordChunks(text, theme.wordsPerLine ?? 2);
        text = chunks.join('\\N');
      }

      const tags = `{${overrides.join('')}}`;
      return [`Dialogue: 0,${toAssTime(sub.start)},${toAssTime(sub.end)},${themeKey},,0,0,0,,${tags}${text}`];
    })
    .flat()
    .join('\n');

  return header + '\n' + events;
};

/* ── Seed Generation ─────────────────────────────────── */

/**
 * Generate seed subtitles using word-count-weighted timing.
 * Longer sentences get proportionally more screen time.
 */
export const generateSeedSubtitles = (text, duration = 12) => {
  const source = (text || '').trim();
  if (!source) {
    return [
      normalizeSubtitle({ id: 1, start: 0, end: Math.max(2, duration * 0.5), text: 'Edit your first subtitle' }, 0),
    ];
  }

  const chunks = source
    .split(/[.!?]\s+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 20);

  if (!chunks.length) {
    return [normalizeSubtitle({ id: 1, start: 0, end: Math.max(2, duration * 0.5), text: source }, 0)];
  }

  // Word-count-weighted timing: each chunk gets time proportional to its word count
  const wordCounts = chunks.map((c) => Math.max(1, c.split(/\s+/).length));
  const totalWords = wordCounts.reduce((a, b) => a + b, 0);
  const GAP = 0.05; // small gap between subtitles
  const usable = Math.max(duration - GAP * (chunks.length - 1), chunks.length * 0.5);

  let cursor = 0;
  return chunks.map((chunk, i) => {
    const share = (wordCounts[i] / totalWords) * usable;
    const start = cursor;
    const end = Math.min(duration, cursor + share);
    cursor = end + GAP;

    return normalizeSubtitle(
      { id: i + 1, start, end, text: chunk },
      i
    );
  });
};
