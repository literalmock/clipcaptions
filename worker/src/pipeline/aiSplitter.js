/**
 * AI caption splitting
 * ====================
 * Asks a language model where captions should break and which words carry
 * the emphasis, the way an editor would: by meaning, not by word count. Works
 * on any language or mix (Hinglish included) without word lists.
 *
 * The model only returns word indices. It never rewrites text, so spelling and
 * timings stay exactly as transcribed. Its plan then goes through the caption
 * engine's captionsFromPlan(), which enforces the template's limits and falls
 * back to the rule-based groupWords() for any piece the plan gets wrong.
 *
 * Long transcripts are sent in windows that end on a sentence end. A window
 * whose call fails, times out or returns unusable JSON is grouped by the rules
 * instead, so a model outage only costs quality, never a failed job.
 *
 * Groq rate limits are per key. This dev key allows 8,000 tokens and only
 * 1,000 OUTPUT tokens a minute for qwen3.8-27b, so the model answers with
 * compact caption strings (~1.5 tokens a word; bare indices were cheaper but
 * the model grouped much worse without seeing the text) and windows go one at
 * a time.
 *
 * Providers are tried in order for each window: Groq, then Google Gemini (AI
 * Studio) as the fallback, then the rules. A Groq 429 goes straight to Gemini
 * when a Gemini key is set; without one it waits once for Groq's retry-after.
 * Both speak the OpenAI chat-completions format.
 *
 * Env:
 *   CAPTION_SPLITTER          'rules' (default) or 'ai' (needs GROQ_API_KEY or GEMINI_API_KEY)
 *   CAPTION_SPLIT_MODEL       Groq model id, default qwen/qwen3.8-27b
 *   GEMINI_API_KEY            Google AI Studio key; turns on the Gemini fallback
 *   CAPTION_SPLIT_GEMINI_MODEL Gemini model id, default gemini-3.5-flash-lite
 *   CAPTION_AUTO_EMPHASIS     'off' to keep the AI's breaks but drop its emphasis
 *   CAPTION_SPELLFIX          'off' to keep the transcript's spelling as is
 *
 * Model choice (tested 2026-12-01 on a Hinglish clip): Groq qwen3.8-27b kept
 * Hindi phrases together ("aadmiyon ki tarah", "hai hi nahi") in ~2s but runs
 * over length limits, which captionsFromPlan fixes. gpt-oss-120b kept limits
 * but split Hindi grammar and took ~13s; sarvam-105b reasoned past 3 minutes
 * without an answer.
 */

import { groupWords, captionsFromPlan, GROUPING_DEFAULTS } from '../../../packages/caption-engine/src/index.js';

// In the order they are tried. A provider is used when its key is set.
const PROVIDERS = [
  {
    name: 'groq',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    keyEnv: 'GROQ_API_KEY',
    modelEnv: 'CAPTION_SPLIT_MODEL',
    defaultModel: 'qwen/qwen3.8-27b',
    // Groq counts the requested max against the per-minute output budget, so
    // ask only for what the caption strings can need.
    maxTokens: (n) => Math.min(1000, 150 + n * 4),
  },
  {
    name: 'gemini',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    keyEnv: 'GEMINI_API_KEY',
    modelEnv: 'CAPTION_SPLIT_GEMINI_MODEL',
    defaultModel: 'gemini-3.5-flash-lite',
    // Gemini's limits are per request, not per output token; leave room in
    // case the model thinks before answering.
    maxTokens: (n) => 2000 + n * 4,
  },
];

