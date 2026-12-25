// Which face a user shows. The chosen face is stored in the Better Auth user's
// `image` field as "dicebear:notionists:<seed>"; without a choice the seed is
// the email, so everyone has a stable default.
export const AVATAR_PREFIX = 'dicebear:notionists:';

export const avatarSeed = (user) =>
  user?.image?.startsWith(AVATAR_PREFIX) ? user.image.slice(AVATAR_PREFIX.length) : (user?.email || user?.name || '');

// Six faces to choose from: the default first, then five variations, all
// derived from the email so they stay the same between visits.
export const avatarChoices = (user) => {
  const base = (user?.email || user?.name || 'clipcaptions').toLowerCase();
  return [base, ...[1, 2, 3, 4, 5].map((n) => `${base}~${n}`)];
};
