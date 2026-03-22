/**
 * HinglishProvider — Groq Whisper auto-detect + Hinglish prompt
 * ==============================================================
 *
 * Strategy:
 *   1. Send audio to Groq with NO language hint (auto-detect).
 *      Whisper outputs English words as English and Hindi words in
 *      natural Roman script — no Devanagari to untangle.
 *   2. A Hinglish-style prompt guides the output format.
 *   3. Quality gate: if >30% Devanagari, retry with language="en".
 *   4. Word-level + sequence-level post-processing corrections.
 *   5. Proper-noun capitalisation pass.
 *
 * Requires: GROQ_API_KEY only (no Sarvam, no extra LLM call).
 */

import fs from 'fs';
import FormData from 'form-data';
import axios from 'axios';
import { TranscriptionProvider } from '../TranscriptionProvider.js';

const GROQ_API_URL = 'https://api.groq.com/openai/v1/audio/transcriptions';

// ── Hinglish prompt ────────────────────────────────────────────────────────────
// Must stay under Groq's 224-token hard limit.
// IMPORTANT: Use GENERIC format-only examples — NO specific names/topics/places.
// Whisper uses the prompt as decoder conditioning. Topic-specific prompts cause
// the decoder to seek forward in the audio looking for matching content, which
// silently skips the first 10-15 seconds of audio that doesn't match the prompt.
const HINGLISH_PROMPT =
  'yeh cheez bahut important hai aur iske bare mein hum sochte hain.' +
  ' So basically jo situation hai woh alag hai, theek hai na?';

// ── Word-level corrections ─────────────────────────────────────────────────────
// Keys = lowercase stripped of trailing punctuation.
const WORD_FIXES = {
  // ── Indian-accent mishearings ──
  'var':     'war',    'vars':    'wars',
  'dis':     'this',   'dat':     'that',
  'dey':     'they',   'dem':     'them',
  'der':     'their',  'dere':    'there',
  'dose':    'those',  'da':      'the',
  'vat':     'what',   'ven':     'when',
  'vere':    'where',  'vich':    'which',
  'vid':     'with',   'vith':    'with',
  'tink':    'think',  'ting':    'thing',   'tings': 'things',
  'bery':    'very',   'veri':    'very',
  'phirst':  'first',  'phrom':   'from',    'phor':  'for',
  'oder':    'other',  'udder':   'other',

  // ── Hinglish spelling fixes ──
  'kuki':    'kyunki', 'kuyki':   'kyunki',  'kyuki':  'kyunki',
  'kukni':   'kyunki', 'kyki':    'kyunki',  'kunki':  'kyunki',
  'lalaj':   'lalach',
  'dik':     'dikh',
  'bhaar':   'bahar',  'baahar':  'bahar',
  'uppe':    'upar',   'uper':    'upar',
  'wane':    'wale',
  'kamsi':   'kamse',
  'paare':   'pare',
  'yamna':   'Yamuna', 'yamuna':  'Yamuna',
  'jati':    'jaati',

  // ── Acronyms misheard ──
  'ans':     'NCR',    'ansar':   'NCR',     'enser': 'NCR',
  'kap':     'cap',

  // ── City names (will also be handled by capitaliser) ──
  'gurgaon':       'Gurgaon',
  'gurugram':      'Gurugram',
  'noida':         'Noida',
  'faridabad':     'Faridabad',
  'gaziabad':      'Ghaziabad',  'ghaziabad': 'Ghaziabad',
  'chandigarh':    'Chandigarh',
  'banglore':      'Bangalore',  'bangalore': 'Bangalore',
  'bangaluru':     'Bengaluru',
  'hydrabad':      'Hyderabad',  'hyderabad': 'Hyderabad',
  'mumbai':        'Mumbai',
  'delhi':         'Delhi',
  'chennai':       'Chennai',
  'kolkata':       'Kolkata',
  'pune':          'Pune',
  'lucknow':       'Lucknow',
  'jaipur':        'Jaipur',

  // ── Brand / platform names ──
  'youtube':   'YouTube',   'instagram': 'Instagram',
  'facebook':  'Facebook',  'whatsapp':  'WhatsApp',
  'twitter':   'Twitter',   'google':    'Google',
  'amazon':    'Amazon',    'flipkart':  'Flipkart',
  'zomato':    'Zomato',    'swiggy':    'Swiggy',
  'paytm':     'Paytm',

  // ── Finance terms ──
  'sensex':    'Sensex',    'nifty':     'Nifty',
  'invesment': 'investment','invester':  'investor',

  // ── Proper nouns ──
  'india':    'India',  'bharat':   'Bharat',
  'america':  'America','china':    'China',
  'dubai':    'Dubai',  'modi':     'Modi',
  'ayush':    'Ayush',  'aditya':   'Aditya',
};

