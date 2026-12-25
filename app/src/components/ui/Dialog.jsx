// A modal dialog: rendered over a scrim, focus held inside while open,
// Escape or a click on the scrim closes it, and focus goes back to whatever
// opened it. It stays mounted for the length of its exit so it can leave as
// deliberately as it arrived.

import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const EXIT_MS = 150;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Dialog({ open, onClose, title, description, children, actions, size = 'sm', dismissible = true }) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const panelRef = useRef(null);
  const returnRef = useRef(null);
  const titleId = useId();
  const descId = useId();
  // Callers pass inline handlers; reading through a ref keeps a parent
  // re-render from re-running the focus effect and stealing focus.
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  // Mount on open; on close, play the exit before unmounting.
  if (open && !mounted) { setMounted(true); setClosing(false); }
  if (!open && mounted && !closing) setClosing(true);

  useEffect(() => {
    if (!closing) return;
    const t = setTimeout(() => { setMounted(false); setClosing(false); }, EXIT_MS);
    return () => clearTimeout(t);
  }, [closing]);

  useEffect(() => {
    if (!open) return;
    returnRef.current = document.activeElement;
    const panel = panelRef.current;
    const first = panel?.querySelector('[data-autofocus]') || panel?.querySelector(FOCUSABLE);
    (first || panel)?.focus();

    const onKey = (e) => {
      if (e.key === 'Escape' && dismissible) { e.stopPropagation(); onCloseRef.current?.(); return; }
      if (e.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll(FOCUSABLE)];
      if (!items.length) { e.preventDefault(); return; }
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      if (e.shiftKey && document.activeElement === firstEl) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); firstEl.focus(); }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      returnRef.current?.focus?.();
    };
  }, [open, dismissible]);

  if (!mounted) return null;

  return createPortal(
    <div className={`ui-dialog-layer${closing ? ' is-closing' : ''}`}>
      <div className="ui-dialog-scrim" onClick={dismissible ? () => onCloseRef.current?.() : undefined} aria-hidden />
      <div
        ref={panelRef}
        className={`ui-dialog ui-dialog--${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
      >
        {title && <h2 id={titleId} className="ui-dialog-title">{title}</h2>}
        {description && <p id={descId} className="ui-dialog-desc">{description}</p>}
        {children}
        {actions && <div className="ui-dialog-actions">{actions}</div>}
      </div>
    </div>,
    document.body,
  );
}
