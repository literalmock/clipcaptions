/**
 * HinglishProvider — Hybrid Groq + Sarvam transcription
 * =======================================================
 * Problem this solves:
 *   - Groq Whisper → accurate word timestamps, but outputs Devanagari (हैलो दोस्तों)
 *   - Sarvam AI    → natural Hinglish/Roman text (hello doston), but timestamps drift
 *
 * Solution: run both providers in parallel, then graft Sarvam's romanized words
 * onto Groq's accurate timestamps.
 *
 * Fallback chain (best → worst):
 *   1. Groq timestamps  + Sarvam text  (hybrid — ideal)
 *   2. Groq timestamps  + LLM transliteration (Groq llama-3.1-8b-instant, free)
 *   3. Groq timestamps  + mechanical Devanagari→Roman map
 *   4. Sarvam only (if Groq fails but Sarvam succeeds)
 *   5. Throw (both failed)
 */

import axios from 'axios';
import { TranscriptionProvider } from '../TranscriptionProvider.js';
import { GroqProvider } from './GroqProvider.js';
import { SarvamProvider } from './SarvamProvider.js';

// ── Devanagari → Roman transliteration map ────────────────────────────────────
// Used only as a last-resort fallback when both Sarvam and the LLM are unavailable.

const DEVA_MAP = {
  // Independent vowels
  'अ': 'a',  'आ': 'aa', 'इ': 'i',  'ई': 'ee', 'उ': 'u',  'ऊ': 'oo',
  'ए': 'e',  'ऐ': 'ai', 'ओ': 'o',  'औ': 'au', 'ऋ': 'ri', 'ॠ': 'ri',
  'ऌ': 'li', 'ॡ': 'li', 'अं': 'an','अः': 'ah',
  // Vowel signs (matras)
  'ा': 'a',  'ि': 'i',  'ी': 'ee', 'ु': 'u',  'ू': 'oo',
  'े': 'e',  'ै': 'ai', 'ो': 'o',  'ौ': 'au', 'ृ': 'ri',
  'ॉ': 'o',  'ॅ': 'e',
  // Consonants
  'क': 'k',   'ख': 'kh',  'ग': 'g',   'घ': 'gh',  'ङ': 'ng',
  'च': 'ch',  'छ': 'chh', 'ज': 'j',   'झ': 'jh',  'ञ': 'ny',
  'ट': 't',   'ठ': 'th',  'ड': 'd',   'ढ': 'dh',  'ण': 'n',
  'त': 't',   'थ': 'th',  'द': 'd',   'ध': 'dh',  'न': 'n',
  'प': 'p',   'फ': 'f',   'ब': 'b',   'भ': 'bh',  'म': 'm',
  'य': 'y',   'र': 'r',   'ल': 'l',   'व': 'v',
  'श': 'sh',  'ष': 'sh',  'स': 's',   'ह': 'h',
  // Nuktated consonants (Urdu-origin sounds)
  'क़': 'q',  'ख़': 'kh', 'ग़': 'gh', 'ज़': 'z',  'फ़': 'f',
  'ड़': 'r',  'ढ़': 'rh',
  // Anusvara / visarga / chandrabindu
  'ं': 'n',   'ँ': 'n',  'ः': 'h',
  // Halant (virama) — suppresses inherent 'a'; handled in loop
  '्': '',
  // Devanagari digits
  '०':'0','१':'1','२':'2','३':'3','४':'4',
  '५':'5','६':'6','७':'7','८':'8','९':'9',
  // Punctuation
  '।': '.', '॥': '.',
  // Nukta modifier (bare)
  '़': '',
};

// Characters classed as consonants (need inherent 'a' appended if no matra follows)
const CONSONANTS = new Set([
  'क','ख','ग','घ','ङ','च','छ','ज','झ','ञ',
  'ट','ठ','ड','ढ','ण','त','थ','द','ध','न',
  'प','फ','ब','भ','म','य','र','ल','व',
  'श','ष','स','ह',
  'क़','ख़','ग़','ज़','फ़','ड़','ढ़',
]);

// Matra characters (vowel signs that follow a consonant)
const MATRAS = new Set(['ा','ि','ी','ु','ू','े','ै','ो','ौ','ृ','ॉ','ॅ']);

// ── Provider ──────────────────────────────────────────────────────────────────