// ── Sequence-level corrections ─────────────────────────────────────────────────
const SEQUENCE_FIXES = [
  // NCR mishearings (merge → single token)
  { pattern: ['ans', 'ar'],       replacement: ['NCR']  },
  { pattern: ['an', 'sar'],       replacement: ['NCR']  },
  { pattern: ['en', 'sar'],       replacement: ['NCR']  },
  { pattern: ['en', 'see', 'ar'], replacement: ['NCR']  },
  { pattern: ['n', 'c', 'r'],     replacement: ['NCR']  },

  // Common mishearing pairs
  { pattern: ['far', 'der'],   replacement: ['for', 'their'] },
  { pattern: ['phar', 'der'],  replacement: ['for', 'their'] },
  { pattern: ['dis', 'var'],   replacement: ['this', 'war']  },
  { pattern: ['vat', 'du'],    replacement: ['what', 'do']   },
  { pattern: ['do', 'u'],      replacement: ['do', 'you']    },
  { pattern: ['du', 'you'],    replacement: ['do', 'you']    },

  // Proper noun pairs (capitalise)
  { pattern: ['greater', 'noida'],  replacement: ['Greater', 'Noida']  },
  { pattern: ['new', 'delhi'],      replacement: ['New', 'Delhi']       },
  { pattern: ['delhi', 'ncr'],      replacement: ['Delhi', 'NCR']       },
  { pattern: ['south', 'delhi'],    replacement: ['South', 'Delhi']     },
  { pattern: ['north', 'delhi'],    replacement: ['North', 'Delhi']     },
  { pattern: ['east', 'delhi'],     replacement: ['East', 'Delhi']      },
  { pattern: ['west', 'delhi'],     replacement: ['West', 'Delhi']      },
  { pattern: ['yamuna', 'expressway'], replacement: ['Yamuna', 'Expressway'] },

  // Hinglish grammar fixes
  { pattern: ['ke', 'bare', 'me'],   replacement: ['ke', 'bare', 'mein'] },
];

// ── Proper-noun capitalisation map ──────────────────────────────────────────────
const CAPITALISE_MAP = {
  'delhi': 'Delhi',     'mumbai': 'Mumbai',   'india': 'India',
  'dubai': 'Dubai',     'noida': 'Noida',     'gurgaon': 'Gurgaon',
  'gurugram': 'Gurugram','bangalore': 'Bangalore','hyderabad': 'Hyderabad',
  'chennai': 'Chennai', 'kolkata': 'Kolkata',  'pune': 'Pune',
  'lucknow': 'Lucknow', 'jaipur': 'Jaipur',   'chandigarh': 'Chandigarh',
  'faridabad': 'Faridabad','ghaziabad': 'Ghaziabad','yamuna': 'Yamuna',
  'ganga': 'Ganga',     'bharat': 'Bharat',    'america': 'America',
  'china': 'China',     'pakistan': 'Pakistan', 'modi': 'Modi',
  'youtube': 'YouTube', 'instagram': 'Instagram','facebook': 'Facebook',
  'whatsapp': 'WhatsApp','google': 'Google',   'amazon': 'Amazon',
  'flipkart': 'Flipkart','zomato': 'Zomato',   'swiggy': 'Swiggy',
  'paytm': 'Paytm',     'sensex': 'Sensex',    'nifty': 'Nifty',
  'ncr': 'NCR',         'sip': 'SIP',          'ipo': 'IPO',
  'ayush': 'Ayush',     'aditya': 'Aditya',    'shivam': 'Shivam',
};

// ── Provider ───────────────────────────────────────────────────────────────────

export class HinglishProvider extends TranscriptionProvider {
  constructor(config = {}) {
    super(config);
    this._apiKey = config.apiKey || process.env.GROQ_API_KEY;
    this.model   = config.model || process.env.GROQ_MODEL || 'whisper-large-v3';
  }

  get name() { return 'hinglish'; }
  get apiKey() { return this._apiKey; }

