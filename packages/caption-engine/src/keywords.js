// Automatic keywords: which words in a caption carry it. A template with
// keywords.auto on colours them without the creator marking each word.
//
// A word's own effect always wins: 'emphasize' or 'spotlight' (picked by the
// creator) is a keyword, 'none' (unpicked by the creator) never is. Only words
// with no effect are scored: numbers first, then the longest content words,
// skipping common English and Hinglish filler. At most one word in four.

const FILLER = new Set(`
about above after again against along also always another around because
before being below between could doing during either every first going gonna
might never other really should since something still their there these
they're thing things think those though three through today under until
wanna where which while would yours actually basically literally maybe
right yeah okay
agar aapko aapka aapki aapke hamara hamare hamari humko tumko unka unki unke
iska iski iske uska uski uske kuch kyunki lekin phir abhi bahut sabse
karna karne karte karta karti kiya kiye chahte chahta chahti chahiye sakte
sakta sakti rahe raha rahi wala wale wali hota hote hoti hoga hogi honge
jaise waise matlab yaani
`.split(/\s+/).filter(Boolean));

const MIN_LETTERS = 5;
const WORDS_PER_KEYWORD = 4;

function score(text) {
  const clean = String(text).toLowerCase().replace(/[^\p{L}\p{N}%₹$]/gu, '');
  if (/\p{N}/u.test(clean)) return 100;
  if (FILLER.has(clean)) return 0;
  const letters = clean.replace(/[^\p{L}]/gu, '').length;
  return letters >= MIN_LETTERS ? letters : 0;
}

/**
 * What each word of a caption shows with automatic keywords on:
 * { effect, auto, slot }. effect is 'emphasize', 'spotlight' or null; auto
 * says the template picked it (not the creator); slot is its place in the
 * caption's keyword colour order, or null.
 *
 * A word the creator unpicked ('none') keeps the place it would have taken,
 * shown plain, so unpicking never promotes another word or shifts colours.
 */
export function shownEffects(words) {
  const scored = [];
  words.forEach((w, i) => {
    if (!w.effect || w.effect === 'none') {
      const s = score(w.word);
      if (s > 0) scored.push({ i, s });
    }
  });
  scored.sort((a, b) => b.s - a.s || a.i - b.i);
  const auto = new Set(scored.slice(0, Math.ceil(words.length / WORDS_PER_KEYWORD)).map((c) => c.i));
  let slot = 0;
  return words.map((w, i) => {
    const own = w.effect === 'emphasize' || w.effect === 'spotlight';
    if (!own && !auto.has(i)) return { effect: null, auto: false, slot: null };
    const taken = slot++;
    if (own) return { effect: w.effect, auto: false, slot: taken };
    if (w.effect === 'none') return { effect: null, auto: false, slot: null };
    return { effect: 'emphasize', auto: true, slot: taken };
  });
}

/** Indices of the words a caption shows as keywords, in word order. */
export function pickKeywords(words) {
  return new Set(shownEffects(words).flatMap((s, i) => (s.effect ? [i] : [])));
}
