/**
 * CaptionListPanel.jsx
 *
 * Scrollable list of all caption blocks alongside the video preview.
 * Active block is highlighted with a green left-border + dot indicator.
 * Currently spoken word within that block is highlighted inline.
 * Clicking a block seeks the video to that block's start time.
 */

import { useEffect, useRef, useState } from 'react';
import { Search, Settings2, ChevronDown, Pencil, Plus, RefreshCw, Trash2, PanelLeftClose, PanelLeftOpen } from 'lucide-react';

/* Short format: 0:12 (no ms) — saves horizontal space in compact panel */
const fmt = (s) => {
  const m   = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
};

const CaptionListPanel = ({
  subtitles = [],
  selectedId,
  activeSubtitle,
  activeWordIndex,
  videoRef,
  isVertical = false,
  onSelectSubtitle,
  onAddSubtitle,
  onDelete,
  onRetranscribe,
  retranscribing = false,
  onEditClick,
  collapsed,
  onToggleCollapse
}) => {
  const listRef    = useRef(null);

  /* Auto-scroll active block into view */
  useEffect(() => {
    if (!activeSubtitle || !listRef.current) return;
    const el = listRef.current.querySelector('.caption-item.active');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [activeSubtitle?.id]);

  return (
    <div className="caption-list-panel">
      {/* ── Header ───────────────────────────────────────────────────────── */}
      <div className="caption-list-header">
        {/* Toggle button — always visible, even when collapsed */}
        <button
          className="icon-btn"
          title={collapsed ? 'Expand captions' : 'Collapse captions'}
          onClick={onToggleCollapse}
          style={{ flexShrink: 0 }}
        >
          {collapsed
            ? <PanelLeftOpen size={14} />
            : <PanelLeftClose size={14} />}
        </button>

        {!collapsed && (
          <>
            <h2 style={{ flex: 1 }}>Captions</h2>

            <div className="caption-list-actions">
              <button className="icon-btn" title="Search captions">
                <Search size={14} />
              </button>

              <button className="caption-tools-btn" title="Caption tools">
                <Settings2 size={12} />
                <span>Tools</span>
                <ChevronDown size={11} />
              </button>

              <button
                className="icon-btn"
                title="Re-transcribe"
                onClick={onRetranscribe}
                disabled={retranscribing}
                style={{ color: retranscribing ? 'var(--accent)' : undefined }}
              >
                <RefreshCw
                  size={13}
                  style={retranscribing ? { animation: 'spin 1s linear infinite' } : undefined}
                />
              </button>

              <button
                className="icon-btn"
                title="Add caption block"
                onClick={onAddSubtitle}
                style={{ color: 'var(--accent)' }}
              >
                <Plus size={15} />
              </button>
            </div>
          </>
        )}
      </div>

      {/* ── Scrollable list ──────────────────────────────────────────────── */}
      <div className="caption-list-scroll" ref={listRef}>
        {subtitles.length === 0 && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              height: '100%',
              gap: 10,
              padding: 32,
              color: 'var(--text-muted)',
              textAlign: 'center',
            }}
          >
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
                <div className="caption-text-body">
                  {words
                    ? words.map((w, wi) => {
                        const isCurrent = isActive && wi === activeWordIndex;
                        const isSpoken  = isActive && wi < activeWordIndex;
                        return (
                          <span
                            key={wi}
                            className={`caption-word-span ${
                              isCurrent ? 'word-current' :
                              isSpoken  ? 'word-spoken'  : ''
                            }`}
                          >
                            {w.word}{' '}
                          </span>
                        );
                      })
                    : <span>{sub.text}</span>
                  }
                </div>
                <div className="caption-time-badge">
                  {fmt(sub.start)} → {fmt(sub.end)}
                </div>
              </div>

              {/* Action buttons (appear on hover) */}
              <div style={{ display: 'flex', gap: 2 }}>
                <button
                  className="caption-edit-btn"
                  title="Edit caption"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectSubtitle(sub.id);
                    if (typeof onEditClick === 'function') onEditClick();
                  }}
                >
                  <Pencil size={12} />
                </button>
                {typeof onDelete === 'function' && (
                  <button
                    className="caption-edit-btn"
                    title="Delete caption"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(sub.id);
                    }}
                    style={{ color: 'var(--text-muted)' }}
                    onMouseEnter={(e) => (e.currentTarget.style.color = '#f87171')}
                    onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-muted)')}
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default CaptionListPanel;
