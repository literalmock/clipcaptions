// Toasts: the one place transient news goes — saved, exported, failed.
// They replace browser alert()s and the ad-hoc banners. Bottom-right, newest
// last, at most three, five seconds each (errors wait for the reader), and the
// timer pauses while the pointer is over them.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { ToastContext } from './toastContext';
const MAX = 3;
const ICONS = { success: CheckCircle2, error: AlertCircle, info: Info };

let seq = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 150);
  }, []);

  const toast = useCallback((opts) => {
    const id = ++seq;
    const t = { id, tone: 'info', duration: opts.tone === 'error' ? 8000 : 5000, ...opts };
    setToasts((list) => [...list, t].slice(-MAX));
    return id;
  }, []);

  const api = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="ui-toasts" role="region" aria-label="Notifications">
        {toasts.map((t) => <ToastItem key={t.id} toast={t} onDismiss={dismiss} />)}
      </div>
    </ToastContext.Provider>
  );
}

function ToastItem({ toast, onDismiss }) {
  const { id, tone, title, description, action, duration, leaving } = toast;
  const Icon = ICONS[tone] || Info;
  const timer = useRef(null);
  const remaining = useRef(duration);
  const startedAt = useRef(0);

  const start = useCallback(() => {
    if (!remaining.current) return;
    startedAt.current = Date.now();
    timer.current = setTimeout(() => onDismiss(id), remaining.current);
  }, [id, onDismiss]);
  const pause = () => {
    clearTimeout(timer.current);
    remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt.current));
  };

  useEffect(() => { start(); return () => clearTimeout(timer.current); }, [start]);

  return (
    <div
      className={`ui-toast ui-toast--${tone}${leaving ? ' is-leaving' : ''}`}
      role={tone === 'error' ? 'alert' : 'status'}
      onMouseEnter={pause}
      onMouseLeave={start}
    >
      <span className="ui-toast-icon"><Icon size={16} aria-hidden /></span>
      <div className="ui-toast-body">
        <b>{title}</b>
        {description && <span>{description}</span>}
      </div>
      {action && (
        <button type="button" className="ui-btn ui-btn--secondary ui-btn--sm" onClick={() => { action.onClick(); onDismiss(id); }}>
          {action.label}
        </button>
      )}
      <button type="button" className="ui-toast-close" onClick={() => onDismiss(id)} aria-label="Dismiss">
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}
