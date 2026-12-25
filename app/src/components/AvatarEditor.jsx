// The profile picture is its own edit control. Hover or keyboard focus shows a
// pencil over the face (a small pencil badge stays visible for touch); clicking
// opens a compact chooser anchored to the picture. Picking a face saves it and
// closes the chooser; Escape or a click outside closes it and returns focus.
import { useEffect, useId, useRef, useState } from 'react';
import { Pencil, Check } from 'lucide-react';
import Avatar from './Avatar';
import { useAuth } from '../context/useAuth';
import { useToast } from './ui/toastContext';
import { AVATAR_PREFIX, avatarChoices, avatarSeed } from '../lib/avatar';

export default function AvatarEditor({ size = 56 }) {
  const { user, updateAvatar } = useAuth();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(null);
  const wrapRef = useRef(null);
  const triggerRef = useRef(null);
  const popId = useId();
  const current = avatarSeed(user);
  const choices = avatarChoices(user);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  // Close on Escape or a press outside; move focus into the chooser when it opens.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const onDown = (e) => { if (!wrapRef.current?.contains(e.target)) close(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    wrapRef.current?.querySelector('[aria-checked="true"], [role="radio"]')?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  const choose = async (seed) => {
    if (saving) return;
    if (seed === current) { close(); return; }
    setSaving(seed);
    try {
      await updateAvatar(`${AVATAR_PREFIX}${seed}`);
      toast({ tone: 'success', title: 'Avatar updated' });
      close();
    } catch (err) {
      toast({ tone: 'error', title: "Couldn't change your avatar", description: err.message });
    } finally {
      setSaving(null);
    }
  };

  // Arrow keys move between faces, as in any radio group.
  const onGridKey = (e) => {
    const keys = { ArrowRight: 1, ArrowDown: 3, ArrowLeft: -1, ArrowUp: -3 };
    if (!(e.key in keys)) return;
    e.preventDefault();
    const radios = [...wrapRef.current.querySelectorAll('[role="radio"]')];
    const i = radios.indexOf(document.activeElement);
    radios[(i + keys[e.key] + radios.length) % radios.length]?.focus();
  };

  return (
    <div className="pfp" ref={wrapRef} style={{ '--pfp': `${size}px` }}>
      <button
        ref={triggerRef}
        type="button"
        className="pfp-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popId : undefined}
        aria-label="Change avatar"
        title="Change avatar"
        onClick={() => setOpen((v) => !v)}
      >
        <Avatar seed={current} name={user?.name} size={size} className="pfp-face" />
        <span className="pfp-hover" aria-hidden><Pencil size={16} /></span>
        <span className="pfp-badge" aria-hidden><Pencil size={10} strokeWidth={2.5} /></span>
      </button>

      {open && (
        <div className="pfp-pop" id={popId} role="dialog" aria-label="Choose your avatar">
          <p className="pfp-pop-title">Choose your avatar</p>
          <div className="pfp-grid" role="radiogroup" aria-label="Avatars" onKeyDown={onGridKey}>
            {choices.map((seed, i) => {
              const on = seed === current;
              return (
                <button
                  key={seed}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={`Avatar ${i + 1}${on ? ', current' : ''}`}
                  tabIndex={on || (!choices.includes(current) && i === 0) ? 0 : -1}
                  className={`pfp-opt${on ? ' is-on' : ''}${saving === seed ? ' is-saving' : ''}`}
                  disabled={Boolean(saving) && saving !== seed}
                  onClick={() => choose(seed)}
                >
                  <Avatar seed={seed} size={48} />
                  {on && <span className="pfp-check" aria-hidden><Check size={10} strokeWidth={3} /></span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
