// User avatar: a hand-drawn face from DiceBear "Notionists" (design CC0 1.0,
// code MIT), generated in the browser from the user's email so each person
// always gets the same face. Nothing is sent to a third-party server.
import { useMemo } from 'react';
import { createAvatar } from '@dicebear/core';
import * as notionists from '@dicebear/notionists';

// Soft grounds that sit well on the dark and light app themes.
const GROUNDS = ['ffd23f', 'c9d8ff', 'ffd7c2', 'c8ecd9', 'e6d4ff', 'ffe0ec'];

export default function Avatar({ seed, name, size = 28, className = '' }) {
  const src = useMemo(
    () => createAvatar(notionists, {
      seed: (seed || name || 'clipcaptions').toLowerCase(),
      backgroundColor: GROUNDS,
      backgroundType: ['solid'],
      radius: 50,
    }).toDataUri(),
    [seed, name],
  );
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt={name ? `${name}'s avatar` : 'Avatar'}
      className={`ui-avatar ${className}`}
      draggable={false}
    />
  );
}
