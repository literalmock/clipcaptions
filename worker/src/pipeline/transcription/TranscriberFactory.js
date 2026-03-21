/**
 * TranscriberFactory — Provider registry & factory
 * ==================================================
 * Single entry point used by the transcription pipeline to obtain a
 * configured provider instance.  Adding a new provider in the future
 * requires only:
 *   1. Create providers/NewProvider.js
 *   2. Add one line to PROVIDERS below
 *   3. Add the ENV_VARS entry for the key-check warning
 */

import { SarvamProvider }    from './providers/SarvamProvider.js';
import { GroqProvider }      from './providers/GroqProvider.js';
import { OpenAIProvider }    from './providers/OpenAIProvider.js';
import { HinglishProvider }  from './providers/HinglishProvider.js';

// ── Registry ──────────────────────────────────────────────────────────────────

const PROVIDERS = {
  sarvam:   SarvamProvider,
  groq:     GroqProvider,
  openai:   OpenAIProvider,
  hinglish: HinglishProvider,  // hybrid: Groq timestamps + Sarvam romanized text
};

/** Map from provider ID → expected environment variable name */
const ENV_VARS = {
  sarvam:   'SARVAM_API_KEY',
  groq:     'GROQ_API_KEY',
  openai:   'OPENAI_API_KEY',
  hinglish: 'GROQ_API_KEY (+ SARVAM_API_KEY for best results)',
};

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Create and return a transcription provider instance.
 *
 * @param {string} [providerName='sarvam'] - 'sarvam' | 'groq' | 'openai' | 'hinglish'
 * @param {Object} [config]                - Optional key overrides (useful for testing)
 * @returns {import('./TranscriptionProvider.js').TranscriptionProvider}
 */
export function createTranscriber(providerName = 'sarvam', config = {}) {
  const ProviderClass = PROVIDERS[providerName];

  if (!ProviderClass) {
    const available = Object.keys(PROVIDERS).join(', ');
    throw new Error(
      `Unknown transcription provider: "${providerName}". Available: ${available}`
    );
  }

  const instance = new ProviderClass(config);

  if (!instance.apiKey) {
    const envVar = ENV_VARS[providerName] || '(unknown)';
    console.warn(
      `[TRANSCRIBE] ⚠️  No API key for "${providerName}". ` +
      `Set ${envVar} in your .env file.`
    );
  } else {
    console.log(`[TRANSCRIBE] Using provider: ${instance.name}`);
  }

  return instance;
}

/**
 * Returns metadata for every registered provider, including whether a
 * valid API key is present in the environment.
 *
 * Used by the GET /api/transcription/providers endpoint.
 *
 * @returns {Array<{ id: string, name: string, languages: string[], hasKey: boolean }>}
 */
export function getAvailableProviders() {
  return Object.entries(PROVIDERS).map(([id, ProviderClass]) => {
    const instance = new ProviderClass();
    return {
      id,
      name:      instance.name,
      languages: instance.supportedLanguages,
      hasKey:    Boolean(instance.apiKey),
    };
  });
}

export { PROVIDERS };