export class HinglishProvider extends TranscriptionProvider {
  constructor(config = {}) {
    super(config);
    this.groq   = new GroqProvider(config);
    this.sarvam = new SarvamProvider(config);
  }

  get name() { return 'hinglish'; }

  /**
   * The provider's "API key" is considered set if Groq key exists
   * (Sarvam is strongly preferred but optional — LLM fallback uses Groq key).
   */
  get apiKey() {
    return this.groq.apiKey;
  }

  get supportedLanguages() {
    return ['hi', 'hinglish', 'hindi', 'bn', 'gu', 'ta', 'te', 'kn', 'ml', 'mr', 'pa'];
  }

  // ── Main entry point ────────────────────────────────────────────────────────

  /**
   * @param {string} audioPath
   * @param {{ language?: string }} options
   * @returns {Promise<import('../TranscriptionProvider.js').TranscriptionResult>}
   */
  async transcribe(audioPath, options = {}) {
    const lang = options.language || 'hinglish';
    console.log(`[HINGLISH] Starting hybrid transcription (language: ${lang})`);

    // Map language option for each provider
    const groqOptions   = { ...options, language: lang };
    const sarvamOptions = { ...options, language: lang };

    // ── Run both in parallel ──────────────────────────────────────────────────
    const [groqResult, sarvamResult] = await Promise.allSettled([
      this.groq.transcribe(audioPath, groqOptions),
      this.sarvam.transcribe(audioPath, sarvamOptions),
    ]);

    const groqOk   = groqResult.status   === 'fulfilled';
    const sarvamOk = sarvamResult.status === 'fulfilled';

    if (groqOk) console.log(`[HINGLISH] Groq: ${groqResult.value.words.length} words`);
    else         console.warn(`[HINGLISH] Groq failed: ${groqResult.reason?.message}`);

    if (sarvamOk) console.log(`[HINGLISH] Sarvam: ${sarvamResult.value.words.length} words`);
    else          console.warn(`[HINGLISH] Sarvam failed: ${sarvamResult.reason?.message}`);

    // ── Case 1: Both succeeded ────────────────────────────────────────────────
    if (groqOk && sarvamOk) {
      const aligned = this._alignWords(
        groqResult.value.words,
        sarvamResult.value.words,
      );
      console.log(`[HINGLISH] Aligned: ${aligned.length} words`);
      this._logSample(aligned, 'groq+sarvam');
      return {
        words:    aligned,
        text:     aligned.map((w) => w.word).join(' '),
        language: lang,
        provider: 'hinglish (groq+sarvam)',
      };
    }

    // ── Case 2: Only Groq succeeded ───────────────────────────────────────────
    if (groqOk) {
      console.log('[HINGLISH] Sarvam unavailable — trying LLM transliteration…');
      const devanagariText = groqResult.value.words.map((w) => w.word).join(' ');

      const llmText = await this._transliterateWithLLM(devanagariText);
      if (llmText) {
        // Try to align LLM words onto Groq timestamps
        const llmWords  = llmText.trim().split(/\s+/).map((w) => ({ word: w }));
        const aligned   = this._alignWords(groqResult.value.words, llmWords);
        this._logSample(aligned, 'groq+llm');
        return {
          words:    aligned,
          text:     aligned.map((w) => w.word).join(' '),
          language: lang,
          provider: 'hinglish (groq+llm)',
        };
      }

      // LLM also failed — mechanical transliteration
      console.log('[HINGLISH] LLM unavailable — using mechanical transliteration');
      const transliterated = groqResult.value.words.map((w) => ({
        ...w,
        word: this._transliterateWord(w.word),
      }));
      this._logSample(transliterated, 'groq+mechanical');
      return {
        words:    transliterated,
        text:     transliterated.map((w) => w.word).join(' '),
        language: lang,
        provider: 'hinglish (groq+mechanical)',
      };
    }

    // ── Case 3: Only Sarvam succeeded ────────────────────────────────────────
    if (sarvamOk) {
      console.log('[HINGLISH] Groq unavailable — using Sarvam result as-is');
      return sarvamResult.value;
    }

    // ── Case 4: Both failed ───────────────────────────────────────────────────
    throw new Error(
      `HinglishProvider: both sub-providers failed.\n` +
      `  Groq:   ${groqResult.reason?.message}\n` +
      `  Sarvam: ${sarvamResult.reason?.message}`,
    );
  }