/** Providers with a key set, in the order they are tried. */
export function splitProviders(env = process.env) {
  return PROVIDERS
    .filter((p) => env[p.keyEnv])
    .map((p) => ({ ...p, apiKey: env[p.keyEnv], model: env[p.modelEnv] || p.defaultModel }));
}
const WINDOW_WORDS = 220;   // words per request; ~1.5 min of speech
const TIMEOUT_MS = 25000;
const SENTENCE_END = /[.!?।॥]+["'”’)]*$/;
// Groq's limits are per minute, so a 429 clears within a minute. Captioning
// runs in the background, so waiting it out beats handing a window to the rules.
const MAX_RATE_WAIT_MS = 65000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Short-form captions read best short. The AI path caps every template at 5
// words / 28 characters (or the template's own limits when they are tighter),
// and the same numbers go to the model and to captionsFromPlan().
const aiLimits = (grouping) => {
  const o = { ...GROUPING_DEFAULTS, ...grouping };
  return { ...grouping, maxWords: Math.min(o.maxWords, 5), maxChars: Math.min(o.maxChars, 28) };
};

const systemPrompt = (o) => {
  const { maxWords, maxChars } = o;
  const singles = o.singleWords !== false;
  return `You split a spoken transcript into on-screen captions for short vertical videos (Reels, Shorts), the way a professional caption editor would. The transcript may be English, Hindi in Roman script, or a mix (Hinglish).

Rules:
- Each caption is ${singles ? 1 : 2} to ${maxWords} words and at most ${maxChars} characters including spaces. Vary the length by meaning: short around important words, longer for connecting phrases.
- Break where a listener would naturally pause: after sentence or clause punctuation, before a new clause, before a conjunction.
- Never separate: a noun from its article, adjective or possessive; a multi-word name, brand or product ("whey protein", "B One"); a verb from its auxiliary or negation ("jaate hain", "ho jayengi", "nahi hai", "is not"); a Hindi postposition from the word before it ("protein ki", "gym mein").
${singles ? '- A single standout word (a punchline, brand name, strong verb or emotional word) may be its own caption. Do this rarely: at most one caption in eight.\n' : '- Never make a caption of one word.\n'}- Do not leave a small connecting word (to, ki, hai, aur, and, the) alone in a caption.
- Emphasis: about one caption in three marks its most important content word (a noun, number, brand or strong adjective) as *word*. Never a function word, never one word out of a multi-word name, at most one per caption.
${singles ? '- A standout word that is its own caption is marked [word] instead.\n' : ''}
Spelling: the transcript comes from speech recognition and often misspells words. Read every word and fix each one that is wrong:
- English words get their correct English spelling ("recieve" -> "receive", "protien" -> "protein").
- Hindi words in Roman script get the spelling most people type: a dropped "h" ("tabi" -> "tabhi", "kabi" -> "kabhi"), a wrong vowel ("leengi" -> "lengi", "zaruvat" -> "zaroorat"), a misheard letter ("binkul" -> "bilkul").
Leave correct words, names and brands alone, keep the speaker's grammar and slang, never translate or rephrase.
Keep exactly one word for one word, in order: never merge, split, add or drop a word. Apart from spelling fixes, copy each word and its punctuation as given; only group them and add the marks.
Reply with JSON only: {"captions":["<caption 1>","<caption 2>",...]}`;
};

// Splits words into windows of at most WINDOW_WORDS that end on a sentence end
// when one is close enough, so the model always sees whole sentences.
const windowsOf = (words) => {
  const out = [];
  let from = 0;
  while (from < words.length) {
    let to = Math.min(from + WINDOW_WORDS, words.length);
    if (to < words.length) {
      for (let k = to - 1; k > from + WINDOW_WORDS * 0.6; k--) {
        if (SENTENCE_END.test(words[k].word)) { to = k + 1; break; }
      }
    }
    out.push([from, to]);
    from = to;
  }
  return out;
};

const parseJson = (content) => {
  const text = String(content || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  const match = text.match(/\{[\s\S]*\}/);
  return JSON.parse(match ? match[0] : text);
};

// Edit distance, used to accept a spelling fix and reject a swapped word.
const editDistance = (a, b) => {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
};

// A fix keeps the word's shape: same first letter, and at most ~40% of its
// letters changed ("binkul" -> "bilkul", "zaruvat" -> "zaroorat", "tabi" ->
// "tabhi"). Anything further apart, or starting differently ("whey" -> "they"),
// is a different word, which the model may not swap in.
const isSpellingFix = (from, to) => {
  if (!from || !to || from === to) return false;
  if (/\p{N}/u.test(from) || /\p{N}/u.test(to)) return false; // never touch numbers
  if (from[0] !== to[0]) return false;
  const limit = Math.max(1, Math.round(Math.max(from.length, to.length) * 0.4));
  return editDistance(from, to) <= limit;
};

// Puts the corrected letters inside the transcript's own punctuation and
// capitalisation: "binkul," + "bilkul" -> "bilkul,"; "Binkul" -> "Bilkul".
const applyFix = (original, fixed) => {
  const m = original.match(/^([^\p{L}\p{N}]*)([\s\S]*?)([^\p{L}\p{N}]*)$/u);
  const core = fixed.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  const cased = /^\p{Lu}/u.test(m[2]) ? core.charAt(0).toUpperCase() + core.slice(1) : core;
  return `${m[1]}${cased}${m[3]}`;
};

const norm = (w) => String(w).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '');

// Maps the model's caption strings back onto the transcript by position. The
// model's text finds boundaries and marks, and may fix a word's spelling when
// the fix is a near match (isSpellingFix). Timings always come from the
// transcript. A dropped or added word fails the window, and so do more than a
// few words the model replaced with something else entirely.
export function alignPlan(words, captions) {
  if (!Array.isArray(captions) || !captions.length) throw new Error('plan has no captions');
  const starts = [], emphasize = [], spotlight = [], fixes = [], rejected = [];
  let i = 0, mismatches = 0;
  for (const caption of captions) {
    const tokens = String(caption).trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    starts.push(i);
    for (const tok of tokens) {
      if (i >= words.length) throw new Error('plan has more words than the transcript');
      const spot = /^\[.*\]$/.test(tok.replace(/[^\]\w]+$/u, ''));
      const emph = /^\*.*\*/.test(tok);
      const bare = tok.replace(/[*[\]]/g, '');
      const was = norm(words[i].word), now = norm(bare);
      if (now !== was) {
        if (isSpellingFix(was, now)) fixes.push({ index: i, from: words[i].word, to: applyFix(words[i].word, bare) });
        else { mismatches++; rejected.push(`${words[i].word}→${bare}`); }
      }
      if (spot) spotlight.push(i); else if (emph) emphasize.push(i);
      i++;
    }
  }
  if (i !== words.length) throw new Error(`plan covers ${i} of ${words.length} words`);
  if (mismatches > Math.max(2, words.length * 0.05)) throw new Error(`plan text differs from the transcript in ${mismatches} words`);
  return { starts, emphasize, spotlight, fixes, rejected };
}

