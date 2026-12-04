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

/** Indices of a caption's keywords, in word order. */
export function pickKeywords(words) {
  const picked = new Set();
  const candidates = [];
  words.forEach((w, i) => {
    if (w.effect === 'emphasize' || w.effect === 'spotlight') picked.add(i);
    else if (!w.effect) {
      const s = score(w.word);
      if (s > 0) candidates.push({ i, s });
    }
  });
  candidates.sort((a, b) => b.s - a.s || a.i - b.i);
  const limit = Math.ceil(words.length / WORDS_PER_KEYWORD);
  for (const c of candidates.slice(0, limit)) picked.add(c.i);
  return new Set([...picked].sort((a, b) => a - b));
}