  // ── Word alignment ──────────────────────────────────────────────────────────

  /**
   * Grafts Sarvam's romanized words onto Groq's accurate timestamps.
   *
   * If counts are equal → simple 1:1 mapping.
   * If counts differ   → proportional dynamic alignment with fallback to
   *                      mechanical transliteration for unmatched Groq words.
   *
   * @param {Array<{word,start,end,confidence}>} groqWords   - source of timing
   * @param {Array<{word}>}                      sarvamWords - source of text
   * @returns {Array<{word,start,end,confidence}>}
   */
  _alignWords(groqWords, sarvamWords) {
    if (!groqWords.length) return [];
    if (!sarvamWords.length) {
      // Nothing to align — transliterate all Groq words mechanically
      return groqWords.map((gw) => ({ ...gw, word: this._transliterateWord(gw.word) }));
    }

    // Perfect match — simple 1:1
    if (groqWords.length === sarvamWords.length) {
      return groqWords.map((gw, i) => ({
        word:       sarvamWords[i].word,
        start:      gw.start,
        end:        gw.end,
        confidence: gw.confidence,
      }));
    }

    return this._dynamicAlign(groqWords, sarvamWords);
  }

  /**
   * Proportional alignment for when word counts differ.
   *
   * Core idea: both sequences represent the same speech, so word i/N in
   * Groq corresponds to roughly word i/N in Sarvam. We walk Groq words
   * in order and consume the Sarvam word whose proportional position is
   * closest, merging or splitting as needed.
   *
   * @param {Array<{word,start,end,confidence}>} groqWords
   * @param {Array<{word}>}                      sarvamWords
   */
  _dynamicAlign(groqWords, sarvamWords) {
    const result = [];
    let si = 0; // pointer into sarvamWords

    for (let gi = 0; gi < groqWords.length; gi++) {
      const gw = groqWords[gi];

      if (si >= sarvamWords.length) {
        // Exhausted Sarvam words — transliterate tail
        result.push({ ...gw, word: this._transliterateWord(gw.word) });
        continue;
      }

      const groqRatio   = gi / groqWords.length;
      const sarvamRatio = si / sarvamWords.length;
      const drift       = sarvamRatio - groqRatio; // positive = Sarvam is ahead

      if (Math.abs(drift) < 0.25) {
        // Roughly aligned — 1:1 mapping
        result.push({
          word:       sarvamWords[si].word,
          start:      gw.start,
          end:        gw.end,
          confidence: gw.confidence,
        });
        si++;
      } else if (drift < -0.25) {
        // Sarvam is behind Groq — Sarvam has more words for this region.
        // Consume one Sarvam word, then check if more should merge here.
        let merged = sarvamWords[si].word;
        si++;
        while (si < sarvamWords.length) {
          const nextSarvamRatio = si / sarvamWords.length;
          const nextGroqRatio   = (gi + 1) / groqWords.length;
          if (nextSarvamRatio < nextGroqRatio) {
            merged += ' ' + sarvamWords[si].word;
            si++;
          } else {
            break;
          }
        }
        result.push({ word: merged, start: gw.start, end: gw.end, confidence: gw.confidence });
      } else {
        // drift > 0.25 — Sarvam is ahead; Groq has more words for this region.
        // Skip consuming a Sarvam word — transliterate this Groq word.
        result.push({ ...gw, word: this._transliterateWord(gw.word) });
        // Don't advance si — it will be consumed by a later Groq word
      }
    }

    return result;
  }

  // ── LLM-based transliteration ───────────────────────────────────────────────