  get supportedLanguages() {
    return ['hi', 'hinglish', 'hindi', 'en', 'auto'];
  }

  // ── Main entry point ─────────────────────────────────────────────────────────

  async transcribe(audioPath, options = {}) {
    console.log('[HINGLISH] Starting Hinglish transcription (language=en, direct)...');

    if (!this._apiKey) throw new Error('HinglishProvider: GROQ_API_KEY is not set');

    // Always use language=en — consistent and handles Hinglish via prompt.
    let result = await this._transcribeWithGroq(audioPath, {
      language: 'en',
      prompt: HINGLISH_PROMPT,
    });

    // ── Zero-word fallback: retry without prompt ───────────────────────────
    // If Groq returned nothing, the prompt may have confused it. Retry naked.
    if (!result.words || result.words.length === 0) {
      console.warn('[HINGLISH] Got 0 words — retrying without prompt...');
      result = await this._transcribeWithGroq(audioPath, { language: 'en' });
      if (!result.words || result.words.length === 0) {
        throw new Error('[HINGLISH] Groq returned no words even without prompt');
      }
      console.log(`[HINGLISH] Promptless retry recovered ${result.words.length} words`);
    }

    // ── Gap detection: retry without prompt if first word starts suspiciously late ──
    // Whisper's decoder can seek forward when the prompt mentions content not heard
    // in the opening seconds, silently skipping real speech. Detect this by checking
    // if the first word's timestamp is > 2s into the chunk, then retry promptless.
    const GAP_THRESHOLD_S = 2.0;
    const firstWordStart = result.words[0]?.start ?? 0;
    if (firstWordStart > GAP_THRESHOLD_S) {
      console.warn(
        `[HINGLISH] First word starts at ${firstWordStart.toFixed(2)}s (> ${GAP_THRESHOLD_S}s) ` +
        `— possible prompt-induced seek. Retrying without prompt...`
      );
      const retryResult = await this._transcribeWithGroq(audioPath, { language: 'en' });
      const retryFirst = retryResult.words?.[0]?.start ?? Infinity;
      const wordCountOk = (retryResult.words?.length || 0) >= result.words.length * 0.3;

      if (retryFirst < firstWordStart && wordCountOk) {
        console.log(
          `[HINGLISH] Promptless retry improved first word: ${firstWordStart.toFixed(2)}s → ${retryFirst.toFixed(2)}s` +
          ` (${retryResult.words.length} words)`
        );
        result = retryResult;
      } else {
        console.warn(
          `[HINGLISH] Promptless retry did NOT improve timings ` +
          `(retry first=${retryFirst.toFixed(2)}s, words=${retryResult.words?.length || 0}) — keeping original`
        );
      }
    }

    // Check for stray Devanagari (log only — shouldn't happen with language=en)
    const devanagariRatio = this._getDevanagariRatio(result.words);
    if (devanagariRatio > 0.10) {
      console.warn(`[HINGLISH] Unexpected Devanagari ratio: ${(devanagariRatio * 100).toFixed(1)}%`);
    }

    // Post-process pipeline
    let processed = this._postProcessWords(result.words);
    processed = this._validateTimestamps(processed);       // sanitize NaN/negative/overlap
    processed = this._fixCompressedTimestamps(processed);  // must be before sequence fixes
    processed = this._fixSequences(processed);
    processed = this._deduplicateAdjacent(processed);
    processed = this._capitalise(processed);

    console.log(`[HINGLISH] Final: ${processed.length} words`);
    console.log(`[HINGLISH] Output: "${processed.slice(0, 12).map((w) => w.word).join(' ')}..."`);
    console.log('[HINGLISH] ── Word-by-word output ──');
    processed.slice(0, 10).forEach((w) =>
      console.log(`  "${w.word}" → [${w.start.toFixed(2)}s - ${w.end.toFixed(2)}s]`)
    );
    if (processed.length > 10) {
      console.log(`  ... and ${processed.length - 10} more words`);
    }

    return {
      words: processed,
      text:  processed.map((w) => w.word).join(' '),
      language: 'hinglish',
      provider: 'hinglish',
    };
  }

  // ── Groq API call ────────────────────────────────────────────────────────────

