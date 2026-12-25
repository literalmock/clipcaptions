import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { splitCaptions, splitProviders } from '../src/pipeline/aiSplitter.js';

const WORDS = ['yeh', 'protein', 'ki', 'baat', 'hai.', 'gym', 'mein', 'jaate', 'hain'].map((word, i) => ({ word, start: i * 0.3, end: i * 0.3 + 0.3 }));
const PLAN = { captions: ['yeh *protein* ki', 'baat hai.', 'gym mein', 'jaate hain'] };

const ok = (plan) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(plan) } }] }), { status: 200 });
const rateLimited = () => new Response('rate limited', { status: 429, headers: { 'retry-after': '1' } });

let calls, realFetch, savedEnv;
const KEYS = ['CAPTION_SPLITTER', 'GROQ_API_KEY', 'GEMINI_API_KEY', 'CAPTION_SPLIT_MODEL', 'CAPTION_SPLIT_GEMINI_MODEL'];

// Answers by provider host: { groq: fn, gemini: fn }.
const serve = (by) => {
  globalThis.fetch = async (url, init) => {
    const host = String(url).includes('groq.com') ? 'groq' : String(url).includes('googleapis.com') ? 'gemini' : 'other';
    calls.push({ host, body: JSON.parse(init.body), auth: init.headers.Authorization });
    return by[host]();
  };
};

beforeEach(() => {
  calls = [];
  realFetch = globalThis.fetch;
  savedEnv = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
  process.env.CAPTION_SPLITTER = 'ai';
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of KEYS) if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k];
});

test('providers are tried Groq first, then Gemini, and only those with a key', () => {
  assert.deepEqual(splitProviders({}).map((p) => p.name), []);
  assert.deepEqual(splitProviders({ GEMINI_API_KEY: 'g' }).map((p) => p.name), ['gemini']);
  const both = splitProviders({ GROQ_API_KEY: 'q', GEMINI_API_KEY: 'g', CAPTION_SPLIT_GEMINI_MODEL: 'gemini-x' });
  assert.deepEqual(both.map((p) => p.name), ['groq', 'gemini']);
  assert.equal(both[1].model, 'gemini-x');
});

test('Groq answers: Gemini is never called', async () => {
  process.env.GROQ_API_KEY = 'q'; process.env.GEMINI_API_KEY = 'g';
  serve({ groq: () => ok(PLAN), gemini: () => { throw new Error('should not be called'); } });
  const { captions, splitter } = await splitCaptions(WORDS, {});
  assert.equal(splitter, 'ai');
  assert.deepEqual(calls.map((c) => c.host), ['groq']);
  assert.equal(captions[0].words.length, 3);
});

test('a Groq rate limit goes straight to Gemini, without waiting', async () => {
  process.env.GROQ_API_KEY = 'q'; process.env.GEMINI_API_KEY = 'g';
  serve({ groq: rateLimited, gemini: () => ok(PLAN) });
  const t0 = Date.now();
  const { captions, splitter } = await splitCaptions(WORDS, {});
  assert.ok(Date.now() - t0 < 900, 'no retry-after wait');
  assert.equal(splitter, 'ai');
  assert.deepEqual(calls.map((c) => c.host), ['groq', 'gemini']);
  assert.equal(calls[1].auth, 'Bearer g');
  assert.equal(calls[1].body.model, 'gemini-3.5-flash-lite');
  assert.deepEqual(captions.map((c) => c.words.length), [3, 2, 2, 2]);
});

test('a bad Groq answer also falls back to Gemini', async () => {
  process.env.GROQ_API_KEY = 'q'; process.env.GEMINI_API_KEY = 'g';
  serve({ groq: () => ok({ captions: ['totally different words'] }), gemini: () => ok(PLAN) });
  const { splitter } = await splitCaptions(WORDS, {});
  assert.equal(splitter, 'ai');
  assert.deepEqual(calls.map((c) => c.host), ['groq', 'gemini']);
});

test('both providers failing falls back to the rules, never throws', async () => {
  process.env.GROQ_API_KEY = 'q'; process.env.GEMINI_API_KEY = 'g';
  serve({ groq: () => new Response('down', { status: 500 }), gemini: () => new Response('down', { status: 503 }) });
  const { captions, splitter } = await splitCaptions(WORDS, {});
  assert.equal(splitter, 'rules');
  assert.equal(captions.flatMap((c) => c.words).length, WORDS.length);
});

test('without a Gemini key a short Groq rate limit is waited out once, as before', async () => {
  process.env.GROQ_API_KEY = 'q';
  let n = 0;
  serve({ groq: () => (n++ === 0 ? rateLimited() : ok(PLAN)) });
  const { splitter } = await splitCaptions(WORDS, {});
  assert.equal(splitter, 'ai');
  assert.deepEqual(calls.map((c) => c.host), ['groq', 'groq']);
});
