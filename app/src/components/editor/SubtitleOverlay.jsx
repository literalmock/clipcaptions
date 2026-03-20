//dead code
import { useEffect, useRef, useState, useMemo, memo } from 'react';

import { CAPTION_THEMES } from '../../utils/captionThemes';
import { getEffectClassName } from '../../utils/textEffects';

const SAFE_AREA_X = 0.08;
const SAFE_AREA_Y = 0.08;

// Configurable OFFSET to compensate for video visual lag
const OFFSET = 0.08;

const clamp = (value, min, max) => {
  if (max <= min) return (min + max) / 2;
  return Math.min(max, Math.max(min, value));
};

/**
 * Ensures words exist to avoid crashes
 */
const fallbackWords = (subtitle) => {
  const tokens = String(subtitle?.text || '').split(/\s+/).filter(Boolean);
  const start = Number(subtitle?.start) || 0;
  const end = Math.max(start + 0.2, Number(subtitle?.end) || start + 0.2);
  const duration = end - start;
  return tokens.map((word, i) => ({
    word,
    start: start + (duration * i) / Math.max(tokens.length, 1),
    end: i === tokens.length - 1
      ? end
      : start + (duration * (i + 1)) / Math.max(tokens.length, 1),
  }));
};

/**
 * Modular function: Locates the active word using O(log n) binary search.
 * Extremely efficient for instant recovery after large video seeks/scrubbing.
 */
const binarySearchIndex = (words, time) => {
  let left = 0;
  let right = words.length - 1;
  let idx = -1;

  while (left <= right) {
    const mid = Math.floor((left + right) / 2);
    if (time >= words[mid].start) {
      idx = mid;
      left = mid + 1; // Try to push further right if multiple words exist at exact time boundary
    } else {
      right = mid - 1;
    }
  }
  return Math.max(0, idx); // Guarantee first word is instantly highlighted to kill perceived lag
};

/**
 * Custom Hook: useWordSync
 * Fully detaches the fast-loop word highlighting logic from the parent React tree
 * to ensure hyper-performant O(1) checks per frame on the video instance.
 */
