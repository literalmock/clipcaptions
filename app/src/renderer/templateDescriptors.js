/**
 * templateDescriptors.js
 *
 * Single source of truth for ALL caption template styles.
 * Used by the Canvas2D renderer (CanvasCaptionRenderer) for BOTH:
 *   - Live preview overlay (via canvas element in VideoCanvas)
 *   - Export pipeline (via Node.js canvas in burnSubtitlesCanvas.js)
 *
 * fontSizeRatio is relative to video display HEIGHT for resolution independence.
 *
 * highlightMode:
 *   'progressive' — spoken + active = dark bold, unspoken = faded gray (Ali Abdaal / Kalakar)
 *   'activeOnly'  — only the currently active word changes color (MrBeast, Classic, etc.)
 */

export const TEMPLATE_DESCRIPTORS = {
  classic: {
    id: 'classic',
    name: 'Classic',

    container: {
      positionY: 0.88,
      positionX: 0.5,
      maxWidthRatio: 0.85,
    },

    text: {
      fontFamily: 'Poppins',
      fontWeight: '700',
      fontSizeRatio: 0.048,
      color: '#FFFFFF',
      textTransform: 'none',
      letterSpacing: 0,
      lineHeight: 1.35,
      textAlign: 'center',
      stroke: {
        color: '#000000',
        widthRatio: 0.003,
      },
      shadow: {
        color: 'rgba(0,0,0,0.85)',
        blur: 8,
        offsetX: 0,
        offsetY: 3,
      },
    },

    wordSpacingRatio: 0.012,  // relative to display width
    wordsPerLine: 0,           // 0 = no split (wrap by maxWidth)
    highlightMode: 'activeOnly',

    activeWord: {
      color: '#FFFFFF',
      background: null,
      scale: 1.05,
    },

    inactiveWord: {
      color: '#FFFFFF',
      background: null,
    },
  },

  viral: {
    id: 'viral',
    name: 'Viral',

    container: {
      positionY: 0.88,
      positionX: 0.5,
      maxWidthRatio: 0.88,
    },

    text: {
      fontFamily: 'Anton',
      fontWeight: '900',
      fontSizeRatio: 0.066,
      color: '#FFE600',
      textTransform: 'uppercase',
      letterSpacing: 1,
      lineHeight: 1.25,
      textAlign: 'center',
      stroke: {
        color: '#000000',
        widthRatio: 0.005,
      },
      shadow: {
        color: 'rgba(0,0,0,0.9)',
        blur: 10,
        offsetX: 2,
        offsetY: 4,
      },
    },

    wordSpacingRatio: 0.016,
    wordsPerLine: 2,
    highlightMode: 'activeOnly',

    activeWord: {
      color: '#FFE600',
      background: null,
      scale: 1.1,
    },

    inactiveWord: {
      color: '#FFFFFF',
      background: null,
    },
  },

  mrbeast: {
    id: 'mrbeast',
    name: 'MrBeast',

    container: {
      positionY: 0.88,
      positionX: 0.5,
      maxWidthRatio: 0.88,
    },

    text: {
      fontFamily: 'Impact',
      fontWeight: '900',
      fontSizeRatio: 0.070,
      color: '#FFFFFF',
      textTransform: 'uppercase',
      letterSpacing: 2,
      lineHeight: 1.2,
      textAlign: 'center',
      stroke: {
        color: '#000000',
        widthRatio: 0.006,
      },
      shadow: {
        color: 'rgba(0,0,0,0.7)',
        blur: 8,
        offsetX: 3,
        offsetY: 3,
      },
    },

    wordSpacingRatio: 0.018,
    wordsPerLine: 1,
    highlightMode: 'activeOnly',

    activeWord: {
      color: '#00FF00',
      background: {
        color: '#000000',
        alpha: 0,
        borderRadius: 0,
        padding: { top: 0, right: 0, bottom: 0, left: 0 },
      },
      scale: 1.05,
    },

    inactiveWord: {
      color: '#FFFFFF',
      background: null,
    },
  },

  aliAbdaal: {
    id: 'aliAbdaal',
    name: 'Ali Abdaal',

    container: {
      positionY: 0.85,           // 85% from top — near bottom
      positionX: 0.5,
      maxWidthRatio: 0.92,       // Allow up to 92% of video width
      // Padding INSIDE the background box (separate from background)
      padding: { top: 14, right: 28, bottom: 14, left: 28 },
      // Semi-transparent white rounded rectangle behind all words
      background: {
        color: 'rgba(255, 255, 255, 0.90)',
        borderRadius: 12,
        shadowColor: 'rgba(0,0,0,0.12)',
        shadowBlur: 16,
        shadowOffsetY: 3,
      },
    },

    text: {
      fontFamily: 'Inter',
      fontWeight: '600',
      fontSizeRatio: 0.042,      // ~42px on 1080p
      color: '#000000',
      textTransform: 'none',
      letterSpacing: 0.3,
      lineHeight: 1.0,           // Single line — compact
      textAlign: 'center',
      stroke: null,
      shadow: null,
    },

    wordSpacingRatio: 0.010,
    wordsPerLine: 0,

    // Single-line mode with auto font-shrink
    forceSingleLine: true,
    autoShrinkFont: true,
    minFontSizeRatio: 0.025,

    // ── Progressive highlighting (Kalakar / Ali Abdaal style) ──────────────
    // Spoken + active = dark bold. Unspoken = faded gray.
    // NO colored highlight — purely dark-vs-faded distinction.
    highlightMode: 'progressive',

    spokenWord: {
      color: '#000000',          // Dark black — fully visible
      fontWeight: '700',         // Bold
      opacity: 1.0,
    },

    unspokenWord: {
      color: '#9ca3af',          // Gray — faded
      fontWeight: '600',
      opacity: 0.55,             // Extra fade via globalAlpha
    },

    // Legacy fields (still used by applyStyleOverrides and non-progressive fallback)
    activeWord: {
      color: '#000000',
      fontWeight: '700',
      background: null,
    },
    inactiveWord: {
      color: '#9ca3af',
      fontWeight: '600',
      background: null,
    },

    animation: {
      blockEntryDuration: 0.15,
      wordTransitionDuration: 0.08,
    },
  },
};

