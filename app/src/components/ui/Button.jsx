// The one button. Variants carry meaning, not decoration:
//   primary   the single main action in a view
//   secondary a neutral alternative (Cancel, Download)
//   ghost     low-emphasis actions in dense chrome
//   danger    destructive, and only inside a confirmation
// A loading button keeps its width so the layout around it does not jump.

import { forwardRef } from 'react';
import { Loader2 } from 'lucide-react';

export const Button = forwardRef(function Button(
  { variant = 'secondary', size = 'md', icon: Icon, iconAfter: IconAfter, loading = false, className = '', children, disabled, type = 'button', ...rest },
  ref,
) {
  const iconSize = size === 'lg' ? 16 : 14;
  return (
    <button
      ref={ref}
      type={type}
      className={`ui-btn ui-btn--${variant} ui-btn--${size} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Loader2 size={iconSize} className="ui-spin" aria-hidden /> : Icon && <Icon size={iconSize} aria-hidden />}
      {children}
      {IconAfter && <IconAfter size={iconSize} aria-hidden />}
    </button>
  );
});

/**
 * Square icon-only button. `label` is required: it is the accessible name and
 * the tooltip, with the keyboard shortcut appended when there is one.
 */
export const IconButton = forwardRef(function IconButton(
  { icon: Icon, label, shortcut, active = false, size = 'md', className = '', type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`ui-icon-btn ui-icon-btn--${size}${active ? ' is-active' : ''} ${className}`}
      aria-label={label}
      aria-pressed={active || undefined}
      title={shortcut ? `${label} (${shortcut})` : label}
      {...rest}
    >
      <Icon size={size === 'sm' ? 14 : 16} aria-hidden />
    </button>
  );
});
