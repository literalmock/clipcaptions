// Every face listed here ships as a static file in ../fonts and is loaded by
// both the browser (FontFace API) and the worker (node-canvas registerFont).
// Keeping the manifest in one place is what guarantees preview/export parity.

export const FONT_MANIFEST = {
  Poppins: {
    category: 'sans',
    faces: [
      { weight: 400, style: 'normal', file: 'Poppins-Regular.ttf' },
      { weight: 400, style: 'italic', file: 'Poppins-Italic.ttf' },
      { weight: 500, style: 'normal', file: 'Poppins-Medium.ttf' },
      { weight: 600, style: 'normal', file: 'Poppins-SemiBold.ttf' },
      { weight: 700, style: 'normal', file: 'Poppins-Bold.ttf' },
      { weight: 700, style: 'italic', file: 'Poppins-BoldItalic.ttf' },
      { weight: 800, style: 'normal', file: 'Poppins-ExtraBold.ttf' },
      { weight: 900, style: 'normal', file: 'Poppins-Black.ttf' },
    ],
  },
  Inter: {
    category: 'sans',
    faces: [
      { weight: 400, style: 'normal', file: 'Inter-Regular.otf' },
      { weight: 400, style: 'italic', file: 'Inter-Italic.otf' },
      { weight: 500, style: 'normal', file: 'Inter-Medium.otf' },
      { weight: 600, style: 'normal', file: 'Inter-SemiBold.otf' },
      { weight: 700, style: 'normal', file: 'Inter-Bold.otf' },
      { weight: 700, style: 'italic', file: 'Inter-BoldItalic.otf' },
      { weight: 800, style: 'normal', file: 'Inter-ExtraBold.otf' },
      { weight: 900, style: 'normal', file: 'Inter-Black.otf' },
    ],
  },
  Montserrat: {
    category: 'sans',
    faces: [
      { weight: 400, style: 'normal', file: 'Montserrat-Regular.ttf' },
      { weight: 400, style: 'italic', file: 'Montserrat-Italic.ttf' },
      { weight: 500, style: 'normal', file: 'Montserrat-Medium.ttf' },
      { weight: 600, style: 'normal', file: 'Montserrat-SemiBold.ttf' },
      { weight: 700, style: 'normal', file: 'Montserrat-Bold.ttf' },
      { weight: 700, style: 'italic', file: 'Montserrat-BoldItalic.ttf' },
      { weight: 800, style: 'normal', file: 'Montserrat-ExtraBold.ttf' },
      { weight: 900, style: 'normal', file: 'Montserrat-Black.ttf' },
    ],
  },
  Anton: {
    category: 'display',
    faces: [{ weight: 400, style: 'normal', file: 'Anton-Regular.ttf' }],
  },
  'Bebas Neue': {
    category: 'display',
    faces: [{ weight: 400, style: 'normal', file: 'BebasNeue-Regular.ttf' }],
  },
  'Archivo Black': {
    category: 'display',
    faces: [{ weight: 400, style: 'normal', file: 'ArchivoBlack-Regular.ttf' }],
  },
  // Apache 2.0 (google/fonts apache/luckiestguy); licence in ../fonts/LuckiestGuy-LICENSE.txt.
  'Luckiest Guy': {
    category: 'display',
    faces: [{ weight: 400, style: 'normal', file: 'LuckiestGuy-Regular.ttf' }],
  },
  // OFL (google/fonts ofl/lilitaone); licence in ../fonts/LilitaOne-OFL.txt.
  'Lilita One': {
    category: 'display',
    faces: [{ weight: 400, style: 'normal', file: 'LilitaOne-Regular.ttf' }],
  },
  // OFL (google/fonts ofl/ibmplexmono); licence in ../fonts/IBMPlexMono-OFL.txt.
  'IBM Plex Mono': {
    category: 'mono',
    faces: [{ weight: 600, style: 'normal', file: 'IBMPlexMono-SemiBold.ttf' }],
  },
  // OFL (google/fonts ofl/instrumentserif); licence in ../fonts/InstrumentSerif-OFL.txt.
  'Instrument Serif': {
    category: 'serif',
    faces: [{ weight: 400, style: 'normal', file: 'InstrumentSerif-Regular.ttf' }],
  },
  'DM Serif Display': {
    category: 'serif',
    faces: [
      { weight: 400, style: 'normal', file: 'DMSerifDisplay-Regular.ttf' },
      { weight: 400, style: 'italic', file: 'DMSerifDisplay-Italic.ttf' },
    ],
  },
};

export const FONT_FAMILIES = Object.keys(FONT_MANIFEST);

const FALLBACK_STACK = {
  sans: 'sans-serif',
  display: 'sans-serif',
  serif: 'serif',
  mono: 'monospace',
};

export function fontFamilyStack(family) {
  const entry = FONT_MANIFEST[family];
  const fallback = FALLBACK_STACK[entry?.category] || 'sans-serif';
  return `"${family}", ${fallback}`;
}

// Returns the registered weight/style the platform will actually rasterise so
// that both platforms measure and draw with the same face. Weights snap down
// to the nearest available face, italic falls back to normal.
export function resolveFace(family, weight, italic) {
  const entry = FONT_MANIFEST[family] || FONT_MANIFEST.Poppins;
  const want = Number(weight) || 400;
  const style = italic ? 'italic' : 'normal';
  let candidates = entry.faces.filter((f) => f.style === style);
  if (!candidates.length) candidates = entry.faces.filter((f) => f.style === 'normal');
  let best = candidates[0];
  let bestDist = Infinity;
  for (const face of candidates) {
    const dist = Math.abs(face.weight - want) + (face.weight > want ? 0.5 : 0);
    if (dist < bestDist) { best = face; bestDist = dist; }
  }
  return { family: FONT_MANIFEST[family] ? family : 'Poppins', weight: best.weight, italic: best.style === 'italic' };
}

export function fontString({ family, weight, italic, size }) {
  const face = resolveFace(family, weight, italic);
  return `${face.italic ? 'italic ' : ''}${face.weight} ${size}px ${fontFamilyStack(face.family)}`;
}

const loadedFamilies = new Set();

// Browser: injects @font-face rules pointing at `baseUrl` and waits for the
// faces to be usable by canvas.
export async function loadFontsInBrowser(baseUrl = '/fonts', families = FONT_FAMILIES) {
  if (typeof document === 'undefined' || !document.fonts) return;
  const pending = [];
  for (const family of families) {
    const entry = FONT_MANIFEST[family];
    if (!entry || loadedFamilies.has(family)) continue;
    loadedFamilies.add(family);
    for (const face of entry.faces) {
      const ff = new FontFace(family, `url(${baseUrl}/${face.file})`, {
        weight: String(face.weight),
        style: face.style,
        display: 'block',
      });
      document.fonts.add(ff);
      pending.push(ff.load().catch(() => null));
    }
  }
  await Promise.all(pending);
}

// Worker: registers every face with node-canvas. `registerFont` is passed in
// so this module stays free of the `canvas` dependency.
export function registerFontsInNode(registerFont, fontsDir, existsSync) {
  const missing = [];
  for (const family of FONT_FAMILIES) {
    for (const face of FONT_MANIFEST[family].faces) {
      const fullPath = `${fontsDir}/${face.file}`;
      if (existsSync && !existsSync(fullPath)) { missing.push(face.file); continue; }
      registerFont(fullPath, { family, weight: String(face.weight), style: face.style });
    }
  }
  return missing;
}
