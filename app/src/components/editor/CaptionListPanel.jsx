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
  Settings2, ChevronDown, Pencil, Plus, RefreshCw,
  Trash2, PanelLeftClose, PanelLeftOpen, Zap, Sparkles,
  Scissors, ChevronUp, ChevronDown as ChevronDn, Edit3,
} from 'lucide-react';
import { shownEffects } from '@caption-engine';
import { splitCaptionAt } from '../../utils/subtitles';
import './captionKeywords.css';

// Caption timing is edited to the hundredth, so it is shown to the hundredth.
const fmt = (s) => {
  const t   = Math.max(0, s || 0);
  const m   = Math.floor(t / 60);
  const sec = (t % 60).toFixed(2).padStart(5, '0');
  return `${m}:${sec}`;
};


/* ════════════════════════════════════════════════════════════
   CONTEXT MENU
════════════════════════════════════════════════════════════ */
const ContextMenu = ({
  x, y, word, wordIdx, sub, autoKeywords = false,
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

  // With automatic keywords on, a word with no effect of its own may be
  // highlighted anyway. Turning a highlight off then stores 'none', so the
  // automatic pick doesn't bring it back.
  const autoPicked = autoKeywords && Boolean(shownEffects(sub.words || [])[wordIdx]?.auto);

  /* Toggle word-level effect */
  const setWordEffect = useCallback((effect) => {
    const on = effect === 'emphasize' ? word?.effect === 'emphasize' || autoPicked : word?.effect === effect;
    // Only an emphasis turned off is kept off ('none'); clearing a spotlight
    // just returns the word to automatic picking.
    const off = autoKeywords && effect === 'emphasize' ? 'none' : null;
    const newWords = (sub.words || []).map((w, i) =>
      i === wordIdx ? { ...w, effect: on ? off : effect } : w
    );
    onUpdateSubtitle(sub.id, { words: newWords });
    onClose();
  }, [sub, word, wordIdx, autoKeywords, autoPicked, onUpdateSubtitle, onClose]);

  /* Split caption at wordIdx */
  const handleSplit = useCallback(() => {
    const halves = splitCaptionAt(sub, wordIdx);
    if (halves) onUpdateSubtitle(sub.id, { _replaceSplit: halves });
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

  const isEmphasized = word?.effect === 'emphasize' || autoPicked;
  const isSpotlit    = word?.effect === 'spotlight';
  const wordCount    = sub.words?.length ?? 0;

  const menuItems = [
    {
      icon: <Zap size={13} />,
      label: isEmphasized ? '✓ Emphasize' : 'Emphasize',
      sublabel: autoPicked ? 'Picked automatically. Click to turn off' : 'Make this word stand out',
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
      color: 'var(--error)',
      onClick: () => { onDelete(sub.id); onClose(); },
    },
  ];

  // Clamp to viewport
  const left = Math.min(x, window.innerWidth  - 218);
  const top  = Math.min(y, window.innerHeight - 360);

  return (
    <div ref={ref} className="cm-menu" style={{ left, top }} role="menu">
      <div className="cm-head">
        <span>Word</span>
        <b>{word?.word}</b>
      </div>

      {menuItems.map((item, i) => {
        if (item.divider) return <div key={i} className="cm-divider" />;
        return (
          <button
            key={i}
            role="menuitem"
            className={`cm-item${item.active ? ' is-on' : ''}`}
            onClick={item.disabled ? undefined : item.onClick}
            disabled={item.disabled}
            style={item.color ? { '--cm-accent': item.color } : undefined}
          >
            <span className="cm-icon">{item.icon}</span>
            <span className="cm-text">
              <b>{item.label}</b>
              {item.sublabel && <span>{item.sublabel}</span>}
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
  autoKeywords = false,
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
        <button className="icon-btn" title={collapsed ? 'Show captions' : 'Hide captions'} aria-label={collapsed ? 'Show captions' : 'Hide captions'} onClick={onToggleCollapse} style={{ flexShrink: 0 }}>
          {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        </button>

        {!collapsed && (
          <>
            <h2 style={{ flex: 1 }}>Captions</h2>
            <div className="caption-list-actions">
              <button
                ref={toolsBtnRef}
                className={`caption-tools-btn${toolsOpen ? ' is-open' : ''}`}
                aria-expanded={toolsOpen}
                onClick={openTools}
              >
                <Settings2 size={13} /><span>Tools</span>
                <ChevronDown size={12} className="caption-tools-chevron" />
              </button>

              <button className="icon-btn" title="Transcribe again" aria-label="Transcribe again" onClick={onRetranscribe} disabled={retranscribing}>
                <RefreshCw size={14} className={retranscribing ? 'ui-spin' : undefined} />
              </button>
              <button className="icon-btn" title="Add caption at the end" aria-label="Add caption" onClick={onAddSubtitle}>
                <Plus size={16} />
              </button>
            </div>
          </>
        )}
      </div>

      {/* ── Hint strip ── */}
      {!collapsed && (
        <div className="caption-hint">
          <span>Right-click a word for effects · double-click to edit</span>
          <span className="caption-hint-fx fx-emphasize"><i />Emphasize</span>
          <span className="caption-hint-fx fx-spotlight"><i />Spotlight</span>
        </div>
      )}

      {/* ── Scrollable list ── */}
      <div className="caption-list-scroll" ref={listRef}>
        {subtitles.length === 0 && (
          <div className="caption-empty">
            <span className="caption-empty-icon"><Plus size={18} /></span>
            <b>No captions yet</b>
            <span>Add one with the + button, or transcribe the video again.</span>
          </div>
        )}

        {subtitles.map((sub, idx) => {
          const isActive   = activeSubtitle?.id === sub.id;
          const isSelected = selectedId === sub.id;
          const words      = Array.isArray(sub.words) && sub.words.length > 0 ? sub.words : null;

          return (
            <div
              key={sub.id || idx}
              className={`caption-item${isActive ? ' active' : ''}${isSelected && !isActive ? ' selected' : ''}`}
              onClick={() => {
                onSelectSubtitle(sub.id);
                if (videoRef?.current) videoRef.current.currentTime = sub.start;
              }}
            >
              {/* Number badge */}
              <div className={`caption-number ${isActive ? 'active' : ''}`}>{idx + 1}</div>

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
                <div className="caption-text-body"
                     onDoubleClick={(e) => { e.stopPropagation(); beginEdit(sub); }}>
                  {words
                    ? (() => { const shown = autoKeywords ? shownEffects(words) : null; return words.map((w, wi) => {
                        const isCurrent  = isActive && wi === activeWordIndex;
                        const isSpoken   = isActive && wi < activeWordIndex;
                        const auto       = Boolean(shown?.[wi].auto);
                        const eff        = shown ? shown[wi].effect : (w.effect === 'none' ? null : w.effect);
                        const isHovered  = hoveredWord?.subId === sub.id && hoveredWord?.wordIdx === wi;

                        return (
                          <span
                            key={wi}
                            className={[
                              'cw',
                              isCurrent && 'is-current',
                              isSpoken && 'is-spoken',
                              isActive && !isCurrent && !isSpoken && 'is-next',
                              isHovered && !eff && 'is-hover',
                              eff && `fx-${eff}`,
                              auto && 'fx-auto',
                            ].filter(Boolean).join(' ')}
                            title={auto ? 'Keyword picked automatically. Right-click to change' : 'Right-click for effects'}
                            onMouseEnter={() => handleWordMouseEnter(wi, sub)}
                            onMouseLeave={handleWordMouseLeave}
                            onContextMenu={(e) => handleWordRightClick(e, w, wi, sub)}
                          >
                            {w.word}
                          </span>
                        );
                      }); })()
                    : <span>{sub.text}</span>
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
                  aria-label="Edit text"
                  onClick={(e) => { e.stopPropagation(); onSelectSubtitle(sub.id); onEditClick?.(); beginEdit(sub); }}
                >
                  <Pencil size={12} />
                </button>
                {typeof onDelete === 'function' && (
                  <button
                    className="caption-edit-btn danger"
                    title="Delete caption"
                    aria-label="Delete caption"
                    onClick={(e) => { e.stopPropagation(); onDelete(sub.id); }}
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
          autoKeywords={autoKeywords}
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
        <div ref={toolsDropRef} className="tm-menu" style={{ top: toolsPos.top, left: toolsPos.left }}>
          <div className="tm-section">How captions are split</div>
          <div className="tm-grid">
            <label className="tm-field">
              <span>Words a line</span>
              <select
                className="prop-select"
                value={maxWords}
                onChange={e => { const v = Number(e.target.value); setMaxWords(v); triggerRechunk({ maxWords: v }); }}
              >
                {[2, 3, 4, 5, 6, 8, 10].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>

            <label className="tm-field">
              <span>Characters</span>
              <input
                className="prop-select"
                type="number" min={0} max={120} value={maxChars}
                onChange={e => { const v = Number(e.target.value); setMaxChars(v); triggerRechunk({ maxChars: v }); }}
              />
            </label>

            <label className="tm-field">
              <span>Lines a caption</span>
              <select
                className="prop-select"
                value={linesPerBlock}
                onChange={e => { const v = Number(e.target.value); setLinesPerBlock(v); triggerRechunk({ linesPerBlock: v }); }}
              >
                <option value={1}>1</option>
                <option value={2}>2</option>
                <option value={3}>3</option>
              </select>
            </label>
          </div>

          <div className="tm-section">Apply to every caption</div>
          {[
            { key: 'punctuation', label: 'Remove punctuation', sublabel: 'Cleaner, the way most short-form captions are set' },
            { key: 'emphasis', label: 'Remove emphasis', sublabel: 'Clears every Emphasize and Spotlight' },
            { key: 'gaps', label: 'Close the gaps', sublabel: 'Each caption runs until the next one starts' },
          ].map(({ key, label, sublabel }) => {
            const fn = { punctuation: onRemovePunctuation, emphasis: onRemoveEmphasis, gaps: onRemoveGaps }[key];
            const isOn = activeTools[key];
            return (
              <button
                key={key}
                type="button"
                className="tm-toggle"
                role="switch"
                aria-checked={isOn}
                onClick={() => toggleTool(key, fn)}
                title={isOn ? `Undo: ${label}` : `Apply: ${label}`}
              >
                <span className="tm-toggle-text">
                  <b>{label}</b>
                  <span>{sublabel}</span>
                </span>
                <span className="prop-toggle-track"><span className="prop-toggle-thumb" /></span>
              </button>
            );
          })}

          <p className="tm-note">Applied straight away. ⌘Z undoes it.</p>
        </div>
      )}
    </div>
  );
};

export default CaptionListPanel;
