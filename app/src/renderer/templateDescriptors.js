/**
 * templateDescriptors.js
 *
 * Single source of truth for ALL caption template styles.
 * Used by the Canvas2D renderer (CanvasCaptionRenderer) for BOTH:
 *   - Live preview overlay (via canvas element in VideoCanvas)
 *   - Export pipeline (via Node.js canvas in burnSubtitlesCanvas.js)
 *
 * fontSizeRatio is relative to video display HEIGHT for resolution independence.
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

    activeWord: {
      color: '#00FF00',
      background: {
        color: '#000000',
        alpha: 0,   // no background box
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
      positionY: 0.88,
      positionX: 0.5,
      maxWidthRatio: 0.88,
      // White pill-box behind the entire caption block
      background: {
        color: '#FFFFFF',
        borderRadius: 18,
        padding: { top: 14, right: 26, bottom: 14, left: 26 },
        shadowColor: 'rgba(0,0,0,0.18)',
        shadowBlur: 20,
        shadowOffsetY: 4,
      },
    },

    text: {
      fontFamily: 'Inter',
      fontWeight: '700',
      fontSizeRatio: 0.048,
      // color is overridden per-word (activeColor / secondaryColor)
      color: '#111111',
      textTransform: 'none',
      letterSpacing: -0.5,
      lineHeight: 1.35,
      textAlign: 'center',
      stroke: null,
      shadow: null,
    },

    wordSpacingRatio: 0.012,
    wordsPerLine: 0,

    activeWord: {
      color: '#111111',
      fontWeight: '700',
      background: null,   // NO per-word background for Ali Abdaal
    },

    inactiveWord: {
      color: '#9CA3AF',   // gray
      fontWeight: '400',
      background: null,
    },
  },
};

/** Map from the old captionThemes.js key → new descriptor id (they are identical here). */
export const getTemplateDescriptor = (themeKey) =>
  TEMPLATE_DESCRIPTORS[themeKey] || TEMPLATE_DESCRIPTORS.classic;

/** Merges user overrides (from subtitle.style) into the template descriptor */
export const applyStyleOverrides = (template, st) => {
  if (!st) return template;

  const result = {
    ...template,
    container: { ...template.container },
    text: { ...template.text },
    activeWord: { ...template.activeWord },
    inactiveWord: { ...template.inactiveWord }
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
    // Most themes use the base text color for both active/inactive unless specifically designed otherwise
    if (template.id !== 'aliAbdaal') {
      result.activeWord.color = st.color;
      result.inactiveWord.color = st.color;
    }
  }

  if (st.stroke) {
    if (!result.text.stroke) {
      result.text.stroke = { widthRatio: 0.003 }; // enable stroke if it was null
    }
    result.text.stroke.color = st.stroke;
  }

  return result;
};