const useWordSync = (words, videoRef) => {
  const [activeIndex, setActiveIndex] = useState(-1);
  const pointerRef = useRef(-1);

  // Keep an immutable reference to words memory so rAF loop doesn't go stale
  const wordsRef = useRef(words);
  useEffect(() => {
    wordsRef.current = words;
    // On new subtitle arriving, instantly recalculate index so it doesn't flicker
    if (videoRef.current) {
      pointerRef.current = binarySearchIndex(words, videoRef.current.currentTime + OFFSET);
      setActiveIndex(pointerRef.current);
    }
  }, [words, videoRef]);

  useEffect(() => {
    const video = videoRef?.current;
    if (!video) return;

    let rafId;
    let lastTime = video.currentTime;

    const handleSeek = (t) => {
      const idx = binarySearchIndex(wordsRef.current, t);
      if (idx !== pointerRef.current) {
        pointerRef.current = idx;
        setActiveIndex(idx);
      }
    };

    const updateWordPointer = (t) => {
      let idx = pointerRef.current;
      const wList = wordsRef.current;
      if (!wList || wList.length === 0) return;

      // Ensure we have a valid starting point
      if (idx === -1) {
        if (t >= wList[0].start) handleSeek(t);
        return;
      }

      // Check if we advanced past the current word (O(1) update)
      const currentWord = wList[idx];
      if (currentWord && t > currentWord.end) {
        // Increment iteratively (handles fast playback)
        let advanced = false;
        while (idx < wList.length - 1 && t > wList[idx].end) {
          if (t >= wList[idx + 1].start && t <= wList[idx + 1].end) {
            idx++;
            advanced = true;
            break;
          } else if (t < wList[idx + 1].start) {
            // We are in a gap between words. DO NOT clear the index. 
            // Hold the highlight on the current word until the next word strictly starts!
            advanced = true;
            break;
          }
          idx++;
          advanced = true;
        }

        if (idx >= wList.length) idx = wList.length - 1; // Keep last word highlighted

        if (advanced && idx !== pointerRef.current) {
          pointerRef.current = idx;
          setActiveIndex(idx);
        }
      } else if (currentWord && t < currentWord.start) {
        // We drifted backwards
        handleSeek(t);
      }
    };

    const tick = () => {
      const currentVideoTime = video.currentTime;
      const playbackRate = video.playbackRate || 1;

      // Scale visual-buffer offset based on playback speed (playback interpolation)
      const t = currentVideoTime + (OFFSET * playbackRate);

      // If time jumps abnormally (user clicked timeline), do a full O(log N) Seek
      if (Math.abs(currentVideoTime - lastTime) > 0.5) {
        handleSeek(t);
      } else {
        updateWordPointer(t); // Standard O(1) increment
      }

      lastTime = currentVideoTime;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [videoRef]);

  return activeIndex;
};

/**
 * Modular function: Renders the precise text DOM elements based on Theme and active state.
 * Only triggers UI diffing when local state [activeWordIdx] changes, not every frame.
 */
const renderCaptions = (lines, theme, themeKey, activeWordIdx, baseLineStyle, textColor, strokeColor, strokeWidth, fontScale, effectKey) => {
  return lines.map((lineWords, lineIdx) => {
    const baseBoxStyle = theme.background
      ? {
        background: theme.background,
        padding: `${Math.round(5 * fontScale)}px ${Math.round(12 * fontScale)}px`,
        borderRadius: `${Math.round(8 * fontScale)}px`,
        boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
      }
      : {};

    const baseShadow = theme.background
      ? 'none'
      : [
        '0 0 6px rgba(0,0,0,0.98)',
        '0 0 18px rgba(0,0,0,0.9)',
        '0 4px 14px rgba(0,0,0,0.75)',
      ].join(', ');

    return (
      <div key={lineIdx} style={{ ...baseLineStyle, ...baseBoxStyle, display: 'flex', flexWrap: 'nowrap', justifyContent: 'center' }}>
        {lineWords.map((w, wIdx) => {
          let globalIdx = wIdx;
          if (theme.wordSplit) {
            globalIdx = lineIdx * (theme.wordsPerLine || 2) + wIdx;
          }

          const isActive = globalIdx === activeWordIdx;
          let wordColor = textColor;
          let transform = 'scale(1)';
          let textShadow = baseShadow;

          if (themeKey === 'viral') {
            wordColor = isActive ? '#FFE600' : '#FFFFFF';
            if (isActive) {
              transform = 'scale(1.1)';
              textShadow = '0 0 10px rgba(255,230,0,0.7), ' + baseShadow;
            }
          } else if (themeKey === 'mrbeast') {
            wordColor = isActive ? '#00FF00' : '#FFFFFF';
            if (isActive) {
              transform = 'scale(1.05)';
              textShadow = '0 0 15px rgba(0,255,0,0.6), ' + baseShadow;
            }
          } else {
            if (isActive) transform = 'scale(1.05)';
          }

          const isWordPop = effectKey === 'wordPop' && isActive;
          const isHighlightSweep = effectKey === 'highlightSweep' && isActive;

          return (
            <span
              key={wIdx}
              className={`caption-word ${isWordPop ? 'caption-word--pop' : ''} ${isHighlightSweep ? 'caption-word--sweep' : ''}`}
              style={{
                display: 'inline-block',
                color: wordColor,
                transform,
                textShadow,
                WebkitTextStroke: strokeWidth > 0 ? `${strokeWidth}px ${strokeColor}` : 'none',
                paintOrder: 'stroke fill',
                marginRight: wIdx < lineWords.length - 1 ? '0.3em' : '0',
                transition: 'transform 0.15s cubic-bezier(0.175, 0.885, 0.32, 1.275), color 0.1s ease',
                willChange: 'transform, color',
              }}
            >
              {w.word}
            </span>
          );
        })}
      </div>
    );
  });
};

const SubtitleOverlay = ({
  subtitle,
  containerWidth,
  containerHeight,
  fontScale = 1,
  onUpdateStyle,
  videoRef,      // <-- directly accesses video element for zero-lag time checking
}) => {
  const dragRef = useRef(null);
  const pointerStart = useRef(null);

  if (!subtitle) return null;

  const st = subtitle.style || {};
  const themeKey = st.theme || 'classic';
  const theme = CAPTION_THEMES[themeKey] || CAPTION_THEMES.classic;
  const isAliAbdaal = themeKey === 'aliAbdaal';

  const fontSize = Math.max(10, Math.round((st.fontSize ?? theme.fontSize) * fontScale));
  const strokeWidth = Math.max(0, (theme.strokeWidth ?? 2) * fontScale);
  const textColor = st.color ?? theme.color;
  const strokeColor = st.stroke ?? theme.stroke;
  const fontFamily = st.fontFamily
    ? `"${st.fontFamily}", ${theme.fontFamily}`
    : theme.fontFamily;

  const position = st.position || 'bottom';
  const safeInsetX = Math.max(14, containerWidth * SAFE_AREA_X);
  const safeInsetY = Math.max(14, containerHeight * SAFE_AREA_Y);
  const overlayWidth = Math.max(0, containerWidth - safeInsetX * 2);
  const maxOverlayHeight = Math.max(0, containerHeight - safeInsetY * 2);
  const centerX = (st.xPct ?? 0.5) * containerWidth;
  const centerY = (st.yPct ?? 0.9) * containerHeight;

  // Render text effects
  const effectKey = subtitle.effect || 'fade';
  const effectClass = getEffectClassName(effectKey);

  // Compile words array safely inside functional context
  const wordsList = useMemo(() => {
    let list = Array.isArray(subtitle?.words) && subtitle.words.length > 0
      ? subtitle.words
      : fallbackWords(subtitle);
    if (theme.textTransform === 'uppercase') {
      list = list.map((w) => ({ ...w, word: w.word.toUpperCase() }));
    }
    return list;
  }, [subtitle, theme.textTransform]);

  // Hook directly coordinates with video instance (via rAF) avoiding global React tree renders
  const activeWordIdx = useWordSync(wordsList, videoRef);

  // Grouping logic (Lines)
  const lines = useMemo(() => {
    const structuredLines = [];
    if (isAliAbdaal || !theme.wordSplit) {
      structuredLines.push(wordsList);
    } else {
      const wpl = theme.wordsPerLine || 2;
      for (let i = 0; i < wordsList.length; i += wpl) {
        structuredLines.push(wordsList.slice(i, i + wpl));
      }
    }
    return structuredLines;
  }, [wordsList, isAliAbdaal, theme.wordSplit, theme.wordsPerLine]);

  const onPointerDown = (e) => {
    e.stopPropagation();
    e.preventDefault();
    const node = dragRef.current;
    const parent = node?.parentElement;
    if (!node || !parent) return;
    const rect = node.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    dragRef.current?.setPointerCapture(e.pointerId);
    pointerStart.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      centerX: rect.left - parentRect.left + rect.width / 2,
      centerY: rect.top - parentRect.top + rect.height / 2,
      boxWidth: rect.width,
      boxHeight: rect.height,
    };
  };

  const onPointerMove = (e) => {
    if (!pointerStart.current) return;
    const dx = e.clientX - pointerStart.current.clientX;
    const dy = e.clientY - pointerStart.current.clientY;
    const nextCenterX = pointerStart.current.centerX + dx;
    const nextCenterY = pointerStart.current.centerY + dy;
    const minCenterX = safeInsetX + pointerStart.current.boxWidth / 2;
    const maxCenterX = containerWidth - safeInsetX - pointerStart.current.boxWidth / 2;
    const minCenterY = safeInsetY + pointerStart.current.boxHeight / 2;
    const maxCenterY = containerHeight - safeInsetY - pointerStart.current.boxHeight / 2;
    onUpdateStyle(subtitle.id, {
      position: 'custom',
      xPct: clamp(nextCenterX, minCenterX, maxCenterX) / containerWidth,
      yPct: clamp(nextCenterY, minCenterY, maxCenterY) / containerHeight,
    });
  };

  const onPointerUp = () => { pointerStart.current = null; };

  const wrapperStyle = {
    position: 'absolute',
    left: position === 'custom' ? centerX : containerWidth / 2,
    maxWidth: isAliAbdaal ? 'none' : `${overlayWidth}px`,
    width: 'max-content',
    textAlign: 'center',
    cursor: 'grab',
    pointerEvents: 'auto',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: `${Math.max(4, Math.round(6 * fontScale))}px`,
    touchAction: 'none',
    overflow: 'visible',
    maxHeight: `${Math.min(maxOverlayHeight, containerHeight * 0.42)}px`,
  };

  if (position === 'top') {
    wrapperStyle.top = centerY;
    wrapperStyle.transform = 'translate(-50%, 0)';
  } else if (position === 'middle') {
    wrapperStyle.top = centerY;
    wrapperStyle.transform = 'translate(-50%, -50%)';
  } else if (position === 'custom') {
    wrapperStyle.top = centerY;
    wrapperStyle.transform = 'translate(-50%, -50%)';
  } else {
    wrapperStyle.bottom = Math.max(0, containerHeight - centerY);
    wrapperStyle.transform = 'translate(-50%, 0)';
  }

  const baseLineStyle = {
    fontFamily,
    fontSize: `${fontSize}px`,
    fontWeight: theme.fontWeight || '700',
    textAlign: 'center',
    letterSpacing: theme.letterSpacing || '0px',
    lineHeight: 1.3,
    display: 'block',
    userSelect: 'none',
    whiteSpace: isAliAbdaal ? 'nowrap' : 'normal',
    wordBreak: 'normal',
  };

  // ALI ABDAAL THEME - White box, clean black text
  if (isAliAbdaal) {
    const boxRadius = Math.round((theme.backgroundRadius ?? 8) * fontScale);
    const boxPadV = Math.round(14 * fontScale);
    const boxPadH = Math.round(24 * fontScale);
    const activeColor = theme.activeColor || '#111111';
    const secondaryColor = theme.secondaryColor || '#9CA3AF';

    return (
      <div
        ref={dragRef}
        style={wrapperStyle}
        className={`subtitle-overlay-container ${effectClass}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: `${boxRadius}px`,
            padding: `${boxPadV}px ${boxPadH}px`,
            boxShadow: '0 4px 24px rgba(0,0,0,0.18)',
            display: 'inline-block',
          }}
        >
          <span style={{ ...baseLineStyle }}>
            {wordsList.map((w, i) => {
              const isSpoken = activeWordIdx === -1 ? false : i <= activeWordIdx;
              const isWordPop = effectKey === 'wordPop' && isSpoken;
              return (
                <span
                  key={i}
                  className={`caption-word ${isWordPop ? 'caption-word--pop' : ''} ${isSpoken ? 'caption-word--ali-active' : ''}`}
                  style={{
                    display: 'inline-block',
                    marginRight: i < wordsList.length - 1 ? '0.3em' : '0',
                    color: isSpoken ? activeColor : secondaryColor,
                    fontWeight: isSpoken ? '700' : '400',
                    transition: 'color 0.1s ease, font-weight 0.1s ease',
                  }}
                >
                  {w.word}
                </span>
              );
            })}
          </span>
        </div>
      </div>
    );
  }

  // STANDARD TIKTOK/REELS THEMES
  return (
    <div
      ref={dragRef}
      style={wrapperStyle}
      className={`subtitle-overlay-container ${effectClass}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {renderCaptions(
        lines, theme, themeKey, activeWordIdx,
        baseLineStyle, textColor, strokeColor, strokeWidth, fontScale, effectKey
      )}
    </div>
  );
};

export default memo(SubtitleOverlay);
