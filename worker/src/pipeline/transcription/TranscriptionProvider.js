/**
 * TranscriptionProvider — Base class / interface
 * ================================================
 * Defines the contract that ALL transcription providers must follow.
 * Every provider receives a WAV audio chunk and must return a
 * unified TranscriptionResult so the pipeline doesn't care which
 * provider is actually used.
 */

/**
 * Unified word timestamp format — every provider must normalize to this.
 * @typedef {Object} TranscribedWord
 * @property {string} word       - The transcribed word
 * @property {number} start      - Start time in seconds (relative to chunk start)
 * @property {number} end        - End time in seconds (relative to chunk start)
 * @property {number} [confidence] - Optional confidence score 0–1
 */

/**
 * Unified transcription result returned by every provider.
 * @typedef {Object} TranscriptionResult
 * @property {TranscribedWord[]} words    - Array of word-level timestamps
 * @property {string}            text     - Full transcript text
 * @property {string}            language - Detected or specified language code
 * @property {string}            provider - Which provider produced this result
 */

export class TranscriptionProvider {
  constructor(config = {}) {
    this.config = config;
  }

  /**
   * Transcribe a single audio chunk.
   *
   * @param {string} audioPath   - Absolute path to an audio file (WAV, 16 kHz, mono)
   * @param {Object} [options]
   * @param {string} [options.language] - BCP-47 or short language code (e.g. 'en', 'hi-IN')
   * @param {string} [options.prompt]   - Optional context hint for the model
   * @returns {Promise<TranscriptionResult>}
   */
  // eslint-disable-next-line no-unused-vars
  async transcribe(audioPath, options = {}) {
    throw new Error(`${this.constructor.name}: transcribe() must be implemented`);
  }

  /** @returns {string} Provider identifier used in logs and saved to DB */
  get name() {
    throw new Error(`${this.constructor.name}: name getter must be implemented`);
  }

  /** @returns {string[]} BCP-47 / short codes this provider handles well */
  get supportedLanguages() {
    return ['en'];
  }

  /** @returns {boolean} Whether the provider returns word-level timestamps natively */
  get supportsWordTimestamps() {
    return true;
  }

  /** @returns {string|undefined} The API key used by this instance (for key-check) */
  get apiKey() {
    return undefined;
  }
}