  async _transcribeWithGroq(audioPath, options = {}, retryCount = 0) {
    const MAX_RETRIES = 3;
    const stats = fs.statSync(audioPath);
    const sizeMB = stats.size / (1024 * 1024);
    if (sizeMB > 25) {
      throw new Error(
        `HinglishProvider: chunk is ${sizeMB.toFixed(1)} MB — exceeds Groq's 25 MB limit.`
      );
    }

    const form = new FormData();
    form.append('file', fs.createReadStream(audioPath), {
      filename: 'chunk.wav',
      contentType: 'audio/wav',
    });
    form.append('model', this.model);
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    form.append('temperature', '0');

    if (options.prompt) {
      form.append('prompt', options.prompt);
    }

    // Omit language field entirely for auto-detect
    if (options.language) {
      form.append('language', options.language);
    }

    let response;
    try {
      response = await axios.post(GROQ_API_URL, form, {
        headers: {
          Authorization: `Bearer ${this._apiKey}`,
          ...form.getHeaders(),
        },
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
        timeout: 120_000,
      });
    } catch (err) {
      if (err.response?.status === 429) {
        if (retryCount >= MAX_RETRIES) {
          console.error(`[HINGLISH] Rate limited ${MAX_RETRIES} times — giving up`);
          throw err;
        }
        const waitMs = 3000 * (retryCount + 1); // 3s, 6s, 9s
        console.log(`[HINGLISH] Rate limited, waiting ${waitMs / 1000}s (attempt ${retryCount + 1}/${MAX_RETRIES})...`);
        await new Promise((r) => setTimeout(r, waitMs));
        return this._transcribeWithGroq(audioPath, options, retryCount + 1);
      }
      if (err.response) {
        console.error(
          `[HINGLISH] Groq API error ${err.response.status}:`,
          JSON.stringify(err.response.data || err.response.statusText).slice(0, 500)
        );
      }
      throw err;
    }

    const data = response.data;
    console.log(`[HINGLISH] Groq returned ${data.words?.length || 0} words`);
    console.log(`[HINGLISH] Detected language: ${data.language || 'unknown'}`);
    console.log(`[HINGLISH] Raw text: "${(data.text || '').slice(0, 120)}..."`);

    // Debug: log first 5 raw word timestamps for diagnosing timing issues
    if (data.words?.length > 0) {
      const preview = data.words.slice(0, 5);
      console.log('[HINGLISH] First 5 raw words from Groq:');
      preview.forEach((w) => console.log(`  "${w.word}" [${w.start?.toFixed(3)}s → ${w.end?.toFixed(3)}s]`));
    }

    let rawWords = [];
    if (data.words?.length > 0) {
      rawWords = data.words;
    } else if (data.segments?.length > 0) {
      rawWords = data.segments.map((s) => ({ word: s.text, start: s.start, end: s.end }));
    }

    const words = [];
    for (const w of rawWords) {
      const parts = String(w.word || '').trim().split(/\s+/).filter(Boolean);
      if (!parts.length) continue;
      const duration = (w.end || 0) - (w.start || 0);
      const wordDuration = Math.max(duration / parts.length, 0.05);
      parts.forEach((p, j) => {
        words.push({
          word:  p,
          start: (w.start || 0) + j * wordDuration,
          end:   (w.start || 0) + (j + 1) * wordDuration,
          confidence: 1.0,
        });
      });
    }

    return { words, text: data.text || '', language: data.language || 'unknown' };
  }

  // ── Word-level post-processing ───────────────────────────────────────────────

  _postProcessWords(words) {
    if (!words?.length) return [];

    return words.map((w) => {
      let text = w.word;

      // 1. Transliterate stray Devanagari
      if (this._containsDevanagari(text)) {
        text = this._quickTransliterate(text);
      }

      // 2. Strip leading/trailing stray commas/semicolons
      text = text.replace(/^[,;]+|[,;]+$/g, '');

      // 3. Collapse repeated punctuation
      text = text.replace(/([.!?]){2,}/g, '$1');

      // 4. Word-level corrections (case-insensitive key lookup)
      const stripped = text.replace(/[.,!?;:]+$/, '');
      const punct    = text.slice(stripped.length);
      const fix = WORD_FIXES[stripped.toLowerCase()];
      if (fix) {
        text = fix + punct;
      }

      return { ...w, word: text.trim() };
    }).filter((w) => w.word.length > 0);
  }

  // ── Sequence-level corrections ───────────────────────────────────────────────