// Tries each provider in turn for one window. Returns the plan and the
// provider that made it; throws only when every provider failed.
async function planWindow(words, o, providers) {
  let lastErr;
  for (let k = 0; k < providers.length; k++) {
    const provider = providers[k];
    const hasNext = k < providers.length - 1;
    try {
      return { plan: await planWith(provider, words, o, !hasNext), provider };
    } catch (err) {
      lastErr = err;
      if (hasNext) console.warn(`[SPLIT] ${provider.name} failed (${err.message}), trying ${providers[k + 1].name}`);
    }
  }
  throw lastErr;
}

// With nothing to fall back on, a short rate limit is worth waiting out once.
async function planWith(provider, words, o, mayWait, retried = false) {
  try {
    return await requestPlan(provider, words, o);
  } catch (err) {
    if (mayWait && err.retryAfterMs != null && !retried && err.retryAfterMs <= MAX_RATE_WAIT_MS) {
      console.warn(`[SPLIT] ${provider.name} rate limit, waiting ${Math.ceil(err.retryAfterMs / 1000)}s`);
      await sleep(err.retryAfterMs);
      return planWith(provider, words, o, mayWait, true);
    }
    throw err;
  }
}

async function requestPlan({ name, url, apiKey, model, maxTokens }, words, o) {
  // gpt-oss thinks before answering; Groq bills the thinking as output tokens.
  const reasoning = /gpt-oss/.test(model);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: maxTokens(words.length) + (reasoning ? 1500 : 0),
        ...(reasoning ? { reasoning_effort: process.env.CAPTION_SPLIT_REASONING || 'low' } : {}),
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt(o) },
          { role: 'user', content: words.map((w) => w.word).join(' ') },
        ],
      }),
    });
    if (!res.ok) {
      const err = new Error(`${name} ${res.status}: ${(await res.text()).slice(0, 200)}`);
      if (res.status === 429) err.retryAfterMs = (Number(res.headers.get('retry-after')) || 10) * 1000 + 250;
      throw err;
    }
    const body = await res.json();
    const plan = parseJson(body.choices?.[0]?.message?.content);
    return alignPlan(words, plan.captions);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Groups timestamped words into caption blocks, using the AI plan when it is
 * enabled and available, and the rules otherwise. Same output shape as
 * groupWords(). Never throws for model problems.
 *
 * @param {Array<{word:string,start:number,end:number}>} words
 * @param {object} grouping  groupingFor(captionStyle)
 * @returns {Promise<{ captions: object[], splitter: 'ai'|'rules'|'mixed' }>}
 */
