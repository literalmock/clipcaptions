/**
 * Smart Keyword Emphasis for Subtitles (English & Hindi/Hinglish)
 *
 * Automatically detects high-impact content words (nouns, metrics, entities,
 * key descriptive terms) in caption blocks and assigns `effect: 'emphasize'`,
 * mirroring Kalakar's automated keyword highlight behavior.
 */

const STOP_WORDS = new Set([
  // English common / auxiliary / pronoun / preposition / conjunction
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and',
  'any', 'are', 'aren\'t', 'as', 'at', 'be', 'because', 'been', 'before', 'being',
  'below', 'between', 'both', 'but', 'by', 'can', 'can\'t', 'cannot', 'could',
  'couldn\'t', 'did', 'didn\'t', 'do', 'does', 'doesn\'t', 'doing', 'don\'t',
  'down', 'during', 'each', 'few', 'for', 'from', 'further', 'had', 'hadn\'t',
  'has', 'hasn\'t', 'have', 'haven\'t', 'having', 'he', 'he\'d', 'he\'ll', 'he\'s',
  'her', 'here', 'here\'s', 'hers', 'herself', 'him', 'himself', 'his', 'how',
  'how\'s', 'i', 'i\'d', 'i\'ll', 'i\'m', 'i\'ve', 'if', 'in', 'into', 'is',
  'isn\'t', 'it', 'it\'s', 'its', 'itself', 'let\'s', 'me', 'more', 'most',
  'mustn\'t', 'my', 'myself', 'no', 'nor', 'not', 'of', 'off', 'on', 'once',
  'only', 'or', 'other', 'ought', 'our', 'ours', 'ourselves', 'out', 'over',
  'own', 'same', 'shan\'t', 'she', 'she\'d', 'she\'ll', 'she\'s', 'should',
  'shouldn\'t', 'so', 'some', 'such', 'than', 'that', 'that\'s', 'the', 'their',
  'theirs', 'them', 'themselves', 'then', 'there', 'there\'s', 'these', 'they',
  'they\'d', 'they\'ll', 'they\'re', 'they\'ve', 'this', 'those', 'through', 'to',
  'too', 'under', 'until', 'up', 'very', 'was', 'wasn\'t', 'we', 'we\'d',
  'we\'ll', 'we\'re', 'we\'ve', 'were', 'weren\'t', 'what', 'what\'s', 'when',
  'when\'s', 'where', 'where\'s', 'which', 'while', 'who', 'who\'s', 'whom',
  'why', 'why\'s', 'with', 'won\'t', 'would', 'wouldn\'t', 'you', 'you\'d',
  'you\'ll', 'you\'re', 'you\'ve', 'your', 'yours', 'yourself', 'yourselves',
  'just', 'like', 'really', 'also', 'even', 'then', 'now', 'will', 'shall',

  // Hindi / Hinglish stopwords & particles
  'ka', 'ki', 'ke', 'ko', 'se', 'me', 'mein', 'ne', 'pe', 'par', 'hai', 'hain',
  'tha', 'thi', 'the', 'ye', 'yeh', 'wo', 'woh', 'jo', 'kya', 'aur', 'ya',
  'lekin', 'magar', 'toh', 'to', 'bhi', 'hi', 'aati', 'aata', 'aate', 'gaya',
  'gayi', 'gaye', 'kiya', 'kiye', 'unhone', 'inhone', 'usne', 'isne', 'unka',
  'unki', 'unke', 'uska', 'uski', 'uske', 'baaki', 'aap', 'aapko', 'aapke',
  'aapka', 'aapki', 'mujhe', 'mera', 'meri', 'mere', 'hum', 'humara', 'humari',
  'humare', 'tum', 'tumhara', 'tumhari', 'tumhare', 'sab', 'sabhi', 'liye',
  'karne', 'karna', 'karke', 'kar', 'raha', 'rahi', 'rahe', 'itna', 'itni',
  'itne', 'apna', 'apni', 'apne', 'kisi', 'kiske', 'jahan', 'wahan', 'kahan',
  'idhar', 'udhar', 'ab', 'abhi', 'jab', 'kabhi', 'tab', 'sabse', 'phir',
  'phirbhi', 'bas', 'isiliye', 'isliye', 'kyunki', 'kyonki', 'kyun', 'aise',
  'waise', 'kuch', 'koi', 'hota', 'hoti', 'hote', 'chahiye', 'sakta', 'sakti',
  'sakte', 'dekh', 'dekho', 'bolo', 'batao', 'suno',
]);