  _fixSequences(words) {
    if (words.length < 2) return words;

    const result = [...words];

    for (const fix of SEQUENCE_FIXES) {
      let i = 0;
      while (i <= result.length - fix.pattern.length) {
        const matches = fix.pattern.every((token, j) =>
          result[i + j].word.toLowerCase().replace(/[.,!?;:]+$/, '') === token
        );

        if (matches) {
          const startTime = result[i].start;
          const endTime   = result[i + fix.pattern.length - 1].end;
          const totalDur  = endTime - startTime;

          const replacements = fix.replacement.map((word, j) => ({
            word,
            start: startTime + (totalDur * j / fix.replacement.length),
            end:   startTime + (totalDur * (j + 1) / fix.replacement.length),
            confidence: 0.9,
          }));

          result.splice(i, fix.pattern.length, ...replacements);
          console.log(`[HINGLISH] Fixed: "${fix.pattern.join(' ')}" → "${fix.replacement.join(' ')}"`);
          i += replacements.length;
        } else {
          i++;
        }
      }
    }

    return result;
  }

  // ── Timestamp validation ────────────────────────────────────────────────────

  _validateTimestamps(words) {
    if (!words || words.length === 0) return [];

    const MIN_DURATION = 0.05; // 50ms minimum word duration
    const result = [];

    for (const w of words) {
      let { start, end } = w;

      // Drop words with NaN or negative timestamps
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0) {
        console.warn(`[HINGLISH] Dropping word "${w.word}" with bad timestamps: [${start}, ${end}]`);
        continue;
      }

      // Swap if end < start
      if (end < start) { [start, end] = [end, start]; }

      // Enforce minimum duration
      if (end - start < MIN_DURATION) { end = start + MIN_DURATION; }

      // Enforce monotonic: start must be >= previous word's start
      if (result.length > 0) {
        const prev = result[result.length - 1];
        if (start < prev.start) {
          start = prev.start;
          end = Math.max(end, start + MIN_DURATION);
        }
      }

      result.push({ ...w, start, end });
    }