export async function splitCaptions(words, grouping = {}) {
  const providers = splitProviders();
  const mode = (process.env.CAPTION_SPLITTER || 'rules').toLowerCase(); // AI splitting is opt-in for now
  if (mode !== 'ai' || !providers.length || !words?.length) {
    return { captions: groupWords(words, grouping), splitter: 'rules' };
  }

  const limits = aiLimits(grouping);
  const o = { ...GROUPING_DEFAULTS, ...limits };
  const emphasis = (process.env.CAPTION_AUTO_EMPHASIS || 'on').toLowerCase() !== 'off';
  const spellfix = (process.env.CAPTION_SPELLFIX || 'on').toLowerCase() !== 'off';
  const fixes = [];
  const clean = words.filter((w) => String(w.word ?? '').trim());
  const windows = windowsOf(clean);

  const t0 = Date.now();
  const results = [];
  for (const [from, to] of windows) {
    try {
      const { plan, provider } = await planWindow(clean.slice(from, to), o, providers);
      results.push({ from, plan, by: `${provider.name}/${provider.model}` });
    } catch (err) {
      console.warn(`[SPLIT] AI window ${from}-${to} failed, using rules: ${err.message}`);
      results.push({ from, plan: null });
    }
  }

  // Stitch the windows into one plan over the whole transcript. A failed
  // window contributes the rule-based starts for its words.
  const plan = { starts: [], emphasize: [], spotlight: [] };
  let aiWindows = 0;
  results.forEach(({ from, plan: p }, wi) => {
    const to = windows[wi][1];
    plan.starts.push(from);
    if (p) {
      aiWindows++;
      plan.starts.push(...p.starts.map((i) => i + from));
      if (spellfix) for (const f of p.fixes || []) fixes.push({ ...f, index: f.index + from });
      if (p.rejected?.length) console.log(`[SPLIT] ignored word changes: ${p.rejected.join(', ')}`);
      if (emphasis) {
        plan.emphasize.push(...p.emphasize.map((i) => Number(i) + from).filter((i) => i >= from && i < to));
        plan.spotlight.push(...p.spotlight.map((i) => Number(i) + from).filter((i) => i >= from && i < to));
      }
    } else {
      let k = from;
      for (const c of groupWords(clean.slice(from, to), limits)) { plan.starts.push(k); k += c.words.length; }
    }
  });

  // Spelling fixes change only the text; start/end stay the transcript's.
  const fixed = clean.map((w) => ({ ...w }));
  for (const f of fixes) fixed[f.index].word = f.to;
  if (fixes.length) console.log(`[SPLIT] spelling fixes: ${fixes.map((f) => `${f.from}→${f.to}`).join(', ')}`);
  const captions = captionsFromPlan(fixed, plan, limits);
  const splitter = aiWindows === windows.length ? 'ai' : aiWindows ? 'mixed' : 'rules';
  const by = [...new Set(results.map((r) => r.by).filter(Boolean))].join(', ') || 'rules';
  console.log(`[SPLIT] ${splitter} (${by}): ${clean.length} words → ${captions.length} captions in ${Date.now() - t0}ms, ${aiWindows}/${windows.length} window(s) by AI`);
  return { captions, splitter };
}
