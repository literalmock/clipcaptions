/**
 * CaptionListPanel.jsx
 *
 * Kalakar-style caption list.
 * - Right-click word → context menu: Emphasize | Spotlight | Edit | Split | Previous Line | Next Line | Delete
 * - Double-click word → blue selection highlight (shows which word is targeted)
 * - Previous Line: moves words[0..wordIdx] into the PREVIOUS caption block (timing resynced)
 * - Next Line: moves words[wordIdx..end] into the NEXT caption block (timing resynced)
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Search, Settings2, ChevronDown, Pencil, Plus, RefreshCw,
  Trash2, PanelLeftClose, PanelLeftOpen, Zap, Sparkles,
  Scissors, ChevronUp, ChevronDown as ChevronDn, Edit3,
} from 'lucide-react';

const fmt = (s) => {
  const m   = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
};

/* ── Word effect color map ── */
const EFFECT_STYLE = {
  emphasize: { bg: 'rgba(163,255,18,0.18)', border: '1.5px solid #a3ff12', color: '#a3ff12', dot: '#a3ff12' },
  spotlight: { bg: 'rgba(251,191,36,0.18)', border: '1.5px solid #fbbf24', color: '#fbbf24', dot: '#fbbf24' },
};

/* ════════════════════════════════════════════════════════════
   CONTEXT MENU
════════════════════════════════════════════════════════════ */
const ContextMenu = ({
  x, y, word, wordIdx, sub,
  onClose, onUpdateSubtitle, onSelectSubtitle, onEditClick, onDelete,
  onMergeToPrev, onMergeToNext,
}) => {
  const ref = useRef(null);

  useEffect(() => {
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    const onKey  = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown',   onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown',   onKey);
    };
  }, [onClose]);

  /* Toggle word-level effect */
  const setWordEffect = useCallback((effect) => {
    const newWords = (sub.words || []).map((w, i) =>
      i === wordIdx ? { ...w, effect: w.effect === effect ? null : effect } : w
    );
    onUpdateSubtitle(sub.id, { words: newWords });
    onClose();
  }, [sub, wordIdx, onUpdateSubtitle, onClose]);

  /* Split caption at wordIdx */
  const handleSplit = useCallback(() => {
    if (!sub.words || wordIdx <= 0) { onClose(); return; }
    const wordsA = sub.words.slice(0, wordIdx);
    const wordsB = sub.words.slice(wordIdx);
    onUpdateSubtitle(sub.id, {
      _replaceSplit: [
        { ...sub, end: wordsA[wordsA.length - 1].end, text: wordsA.map(w => w.word).join(' '), words: wordsA },
        { ...sub, id: `${sub.id}_split_${Date.now()}`, start: wordsB[0].start, text: wordsB.map(w => w.word).join(' '), words: wordsB },
      ],
    });
    onClose();
  }, [sub, wordIdx, onUpdateSubtitle, onClose]);

  /* Previous Line: words[0..wordIdx] → previous caption block */
  const handlePrevLine = useCallback(() => {
    onMergeToPrev?.(sub.id, wordIdx);
    onClose();
  }, [sub.id, wordIdx, onMergeToPrev, onClose]);

  /* Next Line: words[wordIdx..end] → next caption block */
  const handleNextLine = useCallback(() => {
    onMergeToNext?.(sub.id, wordIdx);
    onClose();
  }, [sub.id, wordIdx, onMergeToNext, onClose]);

  const isEmphasized = word?.effect === 'emphasize';
  const isSpotlit    = word?.effect === 'spotlight';
  const wordCount    = sub.words?.length ?? 0;

  const menuItems = [
    {
      icon: <Zap size={13} />,
      label: isEmphasized ? '✓ Emphasize' : 'Emphasize',
      sublabel: 'Make this word stand out',
      color: '#a3ff12', active: isEmphasized,
      onClick: () => setWordEffect('emphasize'),
    },
    {
      icon: <Sparkles size={13} />,
      label: isSpotlit ? '✓ Spotlight' : 'Spotlight',
      sublabel: 'Feature for maximum impact',
      color: '#fbbf24', active: isSpotlit,
      onClick: () => setWordEffect('spotlight'),
    },
    { divider: true },
    {
      icon: <Edit3 size={13} />,
      label: 'Edit',
      sublabel: 'Modify the text',
      onClick: () => { onSelectSubtitle(sub.id); onEditClick?.(); onClose(); },
    },
    {
      icon: <Scissors size={13} />,
      label: 'Split',
      sublabel: 'Split caption at this word',
      onClick: handleSplit,
      disabled: !sub.words || wordIdx <= 0,
    },
    { divider: true },
    {
      icon: <ChevronUp size={13} />,
      label: 'Previous Line',
      sublabel: `Merge words up to "${word?.word}" into prev block`,
      onClick: handlePrevLine,
      disabled: wordCount === 0,
    },
    {
      icon: <ChevronDn size={13} />,
      label: 'Next Line',
      sublabel: `Send "${word?.word}" onward into next block`,
      onClick: handleNextLine,
      disabled: wordCount === 0,
    },
    { divider: true },
    {
      icon: <Trash2 size={13} />,
      label: 'Delete',
      sublabel: 'Remove this caption block',
      color: '#f87171',
      onClick: () => { onDelete(sub.id); onClose(); },
    },
  ];

  // Clamp to viewport
  const left = Math.min(x, window.innerWidth  - 218);
  const top  = Math.min(y, window.innerHeight - 360);

  return (
    <div
      ref={ref}
      style={{
        position: 'fixed', left, top, width: 210,
        background: '#1a1a1f',
        border: '1px solid rgba(255,255,255,0.1)',
        borderRadius: 10,
        boxShadow: '0 16px 48px rgba(0,0,0,0.7)',
        zIndex: 9999, overflow: 'hidden', padding: '4px 0',
      }}
    >
      {/* Word chip header */}
      <div style={{ padding: '8px 12px 6px', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        <span style={{ fontSize: 11, color: '#9ca3af' }}>Word</span>
        <span style={{
          marginLeft: 6, fontSize: 12, fontWeight: 600, color: '#fff',
          background: 'rgba(255,255,255,0.08)', padding: '1px 8px', borderRadius: 4,
        }}>
          {word?.word}
        </span>
      </div>

      {menuItems.map((item, i) => {
        if (item.divider) return (
          <div key={i} style={{ height: 1, background: 'rgba(255,255,255,0.06)', margin: '3px 0' }} />
        );
        return (
          <button
            key={i}
            onClick={item.disabled ? undefined : item.onClick}
            disabled={item.disabled}
            style={{
              display: 'flex', alignItems: 'center', gap: 10,
              width: '100%', padding: '7px 12px',
              background: item.active ? 'rgba(255,255,255,0.06)' : 'none',
              border: 'none', cursor: item.disabled ? 'not-allowed' : 'pointer',
              color: item.disabled ? '#4b5563' : (item.color || '#e5e7eb'),
              fontSize: 12, textAlign: 'left', transition: 'background 0.12s',
            }}
            onMouseEnter={e => { if (!item.disabled) e.currentTarget.style.background = 'rgba(255,255,255,0.08)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = item.active ? 'rgba(255,255,255,0.06)' : 'none'; }}
          >
            <span style={{ opacity: item.disabled ? 0.35 : 1 }}>{item.icon}</span>
            <span style={{ flex: 1 }}>
              <span style={{ display: 'block', fontWeight: 500 }}>{item.label}</span>
              {item.sublabel && (
                <span style={{ fontSize: 10, color: '#6b7280', display: 'block', marginTop: 1 }}>
                  {item.sublabel}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
};

/* ════════════════════════════════════════════════════════════
   MAIN COMPONENT
════════════════════════════════════════════════════════════ */
const CaptionListPanel = ({
  subtitles = [],
  selectedId,
  activeSubtitle,
  activeWordIndex,
  videoRef,
  onSelectSubtitle,
  onAddSubtitle,
  onDelete,
  onRetranscribe,
  retranscribing = false,
  onEditClick,
  onUpdateSubtitle,
  onMergeToPrev,
  onMergeToNext,
  onRemovePunctuation,
  onRemoveEmphasis,
  onRemoveGaps,
  onRechunk,
  collapsed,
  onToggleCollapse,
}) => {
  const listRef         = useRef(null);
  const toolsBtnRef     = useRef(null);
  const toolsDropRef    = useRef(null);
  const rechunkTimer    = useRef(null);
  const [contextMenu,   setContextMenu]  = useState(null);
  const [editingId,     setEditingId]    = useState(null);
  const [draft,         setDraft]        = useState('');
  const [hoveredWord,   setHoveredWord]  = useState(null);
  const [toolsOpen,     setToolsOpen]    = useState(false);
  const [toolsPos,      setToolsPos]     = useState({ top: 0, left: 0 });
  const [maxWords,      setMaxWords]     = useState(4);
  const [maxChars,      setMaxChars]     = useState(24);
  const [linesPerBlock, setLinesPerBlock] = useState(1);
  // Persistent ON/OFF toggle state for each action (supports undo when untoggled)
  const [activeTools, setActiveTools] = useState({ punctuation: false, emphasis: false, gaps: false });

  const toggleTool = (key, fn) => {
    const next = !activeTools[key];
    fn?.(next);                                              // apply or restore immediately
    setActiveTools(prev => ({ ...prev, [key]: next }));     // then update toggle UI
  };

  // Debounced rechunk — fires 700ms after the last display-setting change
  const triggerRechunk = (overrides = {}) => {
    if (!onRechunk) return;
    clearTimeout(rechunkTimer.current);
    rechunkTimer.current = setTimeout(() => {
      onRechunk({
        maxWords:      overrides.maxWords      ?? maxWords,
        maxChars:      overrides.maxChars      ?? maxChars,
        linesPerBlock: overrides.linesPerBlock ?? linesPerBlock,
      });
    }, 700);
  };

  /* Auto-scroll active block into view */
  useEffect(() => {
    if (!activeSubtitle || !listRef.current) return;
    const el = listRef.current.querySelector('.caption-item.active');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [activeSubtitle?.id]);

  /* Close Tools dropdown on outside click / Escape */
  useEffect(() => {
    if (!toolsOpen) return;
    const onDown = (e) => {
      // Keep open if clicking the trigger button or anywhere inside the dropdown
      if (toolsBtnRef.current?.contains(e.target)) return;
      if (toolsDropRef.current?.contains(e.target)) return;
      setToolsOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setToolsOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [toolsOpen]);

  const openTools = () => {
    if (toolsOpen) { setToolsOpen(false); return; }
    const rect = toolsBtnRef.current?.getBoundingClientRect();
    if (rect) {
      setToolsPos({
        top:  rect.bottom + 6,
        left: Math.max(8, rect.left), // never go off left edge
      });
    }
    setToolsOpen(true);
  };


  const handleWordRightClick = useCallback((e, word, wordIdx, sub) => {
    e.preventDefault();
    e.stopPropagation();
    // Pin the hover highlight before the menu opens (mouseLeave fires on the word
    // as the pointer moves to the menu, which would normally clear it)
    setHoveredWord({ subId: sub.id, wordIdx });
    setContextMenu({ x: e.clientX, y: e.clientY, word, wordIdx, sub });
  }, []);

  const handleWordMouseEnter = useCallback((wordIdx, sub) => {
    setHoveredWord({ subId: sub.id, wordIdx });
  }, []);

  // Only clear hover when no context menu is open; if the menu IS open the
  // mouseLeave fires as the pointer crosses into the menu — we want to keep
  // the word highlighted until the user dismisses the menu.
  const handleWordMouseLeave = useCallback(() => {
    setContextMenu(prev => {
      if (prev) return prev;      // menu open — don't clear hover
      setHoveredWord(null);
      return prev;
    });
  }, []);

  // When the menu closes, also clear the pinned hover highlight
  const beginEdit = useCallback((sub) => {
    setEditingId(sub.id);
    setDraft(sub.text);
  }, []);

  const commitEdit = useCallback((sub) => {
    setEditingId(null);
    const next = draft.trim();
    if (next && next !== sub.text) onUpdateSubtitle(sub.id, { text: next });
  }, [draft, onUpdateSubtitle]);

  const closeMenu = useCallback(() => {
    setContextMenu(null);
    setHoveredWord(null);
  }, []);

  return (
    <div className="caption-list-panel">

      {/* ── Header ── */}
      <div className="caption-list-header">
        <button className="icon-btn" title={collapsed ? 'Expand' : 'Collapse'} onClick={onToggleCollapse} style={{ flexShrink: 0 }}>
          {collapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
        </button>

        {!collapsed && (
          <>
            <h2 style={{ flex: 1 }}>Captions</h2>
            <div className="caption-list-actions">
              <button className="icon-btn" title="Search captions"><Search size={14} /></button>

              {/* ── Tools button ── */}
              <button
                ref={toolsBtnRef}
                className={`caption-tools-btn ${toolsOpen ? 'active' : ''}`}
                title="Caption tools"
                onClick={openTools}
                style={toolsOpen ? { background: 'rgba(139,92,246,0.15)', borderColor: 'rgba(139,92,246,0.5)', color: '#a78bfa' } : undefined}
              >
                <Settings2 size={12} /><span>Tools</span>
                <ChevronDown size={11} style={{ transform: toolsOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
              </button>

              <button className="icon-btn" title="Re-transcribe" onClick={onRetranscribe} disabled={retranscribing}
                style={{ color: retranscribing ? 'var(--accent)' : undefined }}>
                <RefreshCw size={13} style={retranscribing ? { animation: 'spin 1s linear infinite' } : undefined} />
              </button>
              <button className="icon-btn" title="Add caption" onClick={onAddSubtitle} style={{ color: 'var(--accent)' }}>
                <Plus size={15} />
              </button>
            </div>
          </>
        )}
      </div>

      {/* ── Hint strip ── */}
      {!collapsed && (
        <div style={{ display: 'flex', gap: 8, padding: '5px 10px', borderBottom: '1px solid var(--border)', flexShrink: 0, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 10, color: '#6b7280' }}>Hover a word to select · Right-click for effects</span>
          <span style={{ fontSize: 10, color: '#a3ff12', display: 'flex', alignItems: 'center', gap: 3 }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#a3ff12', display: 'inline-block' }} /> Emphasize
          </span>
          <span style={{ fontSize: 10, color: '#fbbf24', display: 'flex', alignItems: 'center', gap: 3 }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#fbbf24', display: 'inline-block' }} /> Spotlight
          </span>
        </div>
      )}

      {/* ── Scrollable list ── */}
      <div className="caption-list-scroll" ref={listRef}>
        {subtitles.length === 0 && (
          <div style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center',
            justifyContent: 'center', height: '100%', gap: 10, padding: 32,
            color: 'var(--text-muted)', textAlign: 'center',
          }}>
            <Settings2 size={28} strokeWidth={1.25} />
            <p style={{ fontSize: 13, lineHeight: 1.5, margin: 0 }}>
              No captions yet.<br />Upload a video or add a block.
            </p>
          </div>
        )}

        {subtitles.map((sub, idx) => {
          const isActive   = activeSubtitle?.id === sub.id;
          const isSelected = selectedId === sub.id;
          const words      = Array.isArray(sub.words) && sub.words.length > 0 ? sub.words : null;

          return (
            <div
              key={sub.id || idx}
              className={`caption-item ${isActive ? 'active' : ''}`}
              style={isSelected && !isActive ? { background: 'var(--bg-tertiary)' } : undefined}
              onClick={() => {
                onSelectSubtitle(sub.id);
                if (videoRef?.current) videoRef.current.currentTime = sub.start;
              }}
            >
              {/* Number badge */}
              <div className={`caption-number ${isActive ? 'active' : ''}`} style={{ width: 22, height: 22, fontSize: 10 }}>
                {isActive && <span className="active-dot" />}
                {idx + 1}
              </div>

              {/* Text + timing */}
              <div style={{ flex: 1, minWidth: 0 }}>
                {editingId === sub.id ? (
                  <textarea
                    className="caption-edit-field"
                    autoFocus
                    rows={2}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={() => commitEdit(sub)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitEdit(sub); }
                      if (e.key === 'Escape') { e.preventDefault(); setEditingId(null); }
                    }}
                  />
                ) : (
                <div className="caption-text-body" style={{ flexWrap: 'wrap', gap: '2px 0', userSelect: 'none' }}
                     onDoubleClick={(e) => { e.stopPropagation(); beginEdit(sub); }}>
                  {words
                    ? words.map((w, wi) => {
                        const isCurrent  = isActive && wi === activeWordIndex;
                        const isSpoken   = isActive && wi < activeWordIndex;
                        const eff        = w.effect;
                        const effStyle   = eff ? EFFECT_STYLE[eff] : null;
                        const isHovered  = hoveredWord?.subId === sub.id && hoveredWord?.wordIdx === wi;

                        return (
                          <span
                            key={wi}
                            title="Right-click for effects"
                            onMouseEnter={() => handleWordMouseEnter(wi, sub)}
                            onMouseLeave={handleWordMouseLeave}
                            onContextMenu={(e) => handleWordRightClick(e, w, wi, sub)}
                            style={{
                              display: 'inline-block',
                              cursor: 'context-menu',
                              borderRadius: 4,
                              padding: (effStyle || isHovered) ? '0px 4px' : '0 1px',
                              marginRight: 2,
                              fontSize: 12,
                              lineHeight: '20px',
                              fontWeight: isCurrent ? 700 : effStyle ? 600 : 400,
                              color: isCurrent
                                ? 'var(--accent)'
                                : isSpoken
                                ? 'var(--text-secondary)'
                                : effStyle
                                ? effStyle.color
                                : isHovered
                                ? '#60a5fa'
                                : 'var(--text-primary)',
                              background: isHovered && !effStyle
                                ? 'rgba(96,165,250,0.12)'
                                : effStyle
                                ? effStyle.bg
                                : 'none',
                              border: isHovered && !effStyle
                                ? '1.5px solid rgba(96,165,250,0.5)'
                                : effStyle
                                ? effStyle.border
                                : '1.5px solid transparent',
                              boxShadow: isHovered && !effStyle
                                ? '0 0 6px rgba(96,165,250,0.25)'
                                : 'none',
                              transition: 'all 0.1s',
                              position: 'relative',
                            }}
                          >
                            {/* Effect dot */}
                            {effStyle && (
                              <span style={{
                                position: 'absolute', top: -3, right: -3,
                                width: 5, height: 5, borderRadius: '50%',
                                background: effStyle.dot,
                                boxShadow: `0 0 4px ${effStyle.dot}`,
                              }} />
                            )}

                            {w.word}
                          </span>
                        );
                      })
                    : <span style={{ fontSize: 12 }}>{sub.text}</span>
                  }
                </div>
                )}
                <div className="caption-time-badge">{fmt(sub.start)} → {fmt(sub.end)}</div>
              </div>

              {/* Action buttons */}
              <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                <button
                  className="caption-edit-btn"
                  title="Edit text (or double-click)"
                  onClick={(e) => { e.stopPropagation(); onSelectSubtitle(sub.id); onEditClick?.(); beginEdit(sub); }}
                >
                  <Pencil size={12} />
                </button>
                {typeof onDelete === 'function' && (
                  <button
                    className="caption-edit-btn"
                    title="Delete caption"
                    onClick={(e) => { e.stopPropagation(); onDelete(sub.id); }}
                    style={{ color: 'var(--text-muted)' }}
                    onMouseEnter={e => (e.currentTarget.style.color = '#f87171')}
                    onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-muted)')}
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Context menu ── */}
      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          word={contextMenu.word}
          wordIdx={contextMenu.wordIdx}
          sub={contextMenu.sub}
          onClose={closeMenu}
          onUpdateSubtitle={onUpdateSubtitle}
          onSelectSubtitle={onSelectSubtitle}
          onEditClick={() => { onEditClick?.(); beginEdit(contextMenu.sub); }}
          onDelete={onDelete}
          onMergeToPrev={onMergeToPrev}
          onMergeToNext={onMergeToNext}
        />
      )}

      {/* ── Tools dropdown (fixed position — escapes overflow:hidden) ── */}
      {toolsOpen && (
        <div
          ref={toolsDropRef}
          style={{
            position: 'fixed',
            top: toolsPos.top,
            left: toolsPos.left,
            width: 280,
            zIndex: 9000,
            background: '#18181c',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: 12,
            boxShadow: '0 20px 60px rgba(0,0,0,0.8)',
            overflow: 'hidden',
          }}
        >
          {/* DISPLAY SETTINGS */}
          <div style={{ padding: '8px 14px 6px', fontSize: 9, fontWeight: 700, color: '#6b7280', letterSpacing: '0.08em', textTransform: 'uppercase', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
            Display Settings
          </div>
          <div style={{ padding: '10px 14px 14px', display: 'flex', gap: 10, borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
            {/* Words per line */}
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 10, color: '#9ca3af', marginBottom: 5 }}>Words</div>
              <select
                value={maxWords}
                onChange={e => { const v = Number(e.target.value); setMaxWords(v); triggerRechunk({ maxWords: v }); }}
                style={{ width: '100%', background: '#0f0f13', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 6, padding: '5px 6px', color: '#fff', fontSize: 12 }}
              >
                {[2, 3, 4, 5, 6, 8, 10].map(n => <option key={n} value={n}>{n} Words</option>)}
              </select>
            </div>
            {/* Max Chars */}
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 10, color: '#9ca3af', marginBottom: 5 }}>Max Chars</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="number" min={0} max={120} value={maxChars}
                  onChange={e => { const v = Number(e.target.value); setMaxChars(v); triggerRechunk({ maxChars: v }); }}
                  style={{ width: '100%', background: '#0f0f13', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 6, padding: '5px 6px', color: '#fff', fontSize: 12, textAlign: 'center' }}
                />
                <button onClick={() => { setMaxChars(24); triggerRechunk({ maxChars: 24 }); }} style={{ color: '#6b7280', fontSize: 13, background: 'none', border: 'none', cursor: 'pointer', flexShrink: 0 }}>⟳</button>
              </div>
            </div>
            {/* Lines per block */}
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 10, color: '#9ca3af', marginBottom: 5 }}>Lines</div>
              <select
                value={linesPerBlock}
                onChange={e => { const v = Number(e.target.value); setLinesPerBlock(v); triggerRechunk({ linesPerBlock: v }); }}
                style={{ width: '100%', background: '#0f0f13', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 6, padding: '5px 6px', color: '#fff', fontSize: 12 }}
              >
                <option value={1}>1 Line</option>
                <option value={2}>2 Lines</option>
                <option value={3}>3 Lines</option>
              </select>
            </div>
          </div>

          {/* ACTIONS */}
          <div style={{ padding: '8px 14px 4px', fontSize: 9, fontWeight: 700, color: '#6b7280', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
            Actions
          </div>
          {[
            { key: 'punctuation', label: 'Remove Punctuation',     sublabel: 'Strip all punctuation for a cleaner, minimal look',        fn: onRemovePunctuation },
            { key: 'emphasis',    label: 'Remove Emphasis',         sublabel: 'Remove all text emphasis for uniform appearance',           fn: onRemoveEmphasis },
            { key: 'gaps',        label: 'Remove Gaps in Captions', sublabel: 'Eliminate gaps between captions for seamless flow',         fn: onRemoveGaps },
          ].map(({ key, label, sublabel, fn }) => {
            const isOn = activeTools[key];
            return (
              <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderTop: '1px solid rgba(255,255,255,0.04)' }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, color: isOn ? '#e5e7eb' : '#e5e7eb', fontWeight: 500 }}>{label}</div>
                  <div style={{ fontSize: 10, color: '#6b7280', marginTop: 2, lineHeight: 1.4 }}>{sublabel}</div>
                </div>
                {/* Toggle pill */}
                <button
                  onClick={() => toggleTool(key, fn)}
                  title={isOn ? `Undo: ${label}` : `Apply: ${label}`}
                  style={{
                    flexShrink: 0, width: 42, height: 24, borderRadius: 12,
                    background: isOn ? '#7c3aed' : 'rgba(255,255,255,0.08)',
                    border: isOn ? '1px solid #7c3aed' : '1px solid rgba(255,255,255,0.14)',
                    cursor: 'pointer', position: 'relative', transition: 'all 0.2s',
                  }}
                >
                  <span style={{
                    position: 'absolute', top: 4, left: isOn ? 21 : 4,
                    width: 14, height: 14, borderRadius: '50%', background: '#fff',
                    transition: 'left 0.22s', boxShadow: '0 1px 3px rgba(0,0,0,0.4)',
                  }} />
                </button>
              </div>
            );
          })}

          <div style={{ padding: '7px 12px', borderTop: '1px solid rgba(255,255,255,0.06)', fontSize: 10, color: '#4b5563', fontStyle: 'italic' }}>
            Actions are applied to all captions immediately.
          </div>
        </div>
      )}
    </div>
  );
};

export default CaptionListPanel;