const HIGH_IMPACT_TERMS = new Set([
  'mall', 'crowd', 'premium', 'quality', 'hygiene', 'viral', 'secret',
  'money', 'paisa', 'rupaye', 'crore', 'lakh', 'million', 'billion', 'dollar',
  'dangerous', 'crazy', 'insane', 'growth', 'brand', 'business', 'founder',
  'company', 'startup', 'product', 'market', 'free', 'risk', 'profit', 'loss',
  'super', 'best', 'worst', 'huge', 'massive', 'legend', 'hero', 'power',
  'food', 'taste', 'recipe', 'magic', 'hack', 'truth', 'future', 'trend',
]);

const METRIC_PATTERN = /^\$?\d+[%kKmMbB]?$|^[₹$€£]\d+|\d+%/;

/**
 * Score a single cleaned word for keyword prominence.
 */
function scoreWord(rawWord, isFirstInSentence = false) {
  const clean = rawWord.trim().replace(/^[^\w\d]+|[^\w\d]+$/g, '');
  if (!clean || clean.length < 2) return -100;

  const lower = clean.toLowerCase();
  if (STOP_WORDS.has(lower)) return -100;

  let score = Math.min(clean.length, 8); // length heuristic (2..8)

  if (HIGH_IMPACT_TERMS.has(lower)) {
    score += 25;
  }

  if (METRIC_PATTERN.test(clean)) {
    score += 28;
  }

  // Proper noun / Title case detection (capital letter not just because it's first word)
  const isCapitalized = /^[A-Z][a-z0-9]/.test(clean);
  if (isCapitalized && !isFirstInSentence) {
    score += 15;
  } else if (isCapitalized && isFirstInSentence && clean.length > 4) {
    score += 8;
  }

  // All caps word (e.g. AI, CEO, WOW, MOMO)
  if (/^[A-Z0-9]{2,}$/.test(clean)) {
    score += 20;
  }

  return score;
}

/**
 * Automatically assign smart keyword emphasis to caption blocks.
 *
 * @param {Array<Object>} blocks - List of caption blocks with words array
 * @param {Object} options
 * @param {boolean} [options.overwrite=false] - If true, replaces existing effects
 * @returns {Array<Object>} Updated blocks with word effects
 */
export function assignSmartEmphasis(blocks, { overwrite = false } = {}) {
  if (!Array.isArray(blocks)) return blocks;

  return blocks.map((block) => {
    if (!block.words || !block.words.length) return block;

    const hasExisting = block.words.some((w) => w.effect != null);
    if (hasExisting && !overwrite) {
      return block; // Keep user choices
    }

    // Score all words in this block
    const scored = block.words.map((w, idx) => {
      const isFirst = idx === 0;
      const score = scoreWord(w.word, isFirst);
      return { idx, word: w.word, score };
    });

    // Find the best candidate with a score above threshold
    const candidates = scored.filter((s) => s.score >= 10);
    candidates.sort((a, b) => b.score - a.score);

    const chosenIdx = candidates.length > 0 ? candidates[0].idx : -1;

    const newWords = block.words.map((w, idx) => {
      if (idx === chosenIdx) {
        return { ...w, effect: 'emphasize' };
      }
      return overwrite ? { ...w, effect: null } : w;
    });

    return {
      ...block,
      words: newWords,
    };
  });
}
