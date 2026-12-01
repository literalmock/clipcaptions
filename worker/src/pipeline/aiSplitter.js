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
 * the model grouped much worse without seeing the text) and windows go one at a time and a 429 waits
 * once for Groq's retry-after before that window falls back to the rules.
 *
 * Env:
 *   CAPTION_SPLITTER       'ai' (default when GROQ_API_KEY is set) or 'rules'
 *   CAPTION_SPLIT_MODEL    Groq model id, default qwen/qwen3.8-27b
 *   CAPTION_AUTO_EMPHASIS  'off' to keep the AI's breaks but drop its emphasis
 *
 * Model choice (tested 2026-12-01 on a Hinglish clip): Groq qwen3.8-27b kept
 * Hindi phrases together ("aadmiyon ki tarah", "hai hi nahi") in ~2s but runs
 * over length limits, which captionsFromPlan fixes. gpt-oss-120b kept limits
 * but split Hindi grammar and took ~13s; sarvam-105b reasoned past 3 minutes
 * without an answer.
 */

import { groupWords, captionsFromPlan, GROUPING_DEFAULTS } from '../../../packages/caption-engine/src/index.js';

const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
const DEFAULT_MODEL = 'qwen/qwen3.8-27b';
const WINDOW_WORDS = 220;   // words per request; ~1.5 min of speech
const TIMEOUT_MS = 25000;
const SENTENCE_END = /[.!?।॥]+["'”’)]*$/;
const MAX_RATE_WAIT_MS = 20000;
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
Copy the words exactly as given, in order, without adding, dropping, fixing or translating any word or punctuation. Only group them and add the marks.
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

const norm = (w) => String(w).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '');

// Maps the model's caption strings back onto the transcript by position. The
// model's text is only used to find boundaries and marks; every word, spelling
// and timing comes from the transcript. Small slips (a changed spelling or
// punctuation) are tolerated; a dropped or added word fails the window.
export function alignPlan(words, captions) {
  if (!Array.isArray(captions) || !captions.length) throw new Error('plan has no captions');
  const starts = [], emphasize = [], spotlight = [];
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
      if (norm(bare) !== norm(words[i].word)) mismatches++;
      if (spot) spotlight.push(i); else if (emph) emphasize.push(i);
      i++;
    }
  }
  if (i !== words.length) throw new Error(`plan covers ${i} of ${words.length} words`);
  if (mismatches > Math.max(2, words.length * 0.05)) throw new Error(`plan text differs from the transcript in ${mismatches} words`);
  return { starts, emphasize, spotlight };
}

async function planWindow(words, o, opts, retried = false) {
  try {
    return await requestPlan(words, o, opts);
  } catch (err) {
    if (err.retryAfterMs != null && !retried && err.retryAfterMs <= MAX_RATE_WAIT_MS) {
      console.warn(`[SPLIT] Groq rate limit, waiting ${Math.ceil(err.retryAfterMs / 1000)}s`);
      await sleep(err.retryAfterMs);
      return planWindow(words, o, opts, true);
    }
    throw err;
  }
}

async function requestPlan(words, o, { apiKey, model }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(GROQ_CHAT_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        // Groq counts the requested max against the per-minute output budget,
        // so ask only for what an index list can need.
        max_tokens: Math.min(1000, 150 + words.length * 4),
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt(o) },
          { role: 'user', content: words.map((w) => w.word).join(' ') },
        ],
      }),
    });
    if (!res.ok) {
      const err = new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 200)}`);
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
  const apiKey = process.env.GROQ_API_KEY;
  const mode = (process.env.CAPTION_SPLITTER || (apiKey ? 'ai' : 'rules')).toLowerCase();
  if (mode !== 'ai' || !apiKey || !words?.length) {
    return { captions: groupWords(words, grouping), splitter: 'rules' };
  }

  const limits = aiLimits(grouping);
  const o = { ...GROUPING_DEFAULTS, ...limits };
  const model = process.env.CAPTION_SPLIT_MODEL || DEFAULT_MODEL;
  const emphasis = (process.env.CAPTION_AUTO_EMPHASIS || 'on').toLowerCase() !== 'off';
  const clean = words.filter((w) => String(w.word ?? '').trim());
  const windows = windowsOf(clean);

  const t0 = Date.now();
  const results = [];
  for (const [from, to] of windows) {
    try {
      results.push({ from, plan: await planWindow(clean.slice(from, to), o, { apiKey, model }) });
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
      if (emphasis) {
        plan.emphasize.push(...p.emphasize.map((i) => Number(i) + from).filter((i) => i >= from && i < to));
        plan.spotlight.push(...p.spotlight.map((i) => Number(i) + from).filter((i) => i >= from && i < to));
      }
    } else {
      let k = from;
      for (const c of groupWords(clean.slice(from, to), limits)) { plan.starts.push(k); k += c.words.length; }
    }
  });

  const captions = captionsFromPlan(clean, plan, limits);
  const splitter = aiWindows === windows.length ? 'ai' : aiWindows ? 'mixed' : 'rules';
  console.log(`[SPLIT] ${splitter} (${model}): ${clean.length} words → ${captions.length} captions in ${Date.now() - t0}ms, ${aiWindows}/${windows.length} window(s) by AI`);
  return { captions, splitter };
}