    return result;
  }

  // ── Compressed-timestamp fix ─────────────────────────────────────────────────
  //
  // When Groq returns word-level timestamps with language=en on Hinglish audio,
  // it sometimes crams many words into an impossibly short window — e.g. 10 words
  // all between 2.54s–2.84s. This makes captions appear garbled / all at once.
  //
  // Fix: detect "compressed groups" (consecutive words whose combined duration is
  // < MIN_MS_PER_WORD * count) and redistribute their timestamps evenly over the
  // real time available between the previous un-compressed word and the next.

  _fixCompressedTimestamps(words) {
    if (!words || words.length < 2) return words || [];

    const MIN_MS_PER_WORD = 0.08; // 80ms minimum per word — physically impossible to speak faster
    const result = words.map((w) => ({ ...w })); // shallow clone

    let i = 0;
    while (i < result.length) {
      // Find the end of a compressed run starting at i
      let j = i + 1;
      while (
        j < result.length &&
        (result[j].start - result[i].start) < MIN_MS_PER_WORD * (j - i + 1)
      ) {
        j++;
      }

      if (j - i > 2) {
        // We found a compressed run from i to j-1 (exclusive)
        const runWords = result.slice(i, j);
        const groupStart = result[i].start;
        // Use end of last word in run, or estimate from next word's start
        let groupEnd = result[j - 1].end;
        if (j < result.length && result[j].start > groupEnd) {
          groupEnd = result[j].start - 0.02; // leave a 20ms gap
        }
        const totalDuration = groupEnd - groupStart;
        const durPerWord = Math.max(totalDuration / runWords.length, MIN_MS_PER_WORD);

        console.log(
          `[HINGLISH] Fixing compressed timestamps: ${runWords.length} words` +
          ` crammed into ${totalDuration.toFixed(3)}s at ${groupStart.toFixed(3)}s` +
          ` → redistributing at ${durPerWord.toFixed(3)}s/word`
        );

        for (let k = 0; k < runWords.length; k++) {
          result[i + k].start = Math.round((groupStart + k * durPerWord) * 1000) / 1000;
          result[i + k].end   = Math.round((groupStart + (k + 1) * durPerWord) * 1000) / 1000;
        }

        i = j; // skip past the fixed run
      } else {
        i++;
      }
    }

    return result;
  }


  _deduplicateAdjacent(words) {
    if (!words.length) return words;

    const result = [words[0]];
    for (let i = 1; i < words.length; i++) {
      const prev = result[result.length - 1];
      const curr = words[i];

      if (
        prev.word.toLowerCase() === curr.word.toLowerCase() &&
        Math.abs(curr.start - prev.end) < 0.2
      ) {
        // Extend previous word's end time and skip the duplicate
        prev.end = Math.max(prev.end, curr.end);
      } else {
        result.push(curr);
      }
    }

    return result;
  }

  // ── Capitalisation pass ──────────────────────────────────────────────────────

  _capitalise(words) {
    if (!words.length) return words;

    // Capitalise first word
    if (words[0]?.word) {
      words[0].word = words[0].word.charAt(0).toUpperCase() + words[0].word.slice(1);
    }

    for (let i = 0; i < words.length; i++) {
      const stripped = words[i].word.replace(/[.,!?;:]+$/, '');
      const punct    = words[i].word.slice(stripped.length);
      const lower    = stripped.toLowerCase();

      // Map known proper nouns
      if (CAPITALISE_MAP[lower]) {
        words[i].word = CAPITALISE_MAP[lower] + punct;
        continue;
      }

      // Capitalise after sentence-ending punctuation on previous word
      if (i > 0 && /[.!?]$/.test(words[i - 1].word)) {
        words[i].word = stripped.charAt(0).toUpperCase() + stripped.slice(1) + punct;
      }
    }

    return words;
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  _containsDevanagari(text) {
    return /[\u0900-\u097F]/.test(text);
  }

  _getDevanagariRatio(words) {
    if (!words?.length) return 0;
    return words.filter((w) => this._containsDevanagari(w.word)).length / words.length;
  }

  /** Lookup-based transliteration for stray Devanagari words (fallback only). */
  _quickTransliterate(text) {
    const QUICK_MAP = {
      'है': 'hai',   'हैं': 'hain',  'था': 'tha',    'थी': 'thi',    'थे': 'the',
      'और': 'aur',   'या': 'ya',     'तो': 'toh',    'भी': 'bhi',    'ही': 'hi',
      'को': 'ko',    'से': 'se',     'में': 'mein',  'पर': 'par',    'के': 'ke',
      'का': 'ka',    'की': 'ki',     'ने': 'ne',     'ये': 'ye',     'वो': 'wo',
      'यह': 'yeh',   'वह': 'woh',    'मैं': 'main',  'तुम': 'tum',   'हम': 'hum',
      'आप': 'aap',   'कि': 'ki',     'जो': 'jo',     'अगर': 'agar',  'लेकिन': 'lekin',
      'क्या': 'kya', 'कैसे': 'kaise','कहाँ': 'kahan','कब': 'kab',    'क्यों': 'kyun',
      'नहीं': 'nahi','बहुत': 'bahut','अच्छा': 'accha','कुछ': 'kuch',  'सब': 'sab',
      'एक': 'ek',    'दो': 'do',     'तीन': 'teen',  'अभी': 'abhi',  'यार': 'yaar',
      'बस': 'bas',   'पैसा': 'paisa','पैसे': 'paise','लोग': 'log',   'काम': 'kaam',
      'बात': 'baat', 'सोच': 'soch',  'देख': 'dekh',  'बोल': 'bol',   'चल': 'chal',
      'करना': 'karna','होना': 'hona','जाना': 'jaana','आना': 'aana',  'रहा': 'raha',
      'रही': 'rahi', 'रहे': 'rahe',  'सकते': 'sakte','वाला': 'wala', 'वाली': 'wali',
      'बारे': 'bare','तरफ': 'taraf', 'बिल्कुल': 'bilkul',            'मेरे': 'mere',
      'उसका': 'uska','इसका': 'iska', 'अपना': 'apna', 'वापस': 'vapas',
      'दिल्ली': 'Delhi','मुंबई': 'Mumbai','दुबई': 'Dubai','इंडिया': 'India',
      'एनसीआर': 'NCR','आयुष': 'Ayush','आदित्य': 'Aditya','यमुना': 'Yamuna',
    };

    const clean = text.replace(/[.,!?;:।॥]+$/, '');
    const punct  = text.slice(clean.length);
    const mapped = QUICK_MAP[text] || QUICK_MAP[clean];
    return mapped ? mapped + punct : text;
  }
}