  /**
   * Sends Devanagari text to Groq's free LLM (llama-3.1-8b-instant) and asks
   * it to return natural Hinglish (Roman-script Hindi).
   *
   * This is dramatically better than the mechanical map for nuanced words
   * like "हूँ" → "hun" vs the map's "haan".
   *
   * @param {string} devanagariText
   * @returns {Promise<string|null>} Hinglish text, or null on failure
   */
  async _transliterateWithLLM(devanagariText) {
    if (!this.groq.apiKey) return null;
    if (!devanagariText?.trim()) return null;

    try {
      const response = await axios.post(
        'https://api.groq.com/openai/v1/chat/completions',
        {
          model: 'llama-3.1-8b-instant',
          messages: [
            {
              role: 'system',
              content:
                'You are a Hindi to Hinglish transliterator. ' +
                'Convert the Hindi (Devanagari) text to natural Hinglish using Roman letters, ' +
                'exactly how an Indian person casually types Hindi online.\n\n' +
                'Rules:\n' +
                '- Keep the EXACT same words and order — do NOT translate or paraphrase\n' +
                '- Do NOT convert to English; just write Hindi words in Roman letters\n' +
                '- Use natural spellings: "kya" not "kyaa", "hai" not "hain", "nahi" not "nahin"\n' +
                '- Keep English words (if any) as English\n' +
                '- Output ONLY the transliterated text — no explanations, no quotes',
            },
            { role: 'user', content: devanagariText },
          ],
          temperature: 0,
          max_tokens: Math.min(devanagariText.length * 3, 1024),
        },
        {
          headers: {
            Authorization: `Bearer ${this.groq.apiKey}`,
            'Content-Type': 'application/json',
          },
          timeout: 12_000, // 12 s — well within Groq's free-tier latency
        },
      );

      const text = response.data.choices?.[0]?.message?.content?.trim();
      if (!text) throw new Error('Empty LLM response');

      console.log(`[HINGLISH] LLM: "${devanagariText.slice(0, 40)}…" → "${text.slice(0, 40)}…"`);
      return text;
    } catch (err) {
      console.warn(`[HINGLISH] LLM transliteration failed: ${err.message}`);
      return null;
    }
  }

  // ── Mechanical transliteration ──────────────────────────────────────────────

  /**
   * Converts a single Devanagari word to Roman script using a character map.
   * Last-resort fallback — good enough for most common Hindi words.
   *
   * Rules applied, in order per character:
   *   1. If already Latin, return as-is
   *   2. Consonant + halant (्) → consonant without inherent 'a'
   *   3. Consonant + matra → consonant + mapped vowel
   *   4. Standalone consonant → consonant + inherent 'a'
   *   5. Standalone vowel / special → direct map
   *
   * @param {string} word
   * @returns {string}
   */
  _transliterateWord(word) {
    if (!word) return '';
    // Already Roman (ASCII letters/digits/punctuation) — leave as-is
    if (/^[\x20-\x7E]+$/.test(word)) return word;

    const chars  = [...word]; // spread handles multi-byte Devanagari codepoints
    let result   = '';
    let i        = 0;

    while (i < chars.length) {
      const ch   = chars[i];
      const next = chars[i + 1];

      // Try two-char compound first (e.g. "अं", "अः")
      const twoChar = ch + (next || '');
      if (DEVA_MAP[twoChar] !== undefined) {
        result += DEVA_MAP[twoChar];
        i += 2;
        continue;
      }

      if (CONSONANTS.has(ch)) {
        const mapped = DEVA_MAP[ch] || ch;
        if (next === '्') {
          // Halant — drop inherent 'a', skip halant
          result += mapped;
          i += 2;
        } else if (next && MATRAS.has(next)) {
          // Consonant + vowel sign
          result += mapped + (DEVA_MAP[next] || '');
          i += 2;
        } else if (next === 'ं') {
          // Anusvara after consonant — nasalise
          result += mapped + 'an';
          i += 2;
        } else {
          // Consonant with implicit inherent 'a'
          result += mapped + 'a';
          i++;
        }
      } else if (DEVA_MAP[ch] !== undefined) {
        result += DEVA_MAP[ch];
        i++;
      } else {
        // Unknown — keep verbatim
        result += ch;
        i++;
      }
    }

    // Post-processing: normalize common patterns to natural Hinglish spelling
    return result
      .replace(/aaa+/g, 'a')
      .replace(/aa/g, 'a')      // "baat" not "baat" → keep one 'a' for short vowels
      .replace(/ee/g, 'i')      // "theek" not "theek"
      .replace(/oo/g, 'u')      // "hoon" not "hoon"
      .replace(/chha/g, 'cha')  // "achha" is fine but simplify to "acha"
      .replace(/\.+/g, '.')
      .trim()
      || word; // Return original if result is empty
  }

  // ── Logging helper ──────────────────────────────────────────────────────────

  _logSample(words, via) {
    if (!words.length) return;
    const sample = words.slice(0, 5)
      .map((w) => `"${w.word}"[${w.start?.toFixed(2) ?? '?'}s]`)
      .join(' ');
    console.log(`[HINGLISH] via ${via} — sample: ${sample}`);
  }
}