/** Map from the old captionThemes.js key → new descriptor id (they are identical here). */
export const getTemplateDescriptor = (themeKey) =>
  TEMPLATE_DESCRIPTORS[themeKey] || TEMPLATE_DESCRIPTORS.classic;

/** Merges user overrides (from subtitle.style) into the template descriptor */
export const applyStyleOverrides = (template, st) => {
  if (!st) return template;

  // Deep-clone nested objects so mutations don't bleed across subtitle instances
  const result = {
    ...template,
    container: {
      ...template.container,
      padding:    template.container.padding    ? { ...template.container.padding }    : undefined,
      background: template.container.background ? { ...template.container.background } : undefined,
    },
    text:         { ...template.text },
    activeWord:   { ...template.activeWord },
    inactiveWord: { ...template.inactiveWord },
    spokenWord:   template.spokenWord   ? { ...template.spokenWord }   : undefined,
    unspokenWord: template.unspokenWord ? { ...template.unspokenWord } : undefined,
  };

  if (st.xPct !== undefined) result.container.positionX = st.xPct;
  if (st.yPct !== undefined) result.container.positionY = st.yPct;

  // Editor uses pixel values for fontSize (e.g. 48), map to height ratio (1000 base)
  if (st.fontSize !== undefined) {
    result.text.fontSizeRatio = st.fontSize / 1000;
  }

  if (st.fontFamily) {
    result.text.fontFamily = st.fontFamily;
  }

  if (st.color) {
    result.text.color = st.color;
    if (template.highlightMode === 'progressive') {
      if (result.spokenWord) result.spokenWord.color = st.color;
      if (result.activeWord)  result.activeWord.color  = st.color;
    } else {
      result.activeWord.color   = st.color;
      result.inactiveWord.color = st.color;
    }
  }

  if (st.secondaryColor) {
    if (result.unspokenWord) result.unspokenWord.color = st.secondaryColor;
    if (result.inactiveWord) result.inactiveWord.color = st.secondaryColor;
  }

  if (st.bgColor && result.container.background) {
    const hex = st.bgColor;
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    result.container.background.color = `rgba(${r}, ${g}, ${b}, 0.90)`;
  }

  if (st.paddingVertical !== undefined && result.container.padding) {
    result.container.padding.top    = st.paddingVertical;
    result.container.padding.bottom = st.paddingVertical;
  }

  if (st.paddingHorizontal !== undefined && result.container.padding) {
    result.container.padding.left  = st.paddingHorizontal;
    result.container.padding.right = st.paddingHorizontal;
  }

  if (st.stroke) {
    if (!result.text.stroke) {
      result.text.stroke = { widthRatio: 0.003 };
    }
    result.text.stroke.color = st.stroke;
  }

  return result;
};
